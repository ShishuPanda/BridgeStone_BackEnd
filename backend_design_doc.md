# Game Backend API & Database — Technical Design Document

> **Goal:** Build a lightweight, production-minded REST/JSON backend service for a Unity game client (Player Profile, Inventory, Score/Run Progress, and Leaderboard) that is easy to run, inspect, and explain during a live interview.

---

## 1. Project Overview & Scope

Although the client is a Unity game, **no Unity3D code is required**. The service will be evaluated strictly via:
1. **HTTP Requests (REST/JSON)** against 5 core endpoints.
2. **Database Inspection** (schema design, constraints, indexes, and data integrity).
3. **Code & Architecture Walkthrough** (how you handle validation, concurrency/atomicity, errors, and local setup).

---

## 2. Tech Stack & Architecture ("Why This?")

Given ~3 months of experience with **Node.js, PostgreSQL, and Docker**, the best strategy for a take-home assignment is to use **boring, reliable, transparent tools** that you can explain line-by-line in an interview without fighting framework magic.

| Layer | Choice | Why This? |
| :--- | :--- | :--- |
| **Runtime** | **Node.js (v20 LTS)** | Familiar, fast to set up, native JSON handling, and great async I/O for REST APIs. |
| **Web Framework** | **Express.js** | Minimal boilerplate, industry-standard middleware pattern, and easy to trace in an interview (unlike heavier frameworks like NestJS). |
| **Language** | **TypeScript** | Strong typing for request payloads, DB rows, and Express handlers—catches bugs at compile time and pairs cleanly with Zod. |
| **Database** | **PostgreSQL 16** | Supports **ACID transactions**, **`ON CONFLICT` upserts**, **`GREATEST()`** atomic updates, **`CHECK` constraints**, and **`DESC` indexes**—all of which directly solve the assignment's hardest requirements cleanly. |
| **DB Client** | **`pg` (`node-postgres`)** | **Why raw SQL over an ORM (Prisma/Sequelize)?** With only 2 tables and 5 endpoints, `pg` lets you write explicit, parameterized SQL. Interviewers love seeing that you actually understand `BEGIN/COMMIT`, `ON CONFLICT`, and `JOIN`s rather than hiding behind ORM magic. |
| **Validation** | **Zod** | Clean, declarative request validation. Automatically rejects wrong types (e.g., `"quantity": "2"`, floats like `1.5`, or negative numbers) and formats clean `400 Bad Request` errors. |
| **Containerization** | **Docker + Docker Compose** | Guarantees PostgreSQL runs identically on your machine and during the interview with one command (`docker compose up -d`), without polluting your OS with local Postgres installs. |

### How Docker Should Be Used
* **Full Containerization (`docker-compose.yml`):** Run **both** the **Node.js/TypeScript API** (`Dockerfile`) and **PostgreSQL 16** inside Docker Compose (`docker compose up --build`).
* **Why?** Single-command startup, identical runtime environment across machines, clean scaling/networking between services (`db` hostname), and easy reset/re-seed for your interview demo.

---

## 3. Database Schema & Indexing ("Why This?")

We need **2 relational tables**: `players` and `player_inventory`.

```mermaid
erDiagram
    PLAYERS ||--o{ PLAYER_INVENTORY : owns
    PLAYERS {
        serial id PK
        varchar username UK "NOT NULL"
        integer coins "DEFAULT 0, >= 0"
        integer high_score "DEFAULT 0, >= 0"
        timestamptz created_at
        timestamptz updated_at
    }
    PLAYER_INVENTORY {
        serial id PK
        integer player_id FK "ON DELETE CASCADE"
        varchar item_code "NOT NULL"
        integer quantity "NOT NULL, > 0"
        timestamptz updated_at
    }
```

### SQL Schema (`migrations/001_init.sql`)

```sql
CREATE TABLE IF NOT EXISTS players (
    id          SERIAL PRIMARY KEY,
    username    VARCHAR(50) NOT NULL UNIQUE,
    coins       INTEGER NOT NULL DEFAULT 0 CHECK (coins >= 0),
    high_score  INTEGER NOT NULL DEFAULT 0 CHECK (high_score >= 0),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS player_inventory (
    id          SERIAL PRIMARY KEY,
    player_id   INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    item_code   VARCHAR(64) NOT NULL,
    quantity    INTEGER NOT NULL CHECK (quantity > 0),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_player_item UNIQUE (player_id, item_code)
);

-- Index for fast leaderboard sorting
CREATE INDEX IF NOT EXISTS idx_players_high_score_desc
    ON players (high_score DESC, id ASC);
```

