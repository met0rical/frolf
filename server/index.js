import { openDb } from './db.js';
import { createApp } from './app.js';

const dataDir = process.env.DATA_DIR || './data';
const port = Number(process.env.PORT) || 3000;
const db = openDb(dataDir, { joinCode: process.env.JOIN_CODE?.replace(/[\s-]/g, '') });
const server = createApp({ db, dataDir, trustProxy: process.env.TRUST_PROXY === 'true' });

server.listen(port, () => {
  console.log(`Frolf is running on port ${port}`);
  if (!db.get('SELECT 1 FROM users WHERE password IS NOT NULL')) {
    console.log(`Join code: ${db.setting('joinCode')}`);
    console.log('The first person to sign up with it becomes the organiser.');
  }
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.stop();
    db.close();
    process.exit(0);
  });
}
