-- Cycle Alerts feature: tracked parts, their count history, reset history,
-- in-app notifications, and an optional user email for alert emails.
-- Apply with `prisma db execute --file ...` (raw SQL). The shared database is
-- not managed by Prisma Migrate — never run `prisma migrate` / `db push` on it.

IF COL_LENGTH('cmms_users', 'email') IS NULL
  ALTER TABLE cmms_users ADD email NVARCHAR(200) NULL;

IF OBJECT_ID('cmms_cycle_counters', 'U') IS NULL
CREATE TABLE cmms_cycle_counters (
  id                   INT IDENTITY(1,1) PRIMARY KEY,
  asset_id             VARCHAR(30)   NOT NULL,
  part_name            NVARCHAR(200) NOT NULL,
  unit                 NVARCHAR(30)  NOT NULL DEFAULT 'cycles',
  limit_cycles         INT           NOT NULL,
  alert_percent        INT           NOT NULL DEFAULT 90,
  current_count        INT           NOT NULL DEFAULT 0,
  owner_id             VARCHAR(20)   NOT NULL,
  api_key_hash         VARCHAR(64)   NOT NULL,
  log_keyword          NVARCHAR(200) NULL,
  log_cycles_per_match INT           NOT NULL DEFAULT 1,
  warned_at            DATETIME2     NULL,
  limit_reached_at     DATETIME2     NULL,
  is_active            BIT           NOT NULL DEFAULT 1,
  created_at           DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
  updated_at           DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_cmms_cycle_counters_asset_id')
  CREATE INDEX IX_cmms_cycle_counters_asset_id ON cmms_cycle_counters (asset_id);

IF OBJECT_ID('cmms_cycle_events', 'U') IS NULL
CREATE TABLE cmms_cycle_events (
  id          INT IDENTITY(1,1) PRIMARY KEY,
  counter_id  INT           NOT NULL REFERENCES cmms_cycle_counters(id) ON DELETE CASCADE,
  delta       INT           NOT NULL,
  source      VARCHAR(10)   NOT NULL,
  external_id VARCHAR(100)  NULL,
  note        NVARCHAR(300) NULL,
  created_by  VARCHAR(20)   NULL,
  created_at  DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_cmms_cycle_events_counter_created')
  CREATE INDEX IX_cmms_cycle_events_counter_created ON cmms_cycle_events (counter_id, created_at);

IF OBJECT_ID('cmms_cycle_resets', 'U') IS NULL
CREATE TABLE cmms_cycle_resets (
  id             INT IDENTITY(1,1) PRIMARY KEY,
  counter_id     INT           NOT NULL REFERENCES cmms_cycle_counters(id) ON DELETE CASCADE,
  count_at_reset INT           NOT NULL,
  reset_by       VARCHAR(20)   NOT NULL,
  note           NVARCHAR(300) NULL,
  created_at     DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
);

IF OBJECT_ID('cmms_notifications', 'U') IS NULL
CREATE TABLE cmms_notifications (
  id         INT IDENTITY(1,1) PRIMARY KEY,
  user_id    VARCHAR(20)   NOT NULL,
  type       VARCHAR(30)   NOT NULL,
  title      NVARCHAR(200) NOT NULL,
  message    NVARCHAR(500) NOT NULL,
  link       VARCHAR(100)  NULL,
  is_read    BIT           NOT NULL DEFAULT 0,
  created_at DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_cmms_notifications_user_read')
  CREATE INDEX IX_cmms_notifications_user_read ON cmms_notifications (user_id, is_read);
