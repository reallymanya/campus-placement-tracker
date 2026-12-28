import { resolve } from 'node:path';
import { createApp } from './app.js';
import { connect } from './db.js';

try {
  const { client, applications, db } = await connect();
  const port = Number(process.env.PORT || 3001);
  const app = createApp({ applications, db, staticDir: resolve('dist') });
  const server = app.listen(port, process.env.HOST || '127.0.0.1', () => {
    console.log(`Placement Tracker listening on ${JSON.stringify(server.address())}`);
  });
  server.on('error', async error => {
    console.error(error.message);
    await client.close();
    process.exitCode = 1;
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close(() => client.close()));
  }
} catch (error) {
  console.error(`Could not start Placement Tracker. Check MongoDB and .env. ${error.message}`);
  process.exitCode = 1;
}
