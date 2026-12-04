'use strict';

const {
  auth_users,
  pending_users,
  active_sessions,
  refresh_tokens,
  auth_activity_logs,
  User,
  user_roles,
  Organization,
  OrganizationMember,
  sequelize,
  Sequelize,
} = require('../models');
const { Op } = Sequelize;
const argon2 = require('@node-rs/argon2');
const bcrypt = require('bcryptjs'); // kept for reading legacy hashes
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const {
  ACCESS_TOKEN_EXPIRES_IN,
  REFRESH_TOKEN_EXPIRES_DAYS,
  JWT_EXPIRES_IN,
  SESSION_DURATION_MS,
} = require('../config/constants');
const { ROLE_PERMISSIONS } = require('../config/permissions');

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes lockout

// ── Helpers ──────────────────────────────────────────────────────────────────

const createAuthError = (message, status = 400) => {
  const error = new Error(message);
  error.status = status;
  error.statusCode = status;
  return error;
};

const emailDeliveryUnavailable = () => {
  const error = new Error('Email delivery is not configured');
  error.status = 503;
  error.statusCode = 503;
  return error;
};

// Fail fast if JWT secret is not configured
if (!process.env.JWT_SECRET) {
  throw new Error('FATAL: JWT_SECRET environment variable is not set. Server cannot start.');
}

// ── Password Hashing (argon2id) ──────────────────────────────────────────────

const ARGON2_OPTIONS = {
  algorithm: 2, // argon2id
  memoryCost: 65536, // 64 MB
  timeCost: 3,
  parallelism: 4,
};

/**
 * Hash a plaintext password with argon2id.
 */
const hashPassword = async (password) => {
  return argon2.hash(password, ARGON2_OPTIONS);
};

/**
 * Verify password against stored hash.
 * Supports both legacy bcrypt ($2a$/$2b$) and argon2id ($argon2id$) hashes.
 * Auto-upgrades bcrypt hashes to argon2id on successful verification.
 */
const verifyPasswordAndUpgrade = async (password, storedHash, authUser) => {
  const isBcrypt = storedHash.startsWith('$2a$') || storedHash.startsWith('$2b$');

  let isMatch = false;
  if (isBcrypt) {
    isMatch = await bcrypt.compare(password, storedHash);
  } else {
    isMatch = await argon2.verify(storedHash, password);
  }

  if (!isMatch) return false;

  // Auto-upgrade bcrypt → argon2id (non-blocking, fire-and-forget)
  if (isBcrypt) {
    const newHash = await hashPassword(password);
    authUser.update({ password_hash: newHash }).catch(() => {});
  }

  return true;
};

// ── Token Utilities ──────────────────────────────────────────────────────────

/**
 * Generate a cryptographically secure opaque refresh token.
 */
const generateOpaqueToken = () => {
  return crypto.randomBytes(48).toString('base64url');
};

/**
 * SHA-256 hash the raw refresh token for DB storage.
 */
const hashRefreshToken = (raw) => {
  return crypto.createHash('sha256').update(raw).digest('hex');
};

/**
 * Sign a short-lived JWT access token (15 min by default).
 */
const signAccessToken = (payload) => {
  return jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: ACCESS_TOKEN_EXPIRES_IN || '15m',
  });
};

// ── Role & Tenant Resolution ─────────────────────────────────────────────────

const resolveRoleAndTenant = async (authUser) => {
  const userRoleRecord = await user_roles.findOne({ where: { user_id: authUser.id } });
  const role = userRoleRecord ? userRoleRecord.role : 'user';

  let tenantId = authUser.tenant_id;
  if (!tenantId && OrganizationMember) {
    const member = await OrganizationMember.findOne({
      where: { user_id: authUser.id, status: 'active' },
    });
    if (member) tenantId = member.organization_id;
  }
  if (!tenantId) {
    const defaultOrg = await Organization.findOne({ where: { status: 'active' } });
    if (defaultOrg) tenantId = defaultOrg.id;
  }

  const permissions = ROLE_PERMISSIONS[role] || [];
  return { role, tenantId: tenantId || null, permissions };
};

// ── Password Validation ──────────────────────────────────────────────────────