### Design Decisions ("Why This?")
1. **`SERIAL` vs `UUID` for `playerId`:**
   * **`SERIAL` (auto-incrementing integer)** is recommended here because it makes live `curl` testing during an interview effortless (`/api/v1/players/1` vs typing a 36-character UUID).
   * *(Trade-off to mention in interview: In production, `UUID` prevents ID enumeration, so switching to `UUID DEFAULT gen_random_uuid()` is a trivial 1-line change.)*
2. **Database-Level `CHECK` Constraints (`coins >= 0`, `high_score >= 0`, `quantity > 0`):**
   * Even if a bug slips past API validation, PostgreSQL itself refuses to store invalid negative values. Defense in depth.
3. **`UNIQUE (player_id, item_code)` Composite Constraint:**
   * Enforces the assignment rule *"increment the quantity cleanly rather than creating duplicate rows"* at the database level, and enables atomic `INSERT ... ON CONFLICT DO UPDATE`.
4. **Index on `high_score DESC`:**
   * `username` already gets a unique B-tree index automatically from `UNIQUE`. Adding `idx_players_high_score_desc` makes `GET /api/v1/leaderboard` an index scan instead of a full table sort as the player base grows.
5. **`ON DELETE CASCADE`:**
   * Keeps referential integrity clean—if a player is ever deleted, their inventory rows are automatically cleaned up.

---

## 4. API Endpoints Specification ("Why This?")

Base URL: `/api/v1`

### 1. Create Player
* **Endpoint:** `POST /api/v1/players`
* **Request Body:**
  ```json
  {
    "username": "hero_01",
    "coins": 100
  }
  ```
  *(Note: `coins` is optional, defaults to `0`. Must be a non-negative integer if provided.)*
* **Responses:**
  * `201 Created`: Returns created player object (`id`, `username`, `coins`, `highScore`, `createdAt`).
  * `400 Bad Request`: Missing/empty `username` or invalid `coins` (e.g., negative or float).
  * `409 Conflict`: `username` already exists (catch Postgres error code `23505` for unique violation).
* **Why This?**
  * Catching Postgres error `23505` directly instead of doing a separate `SELECT` before `INSERT` avoids a race condition where two concurrent requests try to register the same username at the exact same millisecond.

---

### 2. Get Player Summary
* **Endpoint:** `GET /api/v1/players/{playerId}`
* **Responses:**
  * `200 OK`:
    ```json
    {
      "id": 1,
      "username": "hero_01",
      "coins": 100,
      "highScore": 450,
      "inventory": [
        { "itemCode": "health_potion", "quantity": 2 }
      ],
      "createdAt": "2026-12-17T07:50:00.000Z"
    }
    ```
  * `400 Bad Request`: Non-integer `playerId` (e.g., `/players/abc`).
  * `404 Not Found`: Player ID does not exist.
* **Why This?**
  * Runs two simple queries (or a `LEFT JOIN`)—returning a clean empty array `[]` for `inventory` if the player owns no items yet, rather than `null`.

---

### 3. Grant / Purchase Item
* **Endpoint:** `POST /api/v1/players/{playerId}/inventory`
* **Request Body:**
  ```json
  {
    "itemCode": "health_potion",
    "quantity": 2
  }
  ```
* **SQL Logic (Atomic Upsert):**
  ```sql
  INSERT INTO player_inventory (player_id, item_code, quantity)
  VALUES ($1, $2, $3)
  ON CONFLICT (player_id, item_code)
  DO UPDATE SET
      quantity = player_inventory.quantity + EXCLUDED.quantity,
      updated_at = NOW()
  RETURNING item_code AS "itemCode", quantity;
  ```
* **Responses:**
  * `200 OK`: Returns updated item `{ "itemCode": "health_potion", "quantity": 4 }`.
  * `400 Bad Request`: `quantity` is `<= 0`, not an integer, or `itemCode` is empty.
  * `404 Not Found`: `playerId` does not exist (handle Postgres FK violation `23503` or check player existence).
* **Why This?**
  * `ON CONFLICT ... DO UPDATE` is a **single atomic database operation**. Even if Unity accidentally fires two grant requests at the exact same time, neither update is lost and no duplicate row can ever be created.

---

### 4. Submit Run / Update Score & Coins
* **Endpoint:** `POST /api/v1/players/{playerId}/runs`
* **Request Body:**
  ```json
  {
    "scoreEarned": 1200,
    "coinsEarned": 50
  }
  ```
* **SQL Logic (Atomic Update inside Transaction):**
  ```sql
  BEGIN;

  UPDATE players
  SET
      high_score = GREATEST(high_score, $2),
      coins      = coins + $3,
      updated_at = NOW()
  WHERE id = $1
  RETURNING id, username, coins, high_score AS "highScore";

  COMMIT;
  ```
* **Responses:**
  * `200 OK`: Returns updated player stats (`id`, `username`, `coins`, `highScore`).
  * `400 Bad Request`: `scoreEarned` or `coinsEarned` is negative, missing, or not an integer (`0` is allowed!).
  * `404 Not Found`: `playerId` does not exist (`rowCount === 0`).
