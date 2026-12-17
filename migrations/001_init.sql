CREATE TABLE IF NOT EXISTS players (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    username    TEXT NOT NULL UNIQUE,
    coins       INTEGER NOT NULL DEFAULT 0 CHECK (coins >= 0),
    high_score  INTEGER NOT NULL DEFAULT 0 CHECK (high_score >= 0),
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS player_inventory (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    player_id   INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    item_code   TEXT NOT NULL,
    quantity    INTEGER NOT NULL CHECK (quantity > 0),
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CONSTRAINT uq_player_item UNIQUE (player_id, item_code)
);

-- Index for fast leaderboard sorting with deterministic tie-breaking
CREATE INDEX IF NOT EXISTS idx_players_high_score_desc
    ON players (high_score DESC, id ASC);
