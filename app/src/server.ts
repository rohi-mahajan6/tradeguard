import { createApp } from './app.js';
import { activeBugs } from './bugs.js';
import { config } from './config.js';
import { pool } from './db/pool.js';
import { startMatching } from './services/matchingEngine.js';
import { pauseFeed, resumeFeed } from './services/priceFeed.js';
import { startWsServer } from './ws/server.js';

const server = createApp().listen(config.port, () => {
  console.log(`listening on port ${config.port} (test hooks ${config.testHooks ? 'on' : 'off'})`);
  const active = activeBugs();
  if (active.length) console.warn(`WARNING bug toggles on: ${active.join(', ')}`);
});
const wss = startWsServer(server);
startMatching();
resumeFeed();

// docker compose stop sends SIGTERM. Without a handler, Node running as PID 1 ignores it
// and Docker kills the container after 10 seconds.
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down');
  void pauseFeed();
  // server.close waits for open connections, so WebSocket clients are closed first.
  for (const client of wss.clients) client.terminate();
  wss.close();
  server.close(() => void pool.end());
});
