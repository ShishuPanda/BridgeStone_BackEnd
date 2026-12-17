import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import Database from 'better-sqlite3';
import { createApp } from '../src/app';
import { createDatabase } from '../src/db/database';

const initSql = fs.readFileSync(
  path.resolve(process.cwd(), 'migrations', '001_init.sql'),
  'utf-8',
);

describe('Game Backend API (SQLite)', () => {
  const API_KEY = 'test-secret-key';
  let db: Database.Database;
  let server: http.Server;
  let baseUrl: string;

  before(async () => {
    process.env.API_KEY = API_KEY;
    db = createDatabase(':memory:');
    db.exec(initSql);

    const app = createApp(db);
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        assert(addr && typeof addr !== 'string');
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    db.close();
  });

  beforeEach(() => {
    db.exec('DELETE FROM player_inventory; DELETE FROM players;');
    db.exec(
      "DELETE FROM sqlite_sequence WHERE name IN ('players', 'player_inventory');",
    );
  });

  it('GET /health returns 200 when DB responds', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      status: 'ok',
      database: 'connected',
    });
  });

  describe('POST /api/v1/players', () => {
    it('creates a player and returns 201', async () => {
      const res = await fetch(`${baseUrl}/api/v1/players`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
        },
        body: JSON.stringify({ username: 'hero_01', coins: 100 }),
      });

      assert.equal(res.status, 201);
      const body = (await res.json()) as {
        id: number;
        username: string;
        coins: number;
        highScore: number;
        createdAt: string;
      };
      assert.equal(body.id, 1);
      assert.equal(body.username, 'hero_01');
      assert.equal(body.coins, 100);
      assert.equal(body.highScore, 0);
      assert.ok(body.createdAt);
    });

    it('defaults coins to 0 when omitted', async () => {
      const res = await fetch(`${baseUrl}/api/v1/players`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
        },
        body: JSON.stringify({ username: 'rookie' }),
      });

      assert.equal(res.status, 201);
      const body = (await res.json()) as { coins: number };
      assert.equal(body.coins, 0);
    });

    it('returns 401 when X-API-Key is missing', async () => {
      const res = await fetch(`${baseUrl}/api/v1/players`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'hero_01' }),
      });

      assert.equal(res.status, 401);
      const body = (await res.json()) as { error: { code: string } };
      assert.equal(body.error.code, 'UNAUTHORIZED');
    });

    it('returns 400 for invalid coins or empty username', async () => {
      const res = await fetch(`${baseUrl}/api/v1/players`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
        },
        body: JSON.stringify({ username: '  ', coins: 1.5 }),
      });

      assert.equal(res.status, 400);
      const body = (await res.json()) as { error: { code: string } };
      assert.equal(body.error.code, 'VALIDATION_ERROR');
    });

    it('returns 409 on duplicate username', async () => {
      await fetch(`${baseUrl}/api/v1/players`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
        },
        body: JSON.stringify({ username: 'hero_01' }),
      });

      const res = await fetch(`${baseUrl}/api/v1/players`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
        },
        body: JSON.stringify({ username: 'hero_01' }),
      });

      assert.equal(res.status, 409);
      const body = (await res.json()) as { error: { code: string } };
      assert.equal(body.error.code, 'USERNAME_CONFLICT');
    });
  });

  describe('GET /api/v1/players/:playerId', () => {
    it('returns player summary with empty inventory when none owned', async () => {
      await fetch(`${baseUrl}/api/v1/players`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
        },
        body: JSON.stringify({ username: 'hero_01', coins: 50 }),
      });

      const res = await fetch(`${baseUrl}/api/v1/players/1`);
      assert.equal(res.status, 200);
      const body = (await res.json()) as {
        id: number;
        username: string;
        coins: number;
        highScore: number;
        inventory: unknown[];
      };
      assert.equal(body.id, 1);
      assert.equal(body.username, 'hero_01');
      assert.equal(body.coins, 50);
      assert.equal(body.highScore, 0);
      assert.deepEqual(body.inventory, []);
    });

    it('returns 400 for non-integer playerId', async () => {
      const res = await fetch(`${baseUrl}/api/v1/players/abc`);
      assert.equal(res.status, 400);
      const body = (await res.json()) as { error: { code: string } };
      assert.equal(body.error.code, 'VALIDATION_ERROR');
    });

    it('returns 404 when player does not exist', async () => {
      const res = await fetch(`${baseUrl}/api/v1/players/999`);
      assert.equal(res.status, 404);
      const body = (await res.json()) as { error: { code: string } };
      assert.equal(body.error.code, 'PLAYER_NOT_FOUND');
    });
  });

  describe('POST /api/v1/players/:playerId/inventory', () => {
    it('upserts and increments item quantity without duplicate rows', async () => {
      await fetch(`${baseUrl}/api/v1/players`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
        },
        body: JSON.stringify({ username: 'hero_01' }),
      });

      const first = await fetch(`${baseUrl}/api/v1/players/1/inventory`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
        },
        body: JSON.stringify({ itemCode: 'health_potion', quantity: 2 }),
      });
      assert.equal(first.status, 200);
      assert.deepEqual(await first.json(), {
        itemCode: 'health_potion',
        quantity: 2,
      });

      const second = await fetch(`${baseUrl}/api/v1/players/1/inventory`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
        },
        body: JSON.stringify({ itemCode: 'health_potion', quantity: 3 }),
      });
      assert.equal(second.status, 200);
      assert.deepEqual(await second.json(), {
        itemCode: 'health_potion',
        quantity: 5,
      });

      const summary = await fetch(`${baseUrl}/api/v1/players/1`);
      const body = (await summary.json()) as {
        inventory: Array<{ itemCode: string; quantity: number }>;
      };
      assert.deepEqual(body.inventory, [
        { itemCode: 'health_potion', quantity: 5 },
      ]);
    });

    it('returns 400 when quantity <= 0', async () => {
      const res = await fetch(`${baseUrl}/api/v1/players/1/inventory`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
        },
        body: JSON.stringify({ itemCode: 'health_potion', quantity: 0 }),
      });

      assert.equal(res.status, 400);
    });

    it('returns 404 when player does not exist (FK violation)', async () => {
      const res = await fetch(`${baseUrl}/api/v1/players/999/inventory`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
        },
        body: JSON.stringify({ itemCode: 'health_potion', quantity: 1 }),
      });

      assert.equal(res.status, 404);
      const body = (await res.json()) as { error: { code: string } };
      assert.equal(body.error.code, 'PLAYER_NOT_FOUND');
    });
  });

  describe('POST /api/v1/players/:playerId/runs', () => {
    it('updates highScore only when beaten and adds coins atomically', async () => {
      await fetch(`${baseUrl}/api/v1/players`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
        },
        body: JSON.stringify({ username: 'hero_01', coins: 100 }),
      });

      const run1 = await fetch(`${baseUrl}/api/v1/players/1/runs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
        },
        body: JSON.stringify({ scoreEarned: 1200, coinsEarned: 50 }),
      });
      assert.equal(run1.status, 200);
      assert.deepEqual(await run1.json(), {
        id: 1,
        username: 'hero_01',
        coins: 150,
        highScore: 1200,
      });

      const run2 = await fetch(`${baseUrl}/api/v1/players/1/runs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
        },
        body: JSON.stringify({ scoreEarned: 800, coinsEarned: 25 }),
      });
      assert.equal(run2.status, 200);
      assert.deepEqual(await run2.json(), {
        id: 1,
        username: 'hero_01',
        coins: 175,
        highScore: 1200,
      });
    });

    it('allows 0 for scoreEarned and coinsEarned', async () => {
      await fetch(`${baseUrl}/api/v1/players`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
        },
        body: JSON.stringify({ username: 'hero_01', coins: 100 }),
      });

      const res = await fetch(`${baseUrl}/api/v1/players/1/runs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
        },
        body: JSON.stringify({ scoreEarned: 0, coinsEarned: 0 }),
      });

      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), {
        id: 1,
        username: 'hero_01',
        coins: 100,
        highScore: 0,
      });
    });

    it('returns 404 when player does not exist', async () => {
      const res = await fetch(`${baseUrl}/api/v1/players/999/runs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
        },
        body: JSON.stringify({ scoreEarned: 100, coinsEarned: 10 }),
      });

      assert.equal(res.status, 404);
    });
  });

  describe('GET /api/v1/leaderboard', () => {
    it('returns ranked players ordered by highScore DESC, id ASC', async () => {
      db.exec(`
        INSERT INTO players (username, coins, high_score) VALUES
          ('hero_01', 100, 450),
          ('pro_gamer', 320, 5000),
          ('pixel_knight', 250, 1800),
          ('shadow_mage', 75, 1800);
      `);

      const res = await fetch(`${baseUrl}/api/v1/leaderboard`);
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), {
        limit: 10,
        players: [
          {
            rank: 1,
            id: 2,
            username: 'pro_gamer',
            highScore: 5000,
            coins: 320,
          },
          {
            rank: 2,
            id: 3,
            username: 'pixel_knight',
            highScore: 1800,
            coins: 250,
          },
          {
            rank: 3,
            id: 4,
            username: 'shadow_mage',
            highScore: 1800,
            coins: 75,
          },
          { rank: 4, id: 1, username: 'hero_01', highScore: 450, coins: 100 },
        ],
      });
    });

    it('clamps limit > 50 to 50', async () => {
      const res = await fetch(`${baseUrl}/api/v1/leaderboard?limit=999`);
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { limit: 50, players: [] });
    });

    it('returns 400 for non-numeric or < 1 limit', async () => {
      const res = await fetch(`${baseUrl}/api/v1/leaderboard?limit=0`);
      assert.equal(res.status, 400);
      const res2 = await fetch(`${baseUrl}/api/v1/leaderboard?limit=abc`);
      assert.equal(res2.status, 400);
    });
  });

  it('returns 400 INVALID_JSON on malformed JSON body', async () => {
    const res = await fetch(`${baseUrl}/api/v1/players`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': API_KEY,
      },
      body: '{"username":',
    });

    assert.equal(res.status, 400);
    const body = (await res.json()) as { error: { code: string } };
    assert.equal(body.error.code, 'INVALID_JSON');
  });

  it('returns 404 NOT_FOUND on unknown route', async () => {
    const res = await fetch(`${baseUrl}/api/v1/unknown`);
    assert.equal(res.status, 404);
    const body = (await res.json()) as { error: { code: string } };
    assert.equal(body.error.code, 'NOT_FOUND');
  });
});
