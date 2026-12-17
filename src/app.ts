import Database from 'better-sqlite3';
import express, { Express, Request, Response } from 'express';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { createLeaderboardRouter } from './routes/leaderboard.routes';
import { createPlayersRouter } from './routes/players.routes';

export function createApp(db: Database.Database): Express {
  const app = express();

  app.use(express.json());

  const healthHandler = (_req: Request, res: Response) => {
    try {
      db.prepare('SELECT 1').get();
      res.status(200).json({ status: 'ok', database: 'connected' });
    } catch {
      res.status(503).json({ status: 'error', database: 'disconnected' });
    }
  };

  app.get('/health', healthHandler);
  app.get('/api/v1/health', healthHandler);

  app.use('/api/v1/players', createPlayersRouter(db));
  app.use('/api/v1/leaderboard', createLeaderboardRouter(db));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
