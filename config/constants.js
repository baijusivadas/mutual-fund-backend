'use strict';

module.exports = {
  DEFAULT_PORT: 3000,
  DEFAULT_ALLOWED_ORIGINS: 'http://localhost:8080,http://localhost:5173,http://localhost:3000',

  // ── Access Token (short-lived JWT, stored in React state only) ─────────────
  ACCESS_TOKEN_EXPIRES_IN: process.env.ACCESS_TOKEN_EXPIRES_IN || '15m',

  // ── Refresh Token (opaque, stored in HttpOnly cookie + hashed in DB) ───────
  REFRESH_TOKEN_EXPIRES_DAYS: parseInt(process.env.REFRESH_TOKEN_EXPIRES_DAYS || '7', 10),

  // ── Legacy (kept for backward compat during migration) ─────────────────────
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '24h',
  SESSION_DURATION_MS: 24 * 60 * 60 * 1000, // 24 hours

  // ── Pagination ──────────────────────────────────────────────────────────────
  DEFAULT_PAGE: 1,
  DEFAULT_PAGE_SIZE: 20,
  MAX_PAGE_SIZE: 100,
  DEFAULT_PAGE_LIMIT: 20,
  MAX_PAGE_LIMIT: 100,

  // ── Security ────────────────────────────────────────────────────────────────
  MAX_LOGIN_ATTEMPTS: 5,
  LOCKOUT_DURATION_MS: 15 * 60 * 1000, // 15 minutes
};