const validatePasswordStrength = (password) => {
  if (!password || password.length < 8) {
    throw createAuthError('Password must be at least 8 characters long', 400);
  }
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);

  if (!hasUpper || !hasLower || !hasNumber) {
    throw createAuthError(
      'Password must contain at least one uppercase letter, one lowercase letter, and one number',
      400
    );
  }
};

// ── Auth Operations ──────────────────────────────────────────────────────────

const signup = async () => {
  throw emailDeliveryUnavailable();
};

const verifyOTP = async (email, otp) => {
  const pendingUser = await pending_users.findOne({
    where: { email: { [Op.iLike]: email.trim() } },
  });
  if (!pendingUser) {
    throw createAuthError('No pending signup found for this email', 404);
  }

  // Timing-safe OTP comparison to prevent timing attacks
  const otpBuffer = Buffer.from(otp.padEnd(6));
  const storedBuffer = Buffer.from(String(pendingUser.otp).padEnd(6));
  const isOtpValid =
    otpBuffer.length === storedBuffer.length && crypto.timingSafeEqual(otpBuffer, storedBuffer);
  if (!isOtpValid) {
    throw createAuthError('Invalid OTP', 400);
  }

  if (new Date() > pendingUser.otp_expires_at) {
    throw createAuthError('OTP expired', 400);
  }

  let defaultOrg = await Organization.findOne({ where: { status: 'active' } });

  await sequelize.transaction(async (t) => {
    const newAuthUser = await auth_users.create(
      {
        id: pendingUser.id,
        tenant_id: defaultOrg ? defaultOrg.id : null,
        email: pendingUser.email,
        password_hash: pendingUser.password_hash,
        login_attempts: 0,
        is_locked: false,
        created_at: new Date(),
      },
      { transaction: t }
    );

    await User.create(
      {
        name: email.split('@')[0],
        folio: email.split('@')[0] + '-FOLIO',
        auth_user_id: newAuthUser.id,
      },
      { transaction: t }
    );

    if (defaultOrg && OrganizationMember) {
      await OrganizationMember.create(
        {
          id: crypto.randomUUID(),
          organization_id: defaultOrg.id,
          user_id: newAuthUser.id,
          role: 'client',
          status: 'active',
          joined_at: new Date(),
        },
        { transaction: t }
      );
    }

    await pendingUser.destroy({ transaction: t });
  });

  return { message: 'Account verified successfully' };
};

