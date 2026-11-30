const crypto = require('crypto');
const path = require('path');
const openDb = require('./db');
const createApp = require('./app');

let secret = process.env.JWT_SECRET;
if (!secret) {
  if (process.env.NODE_ENV === 'production') throw new Error('JWT_SECRET must be set');
  secret = crypto.randomBytes(32).toString('hex');
  console.warn('JWT_SECRET not set: using a temporary one, logins end on restart');
}
const db = openDb(process.env.DB_FILE || path.join(__dirname, '../taskboard.db'));
const port = process.env.PORT || 3000;
const server = createApp({ db, secret }).listen(port, process.env.HOST || '127.0.0.1', () =>
  console.log(`Taskboard on http://localhost:${port}`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => { db.close(); process.exit(0); }));
}
