-- Coreles — заготовка схемы PostgreSQL для будущего перехода с JSON-хранилища.
-- ВНИМАНИЕ: миграция НЕ применялась (PostgreSQL в среде разработки отсутствует).
-- Local Mode работает без БД: core/internal/store/store.go (JSON-файл coreles-data.json).

BEGIN;

CREATE TABLE IF NOT EXISTS servers (
    id           TEXT PRIMARY KEY,
    name         TEXT NOT NULL,
    ip           TEXT NOT NULL,
    domain       TEXT NOT NULL DEFAULT '',
    country      TEXT NOT NULL DEFAULT '',
    role         TEXT NOT NULL DEFAULT 'EXIT' CHECK (role IN ('ENTRY', 'TRANSIT', 'EXIT')),
    status       TEXT NOT NULL DEFAULT 'online' CHECK (status IN ('online', 'degraded', 'offline')),
    cpu          DOUBLE PRECISION NOT NULL DEFAULT 0,
    ram          DOUBLE PRECISION NOT NULL DEFAULT 0,
    uptime       BIGINT NOT NULL DEFAULT 0,
    traffic_in   BIGINT NOT NULL DEFAULT 0,
    traffic_out  BIGINT NOT NULL DEFAULT 0,
    agent        TEXT NOT NULL DEFAULT '',
    last_seen    TIMESTAMPTZ,
    source       TEXT NOT NULL DEFAULT 'local',
    x            DOUBLE PRECISION NOT NULL DEFAULT 0,
    y            DOUBLE PRECISION NOT NULL DEFAULT 0,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS links (
    id          TEXT PRIMARY KEY,
    from_id     TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    to_id       TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'degraded', 'down')),
    direction   TEXT NOT NULL DEFAULT 'both' CHECK (direction IN ('both', 'from-to')),
    source      TEXT NOT NULL DEFAULT 'local',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_links_from ON links(from_id);
CREATE INDEX IF NOT EXISTS idx_links_to ON links(to_id);

CREATE TABLE IF NOT EXISTS clients (
    id             TEXT PRIMARY KEY,
    name           TEXT NOT NULL,
    status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'expired')),
    plan           TEXT NOT NULL DEFAULT 'Standard' CHECK (plan IN ('Free', 'Standard', 'Pro', 'Business')),
    expires_at     DATE,
    traffic_used   BIGINT NOT NULL DEFAULT 0,
    traffic_limit  BIGINT NOT NULL DEFAULT 0,
    last_active    TIMESTAMPTZ,
    history        JSONB NOT NULL DEFAULT '[]'::jsonb,
    source         TEXT NOT NULL DEFAULT 'local',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS protocols (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    version     TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL DEFAULT 'simulated' CHECK (status IN ('simulated', 'disabled', 'ready')),
    compatible  TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    engine      TEXT NOT NULL DEFAULT '',
    adapter     TEXT NOT NULL DEFAULT '',
    settings    JSONB NOT NULL DEFAULT '{}'::jsonb,
    source      TEXT NOT NULL DEFAULT 'local'
);

CREATE TABLE IF NOT EXISTS events (
    id          TEXT PRIMARY KEY,
    time        TIMESTAMPTZ NOT NULL DEFAULT now(),
    category    TEXT NOT NULL,
    level       TEXT NOT NULL CHECK (level IN ('info', 'warn', 'error')),
    message     TEXT NOT NULL,
    source      TEXT NOT NULL DEFAULT 'local'
);
CREATE INDEX IF NOT EXISTS idx_events_time ON events(time DESC);
CREATE INDEX IF NOT EXISTS idx_events_category ON events(category);

CREATE TABLE IF NOT EXISTS themes (
    id        TEXT PRIMARY KEY,
    name      TEXT NOT NULL,
    built_in  BOOLEAN NOT NULL DEFAULT false,
    vars      JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS settings (
    id             SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    language       TEXT NOT NULL DEFAULT 'ru',
    theme_id       TEXT NOT NULL DEFAULT 'granite-dark',
    notifications  BOOLEAN NOT NULL DEFAULT true,
    compact        BOOLEAN NOT NULL DEFAULT false,
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS geo_entries (
    domain      TEXT PRIMARY KEY,
    service     TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL DEFAULT 'unknown' CHECK (status IN ('open', 'restricted', 'blocked', 'unknown')),
    note        TEXT NOT NULL DEFAULT '',
    checked_at  TIMESTAMPTZ,
    source      TEXT NOT NULL DEFAULT 'local'
);

CREATE TABLE IF NOT EXISTS metrics_history (
    id           BIGSERIAL PRIMARY KEY,
    time         TIMESTAMPTZ NOT NULL DEFAULT now(),
    cpu          DOUBLE PRECISION NOT NULL,
    ram          DOUBLE PRECISION NOT NULL,
    connections  INTEGER NOT NULL,
    net_in       DOUBLE PRECISION NOT NULL,
    net_out      DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_metrics_time ON metrics_history(time DESC);

COMMIT;
