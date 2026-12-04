'use strict';

const authService = require('../services/auth.service');
const { sendSuccess } = require('../utils/responseHelper');
const { createControllerLogger } = require('../utils/logger');
const { REFRESH_TOKEN_EXPIRES_DAYS } = require('../config/constants');
const logger = createControllerLogger('authController');

// ── Cookie config ────────────────────────────────────────────────────────────
const isProd = process.env.NODE_ENV === 'production';

const REFRESH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: isProd,
  sameSite: isProd ? 'none' : 'lax', // 'none' required for cross-origin Vercel
  maxAge: REFRESH_TOKEN_EXPIRES_DAYS * 24 * 60 * 60 * 1000,
  path: '/api/auth',
};

/** Extract refresh token from cookie */
const getRefreshTokenFromCookie = (req) => {
  // Try express cookie-parser first
  if (req.cookies && req.cookies.refresh_token) {
    return req.cookies.refresh_token;
  }
  // Manual parse from raw header
  if (req.headers.cookie) {
    const cookies = Object.fromEntries(
      req.headers.cookie.split(';').map((c) => {
        const [k, ...v] = c.trim().split('=');
        return [k, decodeURIComponent(v.join('='))];
      })
    );
    return cookies.refresh_token || null;
  }
  return null;
};

// ── Controllers ──────────────────────────────────────────────────────────────

const signupUser = async (req, res) => {
  const result = await authService.signup(req.body);
  logger.info(`User signup initiated: ${req.body.email}`);
  sendSuccess(res, result, 'Signup successful. Check your email for the OTP.', 201);
};

const verifyUserOTP = async (req, res) => {
  const { email, otp } = req.body;
  const result = await authService.verifyOTP(email, otp);
  logger.info(`User OTP verified: ${email}`);
  sendSuccess(res, result, 'OTP verified successfully');
};

const loginUser = async (req, res) => {
  const { email, password } = req.body;
  const context = {
    ip: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
    userAgent: req.headers['user-agent'],
  };
  const result = await authService.login(email, password, context);
  logger.info(`User logged in: ${email}`);

  // Set refresh_token as HttpOnly cookie
  if (result.refreshToken) {
    res.cookie('refresh_token', result.refreshToken, REFRESH_COOKIE_OPTIONS);
  }

  // Also set legacy token cookie for backward compat
  if (result.token) {
    res.cookie('token', result.token, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? 'none' : 'lax',
      maxAge: 24 * 60 * 60 * 1000,
      path: '/',
    });
  }

  // Send accessToken in response body (don't send raw refreshToken in body)
  const responseData = {
    user: result.user,
    accessToken: result.accessToken,
    token: result.token, // legacy field for migration period
    role: result.role,
    tenantId: result.tenantId,
    permissions: result.permissions,
  };

  sendSuccess(res, responseData, 'Logged in successfully');
};

const refreshToken = async (req, res) => {
  const rawRefreshToken = getRefreshTokenFromCookie(req);
  if (!rawRefreshToken) {
    return res.status(401).json({
      success: false,
      status: 'error',
      statusCode: 401,
      errorCode: 'NO_REFRESH_TOKEN',
      message: 'No refresh token provided',
    });
  }

  const context = {
    ip: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
    userAgent: req.headers['user-agent'],
  };

  const result = await authService.refreshAccessToken(rawRefreshToken, context);

  // Set new rotated refresh token cookie
  res.cookie('refresh_token', result.refreshToken, REFRESH_COOKIE_OPTIONS);

  sendSuccess(
    res,
    {
      accessToken: result.accessToken,
      user: result.user,
      role: result.role,
      tenantId: result.tenantId,
      permissions: result.permissions,
    },
    'Token refreshed successfully'
  );
};

const forgotUserPassword = async (req, res) => {
  const { email } = req.body;
  const result = await authService.forgotPassword(email);
  sendSuccess(res, result, 'Password reset instructions sent');
};

const getUsers = async (req, res) => {
  const tenantId = req.user.role === 'superAdmin' ? req.query.tenantId || null : req.user.tenantId;
  const users = await authService.getAllUsersWithRoles(tenantId);
  sendSuccess(res, users);
};

const updateUserRole = async (req, res) => {
  const { userId } = req.params;
  const { role } = req.body;
  const result = await authService.updateUserRole(userId, role);
  logger.info(`User role updated: ${userId} to ${role}`);
  sendSuccess(res, result, 'User role updated successfully');
};

const deleteUser = async (req, res) => {
  const { userId } = req.params;
  const result = await authService.deleteUser(userId);
  logger.info(`User deleted: ${userId}`);
  sendSuccess(res, result, 'User deleted successfully');
};

const logoutUser = async (req, res) => {
  // ── Revoke refresh token ───────────────────────────────────────────────
  const rawRefreshToken = getRefreshTokenFromCookie(req);
  if (rawRefreshToken) {
    await authService.logout(rawRefreshToken).catch(() => {});
  }

  // ── Also revoke legacy token from active_sessions ──────────────────────
  let legacyToken = req.headers.authorization?.split(' ')[1];
  if (!legacyToken && req.headers.cookie) {
    const cookies = Object.fromEntries(
      req.headers.cookie.split(';').map((c) => c.trim().split('='))
    );
    legacyToken = cookies.token || cookies.auth_token;
  }
  if (legacyToken) {
    await authService.logoutLegacy(legacyToken).catch(() => {});
  }

  // ── Clear cookies ──────────────────────────────────────────────────────
  res.clearCookie('refresh_token', { path: '/api/auth' });
  res.clearCookie('token', { path: '/' });

  logger.info(`User logged out: ${req.user?.email || 'session'}`);
  sendSuccess(res, { loggedOut: true }, 'Logged out successfully');
};

const updateUserProfile = async (req, res) => {
  const result = await authService.updateUserProfile(req.user.id, req.body);
  logger.info(`User profile updated: ${req.user.id}`);
  sendSuccess(res, result, 'Profile updated successfully');
};

module.exports = {
  signupUser,
  verifyUserOTP,
  loginUser,
  refreshToken,
  forgotUserPassword,
  getUsers,
  updateUserRole,
  deleteUser,
  logoutUser,
  updateUserProfile,
};
