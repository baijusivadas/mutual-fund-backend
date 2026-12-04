require('dotenv').config();

const isServerless = !!process.env.VERCEL || process.env.NODE_ENV === 'production';

// Optimized pool settings for Neon PostgreSQL + Vercel Serverless:
// In serverless, multiple lambda instances spin up. Each instance should keep:
// - min: 0 (never hold idle connections open in frozen/idle lambdas)
// - max: 2-3 connections per instance (aggregate connections across 15-20 lambdas = ~45 max, well within Neon limits)
// - acquire: 10000ms (fail fast to prevent hitting Vercel function timeouts)
// - idle: 5000ms (promptly return connections to Neon's PgBouncer)
const poolConfig = {
  max: parseInt(process.env.DB_POOL_MAX || (isServerless ? '3' : '10'), 10),
  min: parseInt(process.env.DB_POOL_MIN || '0', 10),
  acquire: parseInt(process.env.DB_POOL_ACQUIRE || '10000', 10),
  idle: parseInt(process.env.DB_POOL_IDLE || '5000', 10),
  evict: 1000,
};

const retryConfig = {
  max: 1,
  match: [/ECONNRESET/, /ETIMEDOUT/, /EPIPE/, /Connection terminated unexpectedly/],
};

// If DATABASE_URL is set (e.g. Neon/Vercel/Railway), use it directly;
// otherwise fall back to individual host/port/user/password/db vars.
const databaseUrl = process.env.DATABASE_URL;

const buildConfig = (logging) => {
  if (databaseUrl) {
    return {
      use_env_variable: 'DATABASE_URL',
      dialect: 'postgres',
      dialectOptions: {
        ssl: {
          require: true,
          rejectUnauthorized: false,
        },
      },
      pool: poolConfig,
      retry: retryConfig,
      logging,
    };
  }
  return {
    username: process.env.DATABASE_USER,
    password: process.env.DATABASE_PASSWORD,
    database: process.env.DATABASE_NAME,
    host: process.env.DATABASE_HOST,
    port: parseInt(process.env.DATABASE_PORT || '5432', 10),
    dialect: 'postgres',
    pool: poolConfig,
    retry: retryConfig,
    logging,
  };
};

module.exports = {
  development: buildConfig(process.env.DB_LOGGING === 'true' ? console.log : false),
  production: buildConfig(false),
};