const login = async (email, password, context = {}) => {
  const normalizedEmail = email ? email.trim() : '';
  const authUser = await auth_users.findOne({
    where: { email: { [Op.iLike]: normalizedEmail } },
  });

  if (!authUser) {
    throw createAuthError('Invalid credentials', 401);
  }

  // ── Account Lockout Check ────────────────────────────────────────────────
  if (authUser.is_locked) {
    const lockTime = new Date(authUser.last_failed_login || authUser.created_at).getTime();
    const elapsed = Date.now() - lockTime;

    if (elapsed < LOCKOUT_DURATION_MS) {
      const remainingMinutes = Math.ceil((LOCKOUT_DURATION_MS - elapsed) / 60000);
      throw createAuthError(
        `Account temporarily locked due to consecutive failed attempts. Try again in ${remainingMinutes} minute(s).`,
        423
      );
    } else {
      await authUser.update({ is_locked: false, login_attempts: 0 });
    }
  }

  // ── Password verification with auto-upgrade ──────────────────────────────
  const isMatch = await verifyPasswordAndUpgrade(password, authUser.password_hash, authUser);
  if (!isMatch) {
    const newAttempts = (authUser.login_attempts || 0) + 1;
    const shouldLock = newAttempts >= MAX_FAILED_ATTEMPTS;

    await authUser.update({
      login_attempts: newAttempts,
      is_locked: shouldLock,
      last_failed_login: new Date(),
    });

    if (auth_activity_logs) {
      await auth_activity_logs
        .create({
          id: crypto.randomUUID(),
          user_id: authUser.id,
          event_type: 'FAILED_LOGIN',
          ip_address: context.ip || null,
          user_agent: context.userAgent || null,
          created_at: new Date(),
        })
        .catch(() => {});
    }

    if (shouldLock) {
      throw createAuthError(
        'Account locked due to 5 consecutive failed login attempts. Please wait 15 minutes before trying again.',
        423
      );
    }

    throw createAuthError('Invalid credentials', 401);
  }

  // ── Successful login ─────────────────────────────────────────────────────
  await authUser.update({
    login_attempts: 0,
    is_locked: false,
    last_login_at: new Date(),
  });

  const { role, tenantId, permissions } = await resolveRoleAndTenant(authUser);

  // Sign short-lived access token (15 min)
  const accessToken = signAccessToken({
    id: authUser.id,
    email: authUser.email,
    role,
    tenantId,
    permissions,
  });

  // Generate opaque refresh token and store its hash
  const rawRefreshToken = generateOpaqueToken();
  const tokenHash = hashRefreshToken(rawRefreshToken);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_EXPIRES_DAYS * 24 * 60 * 60 * 1000);

  await refresh_tokens.create({
    id: crypto.randomUUID(),
    auth_user_id: authUser.id,
    token_hash: tokenHash,
    expires_at: expiresAt,
    ip_address: context.ip || null,
    user_agent: context.userAgent || null,
    created_at: new Date(),
  });

  // Also create legacy active_sessions for backward compat
  const legacyToken = jwt.sign(
    { id: authUser.id, email: authUser.email, role, tenantId, permissions },
    process.env.JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN || '24h' }
  );

  await active_sessions.create({
    id: crypto.randomUUID(),
    auth_user_id: authUser.id,
    token: legacyToken,
    expires_at: new Date(Date.now() + (SESSION_DURATION_MS || 24 * 60 * 60 * 1000)),
  });

  // Cleanup expired refresh tokens for this user (async, non-blocking)
  refresh_tokens
    .destroy({
      where: {
        auth_user_id: authUser.id,
        expires_at: { [Op.lt]: new Date() },
      },
    })
    .catch(() => {});

  if (auth_activity_logs) {
    await auth_activity_logs
      .create({
        id: crypto.randomUUID(),
        user_id: authUser.id,
        event_type: 'LOGIN_SUCCESS',
        ip_address: context.ip || null,
        user_agent: context.userAgent || null,
        created_at: new Date(),
      })
      .catch(() => {});
  }

  const user = await User.findOne({ where: { auth_user_id: authUser.id } });

  return {
    user,
    accessToken,
    refreshToken: rawRefreshToken,
    // Legacy field — frontend reads payload.token during migration period
    token: legacyToken,
    role,
    tenantId,
    permissions,
  };
};

// ── Refresh Access Token ─────────────────────────────────────────────────────

const refreshAccessToken = async (rawRefreshToken, context = {}) => {
  if (!rawRefreshToken) {
    throw createAuthError('Refresh token required', 401);
  }

  const tokenHash = hashRefreshToken(rawRefreshToken);
  const record = await refresh_tokens.findOne({ where: { token_hash: tokenHash } });

  if (!record) {
    throw createAuthError('Invalid refresh token', 401);
  }

  if (new Date() > new Date(record.expires_at)) {
    await record.destroy().catch(() => {});
    throw createAuthError('Refresh token expired', 401);
  }

  // Look up user
  const authUser = await auth_users.findByPk(record.auth_user_id);
  if (!authUser) {
    await record.destroy().catch(() => {});
    throw createAuthError('User not found', 401);
  }

  const { role, tenantId, permissions } = await resolveRoleAndTenant(authUser);

  // ── Token Rotation: delete old, create new ─────────────────────────────
  await record.destroy();

  const newRawRefreshToken = generateOpaqueToken();
  const newTokenHash = hashRefreshToken(newRawRefreshToken);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_EXPIRES_DAYS * 24 * 60 * 60 * 1000);

  await refresh_tokens.create({
    id: crypto.randomUUID(),
    auth_user_id: authUser.id,
    token_hash: newTokenHash,
    expires_at: expiresAt,
    ip_address: context.ip || null,
    user_agent: context.userAgent || null,
    created_at: new Date(),
  });

  // Sign new short-lived access token
  const accessToken = signAccessToken({
    id: authUser.id,
    email: authUser.email,
    role,
    tenantId,
    permissions,
  });

  const user = await User.findOne({ where: { auth_user_id: authUser.id } });

  return {
    accessToken,
    refreshToken: newRawRefreshToken,
    user,
    role,
    tenantId,
    permissions,
  };
};

