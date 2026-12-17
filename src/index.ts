import 'dotenv/config';
import { createApp } from './app';
import { createDatabase } from './db/database';

const port = Number.parseInt(process.env.PORT || '3000', 10);
const db = createDatabase();
const app = createApp(db);

const server = app.listen(port, () => {
  console.log(`Game Backend API listening on http://localhost:${port}`);
});

function shutdown(signal: string): void {
  console.log(`Received ${signal}, shutting down gracefully...`);
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => {
  shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});
