import Database from 'better-sqlite3';
import { NextFunction, Request, Response, Router } from 'express';
import { requireApiKey } from '../middleware/apiKeyAuth';
import { AppError } from '../middleware/errorHandler';
import {
  createPlayerSchema,
  grantItemSchema,
  playerIdParamSchema,
  submitRunSchema,
} from '../validators/schemas';

interface SqliteErrorLike {
  code?: string;
}

function isSqliteErrorCode(err: unknown, code: string): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as SqliteErrorLike).code === code
  );
}

interface PlayerRow {
  id: number;
  username: string;
  coins: number;
  highScore: number;
  createdAt: string;
}

interface InventoryRow {
  itemCode: string;
  quantity: number;
}

interface RunResultRow {
  id: number;
  username: string;
  coins: number;
  highScore: number;
}

export function createPlayersRouter(db: Database.Database): Router {
  const router = Router();

  const insertPlayerStmt = db.prepare<[string, number], PlayerRow>(
    `INSERT INTO players (username, coins)
     VALUES (?, ?)
     RETURNING id, username, coins, high_score AS highScore, created_at AS createdAt`,
  );

  const getPlayerStmt = db.prepare<[number], PlayerRow>(
    `SELECT id, username, coins, high_score AS highScore, created_at AS createdAt
     FROM players
     WHERE id = ?`,
  );

  const getInventoryStmt = db.prepare<[number], InventoryRow>(
    `SELECT item_code AS itemCode, quantity
     FROM player_inventory
     WHERE player_id = ?
     ORDER BY item_code ASC`,
  );

  const upsertInventoryStmt = db.prepare<[number, string, number], InventoryRow>(
    `INSERT INTO player_inventory (player_id, item_code, quantity)
     VALUES (?, ?, ?)
     ON CONFLICT (player_id, item_code)
     DO UPDATE SET
         quantity = player_inventory.quantity + excluded.quantity,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     RETURNING item_code AS itemCode, quantity`,
  );

  const updateRunStmt = db.prepare<[number, number, number], RunResultRow>(
    `UPDATE players
     SET
         high_score = MAX(high_score, ?),
         coins      = coins + ?,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?
     RETURNING id, username, coins, high_score AS highScore`,
  );

  const submitRunTx = db.transaction(
    (playerId: number, scoreEarned: number, coinsEarned: number) => {
      const updated = updateRunStmt.get(scoreEarned, coinsEarned, playerId);
      if (!updated) {
        throw new AppError(404, 'PLAYER_NOT_FOUND', 'Player not found');
      }
      return updated;
    },
  );

  // 1. Create Player
  router.post(
    '/',
    requireApiKey,
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const { username, coins } = createPlayerSchema.parse(req.body);
        const created = insertPlayerStmt.get(username, coins);
        res.status(201).json(created);
      } catch (err) {
        if (isSqliteErrorCode(err, 'SQLITE_CONSTRAINT_UNIQUE')) {
          next(
            new AppError(409, 'USERNAME_CONFLICT', 'Username already exists'),
          );
          return;
        }
        next(err);
      }
    },
  );

  // 2. Get Player Summary
  router.get(
    '/:playerId',
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const { playerId } = playerIdParamSchema.parse(req.params);
        const player = getPlayerStmt.get(playerId);
        if (!player) {
          throw new AppError(404, 'PLAYER_NOT_FOUND', 'Player not found');
        }

        const inventory = getInventoryStmt.all(playerId);
        res.status(200).json({
          ...player,
          inventory,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // 3. Grant / Purchase Item (Atomic Upsert)
  router.post(
    '/:playerId/inventory',
    requireApiKey,
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const { playerId } = playerIdParamSchema.parse(req.params);
        const { itemCode, quantity } = grantItemSchema.parse(req.body);

        const item = upsertInventoryStmt.get(playerId, itemCode, quantity);
        res.status(200).json(item);
      } catch (err) {
        if (isSqliteErrorCode(err, 'SQLITE_CONSTRAINT_FOREIGNKEY')) {
          next(new AppError(404, 'PLAYER_NOT_FOUND', 'Player not found'));
          return;
        }
        next(err);
      }
    },
  );

  // 4. Submit Run / Update Score & Coins (Atomic Update inside Transaction)
  router.post(
    '/:playerId/runs',
    requireApiKey,
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const { playerId } = playerIdParamSchema.parse(req.params);
        const { scoreEarned, coinsEarned } = submitRunSchema.parse(req.body);

        const updated = submitRunTx(playerId, scoreEarned, coinsEarned);
        res.status(200).json(updated);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
