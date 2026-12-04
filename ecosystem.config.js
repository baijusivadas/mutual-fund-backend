// ecosystem.config.js — PM2 production cluster configuration
// Usage:
//   npm run pm2:start     (start in cluster mode)
//   npm run pm2:reload    (zero-downtime hot reload)
//   npm run pm2:status    (check cluster status)
//   npm run pm2:stop      (stop cluster)

module.exports = {
  apps: [
    {
      name: 'mutual-fund-backend',
      script: 'app.js',

      // ── Clustering ─────────────────────────────────────────────────────────
      // 'max' spawns one worker per CPU core for full multi-core load balancing.
      // Can be overridden via WEB_CONCURRENCY environment variable.
      instances: process.env.WEB_CONCURRENCY || 'max',
      exec_mode: 'cluster',

      // ── Environment Profiles ───────────────────────────────────────────────
      env: {
        NODE_ENV: 'development',
        PORT: 3000,
      },
      env_production: {
        NODE_ENV: 'production',
        PORT: process.env.PORT || 3000,
      },

      // ── Zero-Downtime & High Availability ──────────────────────────────────
      max_memory_restart: '512M',
      restart_delay: 2000,
      max_restarts: 10,
      autorestart: true,
      wait_ready: true,            // Waits for process.send('ready') from Express
      listen_timeout: 10000,       // Max time for worker to report ready (ms)
      kill_timeout: 5000,          // Graceful shutdown timeout before forceful kill (ms)
      exp_backoff_restart_delay: 100,

      // ── Logging ────────────────────────────────────────────────────────────
      out_file: './logs/pm2-out.log',
      error_file: './logs/pm2-error.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
      merge_logs: true,

      // ── Watch (disable in production to avoid spurious restarts) ───────────
      watch: false,
    },
  ],
};
