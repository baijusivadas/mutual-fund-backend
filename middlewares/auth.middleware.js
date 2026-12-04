'use strict';

const jwt = require('jsonwebtoken');

/**
 * JWT-only authentication middleware.
 *
 * Zero DB hits — validates the access token signature and expiry only.
 * On TOKEN_EXPIRED the frontend silently calls /auth/refresh.
 */
const authenticate = (req, res, next) => {
  // ── Extract token from Bearer header or legacy cookies ─────────────────
  let token = null;
  const authHeader = req.headers.authorization;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.split(' ')[1];
  } else if (req.headers.cookie) {
    // Legacy cookie fallback during migration period
    const cookies = Object.fromEntries(
      req.headers.cookie.split(';').map((c) => {
        const [k, ...v] = c.trim().split('=');
        return [k, decodeURIComponent(v.join('='))];
      })
    );
    token = cookies.token || cookies.auth_token;
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      status: 'error',
      statusCode: 401,
      errorCode: 'AUTHENTICATION_REQUIRED',
      error: 'Authentication required',
      message: 'Authentication required',
    });
  }

  // ── JWT verification (synchronous, no DB) ──────────────────────────────
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    req.user = {
      id: decoded.id,
      email: decoded.email,
      role: decoded.role || 'user',
      tenantId: decoded.tenantId || decoded.tenant_id || null,
      permissions: decoded.permissions || [],
    };

    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        status: 'error',
        statusCode: 401,
        errorCode: 'TOKEN_EXPIRED',
        error: 'Token expired',
        message: 'Token expired',
      });
    }
    if (err.name === 'JsonWebTokenError') {
      return res.status(401).json({
        success: false,
        status: 'error',
        statusCode: 401,
        errorCode: 'INVALID_TOKEN',
        error: 'Invalid token. Please log in again.',
        message: 'Invalid token. Please log in again.',
      });
    }
    next(err);
  }
};

module.exports = authenticate;
