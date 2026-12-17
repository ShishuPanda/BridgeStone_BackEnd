import Database from 'better-sqlite3';
import { NextFunction, Request, Response, Router } from 'express';
import { leaderboardQuerySchema } from '../validators/schemas';

interface LeaderboardRow {
  id: number;
  username: string;
  highScore: number;
  coins: number;
}

export function createLeaderboardRouter(db: Database.Database): Router {
  const router = Router();

  const getLeaderboardStmt = db.prepare<[number], LeaderboardRow>(
    `SELECT id, username, high_score AS highScore, coins
     FROM players
     ORDER BY high_score DESC, id ASC
     LIMIT ?`,
  );

  // 5. Top Leaderboard
  router.get('/', (req: Request, res: Response, next: NextFunction) => {
    try {
      const { limit } = leaderboardQuerySchema.parse(req.query);
      const rows = getLeaderboardStmt.all(limit);

      const players = rows.map((row, index) => ({
        rank: index + 1,
        ...row,
      }));

      res.status(200).json({
        limit,
        players,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
