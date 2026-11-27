import { createApp } from './app.js';
import { config } from './config.js';
import { pool } from './db/pool.js';
import { pauseFeed, resumeFeed } from './services/priceFeed.js';

const server = createApp().listen(config.port, () => {
  console.log(`listening on port ${config.port} (test hooks ${config.testHooks ? 'on' : 'off'})`);
});
resumeFeed();

// docker compose stop sends SIGTERM. Without a handler, Node running as PID 1 ignores it
// and Docker kills the container after 10 seconds.
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down');
  pauseFeed();
  server.close(() => void pool.end());
});