// ── Logout ───────────────────────────────────────────────────────────────────

const logout = async (rawRefreshToken) => {
  // New flow: delete refresh token by hash
  if (rawRefreshToken) {
    const tokenHash = hashRefreshToken(rawRefreshToken);
    await refresh_tokens.destroy({ where: { token_hash: tokenHash } }).catch(() => {});
  }
  return { message: 'Logged out successfully' };
};

/**
 * Legacy logout (for backward compat — removes active_sessions entry)
 */
const logoutLegacy = async (token) => {
  const { delCache } = require('../utils/cache.util');
  delCache(`auth_session_${token}`);
  await active_sessions.destroy({ where: { token } }).catch(() => {});
  return { message: 'Logged out successfully' };
};

// ── Other Operations ─────────────────────────────────────────────────────────

const forgotPassword = async () => {
  throw emailDeliveryUnavailable();
};

const getAllUsersWithRoles = async (tenantId = null) => {
  const users = await User.findAll();
  const roles = await user_roles.findAll();

  const authUserWhere = tenantId ? { tenant_id: tenantId } : {};
  const authUsers = await auth_users.findAll({ where: authUserWhere });
  const allowedAuthIds = new Set(authUsers.map((au) => au.id));

  const filteredUsers = tenantId ? users.filter((u) => allowedAuthIds.has(u.auth_user_id)) : users;

  return filteredUsers.map((user) => {
    const authUser = authUsers.find((au) => au.id === user.auth_user_id);
    const userRole = roles.find((r) => r.user_id === user.auth_user_id);
    return {
      id: user.auth_user_id,
      email: authUser ? authUser.email : 'N/A',
      full_name: user.name,
      role: userRole ? userRole.role : 'user',
      tenant_id: authUser ? authUser.tenant_id : null,
      created_at: user.created_at,
    };
  });
};

const updateUserRole = async (userId, newRole) => {
  return await sequelize.transaction(async (t) => {
    const userRoleRecord = await user_roles.findOne({
      where: { user_id: userId },
      transaction: t,
    });
    const result = userRoleRecord
      ? await userRoleRecord.update({ role: newRole }, { transaction: t })
      : await user_roles.create(
          {
            id: crypto.randomUUID(),
            user_id: userId,
            role: newRole,
            created_at: new Date(),
          },
          { transaction: t }
        );

    // Invalidate all sessions for this user (force re-login with new role)
    await active_sessions.destroy({
      where: { auth_user_id: userId },
      transaction: t,
    });
    await refresh_tokens.destroy({
      where: { auth_user_id: userId },
      transaction: t,
    });
    return result;
  });
};

const deleteUser = async (userId) => {
  await sequelize.transaction(async (t) => {
    if (OrganizationMember) {
      await OrganizationMember.destroy({ where: { user_id: userId }, transaction: t });
    }
    await user_roles.destroy({ where: { user_id: userId }, transaction: t });
    await active_sessions.destroy({ where: { auth_user_id: userId }, transaction: t });
    await refresh_tokens.destroy({ where: { auth_user_id: userId }, transaction: t });
    await User.destroy({ where: { auth_user_id: userId }, transaction: t });
    await auth_users.destroy({ where: { id: userId }, transaction: t });
  });
  return { message: 'User and all associated data deleted successfully' };
};

const updateUserProfile = async (userId, { full_name }) => {
  const user = await User.findOne({ where: { auth_user_id: userId } });
  if (!user) {
    throw createAuthError('User not found', 404);
  }
  await user.update({ name: full_name });
  return { message: 'Profile updated successfully' };
};

module.exports = {
  signup,
  verifyOTP,
  login,
  logout,
  logoutLegacy,
  refreshAccessToken,
  forgotPassword,
  getAllUsersWithRoles,
  updateUserRole,
  updateUserProfile,
  deleteUser,
  validatePasswordStrength,
  hashPassword,
};
