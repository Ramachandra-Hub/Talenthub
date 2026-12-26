/**
 * PM2 ecosystem — single on-prem Ubuntu server behind Nginx.
 * Usage (from the project root): WEB_INSTANCES=16 pm2 start deploy/onprem/ecosystem.config.cjs --env production
 * WEB_INSTANCES: number of Next.js workers (~1–2 GB RAM each under load). Default 2.
 * Keep WEB_INSTANCES x connection_limit (DATABASE_URL) below Postgres max_connections.
 */
module.exports = {
  apps: [
    {
      name: 'talenthub-web',
      cwd: __dirname + '/../..',
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3000 -H 127.0.0.1',
      instances: Number(process.env.WEB_INSTANCES || 2),
      exec_mode: 'cluster',
      node_args: '--max-old-space-size=4096',
      autorestart: true,
      max_memory_restart: '3G',
      env_production: {
        NODE_ENV: 'production',
        PORT: 3000,
      },
      error_file: '/var/log/talenthub/pm2-error.log',
      out_file: '/var/log/talenthub/pm2-out.log',
      merge_logs: true,
      time: true,
      listen_timeout: 15000,
      kill_timeout: 5000,
    },
  ],
};
