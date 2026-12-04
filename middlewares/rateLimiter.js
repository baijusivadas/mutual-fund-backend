'use strict';

const rateLimit = require('express-rate-limit');

const windowMinutes = parseInt(process.env.RATE_LIMIT_WINDOW_MINUTES || '15', 10);
const windowMs = windowMinutes * 60 * 1000;

// Default: 1000 requests per 15 min window (supports 50+ concurrent users with multiple dashboard widgets)
const max = parseInt(process.env.RATE_LIMIT_MAX || '1000', 10);
const authMax = parseInt(process.env.AUTH_RATE_LIMIT_MAX || '30', 10);
const aiMax = parseInt(process.env.AI_RATE_LIMIT_MAX || '40', 10);
const uploadMax = parseInt(process.env.UPLOAD_RATE_LIMIT_MAX || '25', 10);

// General API limiter — applied across standard routes
const limiter = rateLimit({
  windowMs,
  max,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    status: 'error',
    statusCode: 429,
    errorCode: 'TOO_MANY_REQUESTS',
    message: 'Too many requests. Please try again later.',
  },
});

// Auth-specific limiter — stricter, applied to /api/auth/* to block brute-force attempts
const authLimiter = rateLimit({
  windowMs,
  max: authMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    status: 'error',
    statusCode: 429,
    errorCode: 'TOO_MANY_AUTH_ATTEMPTS',
    message: `Too many auth attempts. Please try again in ${windowMinutes} minutes.`,
  },
});

// AI endpoints limiter — guards against CPU and resource exhaustion
const aiLimiter = rateLimit({
  windowMs,
  max: aiMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    status: 'error',
    statusCode: 429,
    errorCode: 'TOO_MANY_AI_REQUESTS',
    message: 'AI request limit reached. Please wait before generating more analysis.',
  },
});

// File upload limiter — protects disk, memory, and parsing pipelines
const uploadLimiter = rateLimit({
  windowMs,
  max: uploadMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    status: 'error',
    statusCode: 429,
    errorCode: 'TOO_MANY_UPLOADS',
    message: 'File upload rate limit reached. Please wait before uploading more files.',
  },
});

module.exports = {
  limiter,
  authLimiter,
  aiLimiter,
  uploadLimiter,
};