* **Why This?**
  * Using `GREATEST(high_score, $2)` and `coins + $3` inside a single `UPDATE` statement (wrapped in a transaction) guarantees **atomicity** and prevents **lost updates** under concurrent requests—much safer than reading `high_score` into Node.js, comparing in JS, and writing it back.

---

### 5. Top Leaderboard
* **Endpoint:** `GET /api/v1/leaderboard?limit=10`
* **Query Params:**
  * `limit` (optional): Default `10`, minimum `1`, maximum `50`.
  * If `limit > 50`, clamp to `50` (or return `400` if non-numeric / `< 1`).
* **SQL Logic:**
  ```sql
  SELECT id, username, high_score AS "highScore", coins
  FROM players
  ORDER BY high_score DESC, id ASC
  LIMIT $1;
  ```
* **Responses:**
  * `200 OK`:
    ```json
    {
      "limit": 10,
      "players": [
        { "rank": 1, "id": 3, "username": "pro_gamer", "highScore": 5000, "coins": 320 }
      ]
    }
    ```
* **Why This?**
  * Clamping `limit` to a max of `50` protects the database from someone requesting `?limit=9999999`. Adding `id ASC` as a secondary sort ensures deterministic tie-breaking.

---

## 5. Reliability, Error Handling & Bonus Auth

### Consistent JSON Error Format
Every error response (400, 401, 404, 409, 500) should follow one predictable structure so the Unity client can parse it easily:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "quantity must be a positive integer",
    "details": []
  }
}
```

* **Global Express Error Middleware:** Catches unhandled exceptions, logs the full stack trace on the server, and returns a clean `500 Internal Server Error` without leaking database credentials or stack traces to the client.
* **Parameterized Queries (`$1, $2, ...`):** 100% protection against SQL injection.

### Configuration & Secrets (`.env.example`)
Never hardcode database credentials or API keys.
```env
PORT=3000
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/game_backend
API_KEY=dev-secret-key-change-me
```

### Bonus: Basic API Key Auth (`X-API-Key`)
* Protect all **write routes** (`POST /api/v1/players`, `POST .../inventory`, `POST .../runs`) with a lightweight middleware checking `req.header('X-API-Key') === process.env.API_KEY`.
* Leave **read routes** (`GET /players/:id`, `GET /leaderboard`, `GET /health`) public—or document clearly which routes require the header.
* Return `401 Unauthorized` if missing or invalid.
* **Why This?** Takes ~15 lines of code, directly hits the bonus requirement, and shows security awareness.

---

## 6. Recommended Project Structure

```text
game-backend/
├── Dockerfile               # Multi-stage Node.js + TypeScript build
├── docker-compose.yml       # API service + PostgreSQL 16 containers
├── .dockerignore
├── .env.example             # Sample environment variables
├── .gitignore               # Ignores node_modules, dist, .env
├── package.json             # Scripts: dev, build, start, migrate, seed
├── tsconfig.json            # TypeScript compiler configuration
├── README.md                # Setup, architecture, & Postman/curl examples
├── migrations/
│   ├── 001_init.sql         # Tables, constraints, indexes
│   └── seed.sql             # Sample players & items for quick demo
└── src/
    ├── index.ts             # Entry point & server startup
    ├── app.ts               # Express app, JSON parser, routes, error handler
    ├── db/
    │   ├── pool.ts          # pg Pool configuration
    │   └── migrate.ts       # Simple script to run SQL migrations/seeds
    ├── middleware/
    │   ├── apiKeyAuth.ts    # Bonus X-API-Key check for write routes
    │   └── errorHandler.ts  # Centralized JSON error formatter
    ├── routes/
    │   ├── players.routes.ts
    │   └── leaderboard.routes.ts
    └── validators/
        └── schemas.ts       # Zod validation schemas
```

---

## 7. Execution Plan & Interview Showcase Checklist

1. **Step 1 (30 min):** Set up `docker-compose.yml`, `.env`, `package.json`, and `001_init.sql` + `seed.sql`. Verify Postgres starts cleanly.
2. **Step 2 (90 min):** Build `db/pool.js`, Zod schemas, and all 5 endpoints with atomic SQL (`ON CONFLICT` and `GREATEST`).
3. **Step 3 (30 min):** Add centralized error handling, `404`/`409`/`400` edge-case handling, and bonus `X-API-Key` middleware.
4. **Step 4 (45 min):** Test every endpoint + edge case with `curl` (or a test script), and write a clear `README.md` with copy-pasteable `curl` commands.
5. **Interview Readiness:** Before the interview, run `docker compose up -d && npm run migrate && npm run seed && npm run dev` and keep a terminal or Postman/Thunder Client tab ready to demo live requests and inspect the Postgres tables.
