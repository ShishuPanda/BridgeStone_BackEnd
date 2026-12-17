# Game Backend API & Database

A lightweight, production-minded REST/JSON backend service for a Unity game client built with **Node.js**, **TypeScript**, **Express**, **Zod**, and **SQLite** (`better-sqlite3`).

## Tech Stack & Database Choice

- **Runtime & Framework (`Node.js` + `TypeScript` + `Express`)**: Minimal boilerplate, native JSON handling that pairs cleanly with Unity's `UnityWebRequest`, strong compile-time typing, and straightforward middleware tracing.
- **Database (`SQLite` via `better-sqlite3`)**: Zero external database server or Docker setup required—runs directly from a local file (`./data/game_backend.db`) while still providing full relational integrity:
  - `CHECK` constraints (`coins >= 0`, `high_score >= 0`, `quantity > 0`)
  - `UNIQUE (player_id, item_code)` for atomic `INSERT ... ON CONFLICT DO UPDATE` inventory upserts
  - `FOREIGN KEY` with `ON DELETE CASCADE`
  - Atomic transactions (`db.transaction(...)`) with `MAX(high_score, ?)` and `coins + ?`
  - Descending B-tree index (`idx_players_high_score_desc`) for fast leaderboard sorting
- **Validation (`Zod`)**: Strict runtime schema validation that rejects invalid types (e.g., floats or strings for integer fields) and formats consistent `400 Bad Request` JSON responses.

## Features

- **Player Profiles**: Create players with unique usernames (`409 Conflict` on duplicate).
- **Inventory Management**: Atomic `INSERT ... ON CONFLICT DO UPDATE` upserts for granting/purchasing items without duplicate rows.
- **Run & Score Submission**: Transactional `UPDATE` using `MAX(high_score, ?)` and `coins + ?` to guarantee atomicity.
- **Leaderboard**: Indexed `high_score DESC, id ASC` query with clamped `limit` (default `10`, max `50`).
- **Write-Route Auth**: `X-API-Key` header protection on `POST` endpoints.

---

## Local Setup & Running

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables (`.env` is already included for local dev, or copy `.env.example`):
   ```bash
   cp .env.example .env
   ```
3. Run database migrations and seed sample data:
   ```bash
   npm run migrate
   npm run seed
   ```
4. Start the server:
   ```bash
   npm run dev
   ```
   Or build and run compiled JS:
   ```bash
   npm run build
   npm start
   ```

Run typechecking and tests:
```bash
npm run typecheck
npm test
```

---

## API Endpoints & `curl` Examples

> A ready-to-import Postman collection is also included at [`postman_collection.json`](./postman_collection.json).
> Write endpoints (`POST`) require the `X-API-Key` header matching `API_KEY` in `.env` (default: `dev-secret-key-change-me`).

### 1. Health Check
```bash
curl http://localhost:3000/health
```

### 2. Create Player
```bash
curl -X POST http://localhost:3000/api/v1/players \
  -H "Content-Type: application/json" \
  -H "X-API-Key: dev-secret-key-change-me" \
  -d '{"username": "hero_02", "coins": 100}'
```

### 3. Get Player Summary
```bash
curl http://localhost:3000/api/v1/players/1
```

### 4. Grant / Purchase Item
```bash
curl -X POST http://localhost:3000/api/v1/players/1/inventory \
  -H "Content-Type: application/json" \
  -H "X-API-Key: dev-secret-key-change-me" \
  -d '{"itemCode": "health_potion", "quantity": 2}'
```

### 5. Submit Run / Update Score & Coins
```bash
curl -X POST http://localhost:3000/api/v1/players/1/runs \
  -H "Content-Type: application/json" \
  -H "X-API-Key: dev-secret-key-change-me" \
  -d '{"scoreEarned": 1200, "coinsEarned": 50}'
```

### 6. Top Leaderboard
```bash
curl "http://localhost:3000/api/v1/leaderboard?limit=10"
```
