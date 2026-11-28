import { config } from './config.js';
import { createApp } from './app.js';
import { logger } from './lib/logger.js';
import { pool } from './db/client.js';
import { startMaintenance } from './jobs/maintenance.js';

const app = createApp();
const server = app.listen(config.PORT, () => logger.info({ port: config.PORT, demo: config.DEMO_MODE }, 'api_started'));
const stopJobs = startMaintenance();

const shutdown = () => {
  stopJobs();
  server.close(() => pool.end().then(() => process.exit(0)));
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
