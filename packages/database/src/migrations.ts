import type BetterSqlite3 from 'better-sqlite3'

export interface Migration {
  readonly version: number
  readonly name: string
  /**
   * A table rebuild that must preserve child foreign keys (for example widening a
   * CHECK enum on a table other rows reference). SQLite's documented recipe needs
   * `PRAGMA foreign_keys=OFF` OUTSIDE a transaction; the runner then verifies
   * `foreign_key_check` inside the migration transaction before it commits.
   */
  readonly disableForeignKeys?: boolean
  readonly up: (database: BetterSqlite3.Database) => void
}

const createInitialSchema = (fts5Available: boolean): Migration => ({
  version: 1,
  name: 'initial_schema',
  up(database) {
    database.exec(`
      CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );

      CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        title TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        model_override TEXT,
        workspace_path TEXT,
        archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1))
      );

      CREATE TABLE messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system', 'tool')),
        content TEXT NOT NULL,
        tool_calls_json TEXT,
        tool_result_json TEXT,
        tokens_in INTEGER,
        tokens_out INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE providers (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        label TEXT NOT NULL,
        base_url TEXT,
        key_ref TEXT,
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        default_model TEXT,
        models_cache_json TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE tutorial_progress (
        item_id TEXT PRIMARY KEY,
        completed_at INTEGER NOT NULL
      );

      CREATE INDEX messages_session_id_created_at_idx
        ON messages(session_id, created_at);
    `)

    if (!fts5Available) return

    database.exec(`
      CREATE VIRTUAL TABLE messages_fts USING fts5(
        id UNINDEXED,
        session_id UNINDEXED,
        content,
        content='messages',
        content_rowid='rowid'
      );

      CREATE TRIGGER messages_fts_after_insert AFTER INSERT ON messages BEGIN
        INSERT INTO messages_fts(rowid, id, session_id, content)
        VALUES (new.rowid, new.id, new.session_id, new.content);
      END;

      CREATE TRIGGER messages_fts_after_delete AFTER DELETE ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, id, session_id, content)
        VALUES ('delete', old.rowid, old.id, old.session_id, old.content);
      END;

      CREATE TRIGGER messages_fts_after_update AFTER UPDATE ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, id, session_id, content)
        VALUES ('delete', old.rowid, old.id, old.session_id, old.content);
        INSERT INTO messages_fts(rowid, id, session_id, content)
        VALUES (new.rowid, new.id, new.session_id, new.content);
      END;

      INSERT INTO messages_fts(messages_fts) VALUES ('rebuild');
    `)
  }
})

const addMessageStatus: Migration = {
  version: 2,
  name: 'add_message_status',
  up(database) {
    database.exec(`
      ALTER TABLE messages
      ADD COLUMN status TEXT NOT NULL DEFAULT 'completed'
        CHECK (status IN ('streaming', 'completed', 'interrupted', 'error'))
    `)
  }
}

const addPromptAttribution: Migration = {
  version: 3,
  name: 'add_prompt_attribution',
  up(database) {
    database.exec(`
      CREATE TABLE session_origins (
        session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('manual', 'task', 'tutorial')),
        origin_id TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX session_origins_kind_origin_id_idx
        ON session_origins(kind, origin_id);
    `)
  }
}

const addGatewaySchedules: Migration = {
  version: 4,
  name: 'add_gateway_schedules',
  up(database) {
    database.exec(`
      CREATE TABLE schedules (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 64),
        kind TEXT NOT NULL CHECK (kind IN ('cron', 'interval', 'once')),
        cron_expression TEXT,
        interval_ms INTEGER,
        run_at INTEGER,
        timezone TEXT NOT NULL,
        prompt TEXT NOT NULL,
        model TEXT,
        delivery_kind TEXT NOT NULL DEFAULT 'app'
          CHECK (delivery_kind IN ('app', 'channel')),
        delivery_target TEXT,
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        timeout_ms INTEGER NOT NULL DEFAULT 900000
          CHECK (timeout_ms BETWEEN 60000 AND 1800000),
        retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count BETWEEN 0 AND 3),
        overlap_policy TEXT NOT NULL DEFAULT 'skip'
          CHECK (overlap_policy IN ('skip', 'queue')),
        missed_run_policy TEXT NOT NULL DEFAULT 'skip'
          CHECK (missed_run_policy IN ('skip', 'catch_up')),
        next_run_at INTEGER,
        last_run_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
        CHECK (
          (kind = 'cron' AND cron_expression IS NOT NULL AND interval_ms IS NULL AND run_at IS NULL)
          OR (kind = 'interval' AND cron_expression IS NULL AND interval_ms IS NOT NULL AND run_at IS NULL)
          OR (kind = 'once' AND cron_expression IS NULL AND interval_ms IS NULL AND run_at IS NOT NULL)
        ),
        CHECK (delivery_kind != 'channel' OR delivery_target IS NOT NULL)
      );

      CREATE INDEX schedules_enabled_next_run_at_idx
        ON schedules(enabled, next_run_at);

      CREATE TABLE schedule_runs (
        id TEXT PRIMARY KEY,
        schedule_id TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
        session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
        status TEXT NOT NULL DEFAULT 'queued'
          CHECK (status IN ('queued', 'running', 'success', 'failed', 'cancelled', 'timed_out', 'skipped')),
        attempt INTEGER NOT NULL DEFAULT 1 CHECK (attempt > 0),
        queued_at INTEGER NOT NULL,
        started_at INTEGER,
        finished_at INTEGER,
        output_summary TEXT,
        error TEXT,
        trigger TEXT NOT NULL
          CHECK (trigger IN ('scheduled', 'manual', 'catch_up', 'heartbeat')),
        occurrence_at INTEGER NOT NULL,
        cancellation_requested INTEGER NOT NULL DEFAULT 0
          CHECK (cancellation_requested IN (0, 1)),
        UNIQUE(schedule_id, occurrence_at)
      );

      CREATE INDEX schedule_runs_schedule_queued_at_idx
        ON schedule_runs(schedule_id, queued_at DESC);
      CREATE INDEX schedule_runs_status_queued_at_idx
        ON schedule_runs(status, queued_at);
    `)
  }
}

const addChannelSecurityState: Migration = {
  version: 5,
  name: 'add_channel_security_state',
  up(database) {
    database.exec(`
      CREATE TABLE channel_configurations (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 120),
        config_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'unconfigured'
          CHECK (status IN ('unconfigured', 'connecting', 'connected', 'error')),
        owner_kind TEXT CHECK (owner_kind IN ('user', 'group')),
        owner_id TEXT,
        last_error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
        CHECK (
          (owner_kind IS NULL AND owner_id IS NULL)
          OR (owner_kind IS NOT NULL AND owner_id IS NOT NULL)
        )
      );

      CREATE TABLE channel_allowlist_peers (
        channel_id TEXT NOT NULL REFERENCES channel_configurations(id) ON DELETE CASCADE,
        peer_kind TEXT NOT NULL CHECK (peer_kind IN ('user', 'group')),
        peer_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (channel_id, peer_kind, peer_id)
      );

      CREATE TABLE channel_session_bindings (
        channel_id TEXT NOT NULL REFERENCES channel_configurations(id) ON DELETE CASCADE,
        peer_kind TEXT NOT NULL CHECK (peer_kind IN ('user', 'group')),
        peer_id TEXT NOT NULL,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (channel_id, peer_kind, peer_id),
        UNIQUE (channel_id, session_id)
      );

      CREATE TABLE channel_pairing_challenges (
        channel_id TEXT PRIMARY KEY REFERENCES channel_configurations(id) ON DELETE CASCADE,
        code_digest TEXT NOT NULL CHECK (length(code_digest) = 64),
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE channel_seen_events (
        channel_id TEXT NOT NULL REFERENCES channel_configurations(id) ON DELETE CASCADE,
        event_id TEXT NOT NULL,
        seen_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        PRIMARY KEY (channel_id, event_id)
      );

      CREATE INDEX channel_seen_events_expiry_idx
        ON channel_seen_events(expires_at, seen_at);

      CREATE TABLE channel_security_audit (
        id TEXT PRIMARY KEY,
        channel_id TEXT REFERENCES channel_configurations(id) ON DELETE SET NULL,
        event_type TEXT NOT NULL CHECK (event_type IN (
          'pairing_attempt',
          'unauthorized_sender',
          'duplicate_event',
          'rate_limit_rejection',
          'connector_failure'
        )),
        outcome TEXT NOT NULL CHECK (outcome IN ('accepted', 'rejected', 'failed')),
        peer_ref TEXT,
        event_ref TEXT,
        detail TEXT,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );

      CREATE INDEX channel_security_audit_expiry_idx
        ON channel_security_audit(expires_at, created_at);
      CREATE INDEX channel_security_audit_channel_created_idx
        ON channel_security_audit(channel_id, created_at DESC);
    `)
  }
}

const addMeetingsAndAttachments: Migration = {
  version: 6,
  name: 'add_meetings_and_attachments',
  up(database) {
    database.exec(`
      CREATE TABLE meetings (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
        source TEXT NOT NULL CHECK (source IN ('recorded', 'imported', 'manual')),
        status TEXT NOT NULL CHECK (status IN (
          'ready', 'recording', 'imported', 'awaiting_transcript', 'complete'
        )),
        audio_path TEXT,
        duration_sec INTEGER CHECK (duration_sec IS NULL OR duration_sec >= 0),
        transcript TEXT NOT NULL DEFAULT '',
        summary TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX meetings_created_at_idx ON meetings(created_at DESC);

      CREATE TABLE chat_attachments (
        id TEXT PRIMARY KEY,
        message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 255),
        mime_type TEXT NOT NULL,
        size INTEGER NOT NULL CHECK (size > 0),
        path TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX chat_attachments_message_id_idx ON chat_attachments(message_id);
    `)
  }
}

const addMessageSequence: Migration = {
  version: 7,
  name: 'add_message_sequence',
  up(database) {
    /**
     * A monotonic per-session ordering column.
     *
     * `ORDER BY created_at, id` was nondeterministic: several messages are
     * written inside the same millisecond during a streamed turn (the user
     * message, the assistant message, then the tool message), and `id` is a
     * random UUID, so the tiebreak was effectively random. That made transcript
     * order — and `deleteFrom`, which deletes "at or after" a message — depend
     * on UUID luck. It showed up as a chat-service test that passed roughly
     * 40% of runs.
     *
     * A per-session counter is the honest fix: it is assigned at insert time,
     * it is stable across restarts, and it orders exactly the way the
     * transcript must read. `created_at` stays for display.
     *
     * Backfill assigns sequence by the previous best-effort order, so existing
     * rows keep the order they already displayed.
     */
    database.exec(`
      ALTER TABLE messages ADD COLUMN seq INTEGER NOT NULL DEFAULT 0;
    `)
    database.exec(`
      UPDATE messages
      SET seq = (
        SELECT COUNT(*)
        FROM messages AS earlier
        WHERE earlier.session_id = messages.session_id
          AND (
            earlier.created_at < messages.created_at
            OR (earlier.created_at = messages.created_at AND earlier.rowid <= messages.rowid)
          )
      );
    `)
    database.exec(`
      CREATE INDEX IF NOT EXISTS messages_session_seq_idx ON messages(session_id, seq);
    `)
  }
}

/**
 * Learned procedures, persisted.
 *
 * The skill store in `@openassist/computer-use` was an in-memory `Map`, which
 * meant every procedure the agent learned from a user's session was discarded
 * when the app closed. "Learns from your work" is not a feature if the learning
 * does not outlive the process, so the records live here now.
 *
 * `steps` is stored as JSON text rather than a normalised child table. The
 * steps are an opaque ordered program that is only ever read back whole — the
 * code never queries "all steps whose action is left_click" — so a join would
 * add a table and a load pattern without buying anything.
 *
 * `skill_trials` exists separately because trials are append-only history: they
 * are the evidence behind the success ratio, and keeping them lets a promotion
 * decision be re-derived later rather than trusted.
 */
const addSkills: Migration = {
  version: 8,
  name: 'add_skills',
  up(database) {
    database.exec(`
      CREATE TABLE IF NOT EXISTS skills (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        app TEXT NOT NULL,
        min_tier TEXT NOT NULL,
        status TEXT NOT NULL,
        steps TEXT NOT NULL,
        success_count INTEGER NOT NULL DEFAULT 0,
        trial_count INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `)
    database.exec(`
      CREATE INDEX IF NOT EXISTS skills_app_status_idx ON skills(app, status);
    `)
    // The retrieval path ranks by the Wilson lower bound over successes and
    // trials, so those two columns are what the query filters on. Without this
    // index a recall scans every learned skill on every turn.
    database.exec(`
      CREATE INDEX IF NOT EXISTS skills_rank_idx ON skills(status, success_count, trial_count);
    `)
    database.exec(`
      CREATE TABLE IF NOT EXISTS skill_trials (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        skill_id TEXT NOT NULL,
        succeeded INTEGER NOT NULL,
        at INTEGER NOT NULL,
        note TEXT NOT NULL DEFAULT ''
      );
    `)
    database.exec(`
      CREATE INDEX IF NOT EXISTS skill_trials_skill_idx ON skill_trials(skill_id, at);
    `)
  }
}

/**
 * Message editing and branching.
 *
 * Until now a conversation was a flat list ordered by `seq`, and "regenerate"
 * DELETED the old assistant reply and everything after it. That threw away work:
 * a user could never compare two answers or return to the first. Editing an
 * earlier message was not possible at all.
 *
 * The honest model for this is a tree. `parent_id` makes each message point at
 * the message it follows; regenerating an assistant reply, or editing a user
 * message, now appends a NEW sibling under the same parent instead of deleting,
 * so both variants survive. The transcript the user sees is one root-to-leaf
 * path through that tree — the "active branch".
 *
 * The active branch is a single pointer per session. It lives in its own table
 * rather than a column on `sessions`, so the sessions schema, row type, and
 * public contract are all untouched by this change. `leaf_id` is not a foreign
 * key: `deleteFrom` can remove the row it names, and the reader already falls
 * back to the newest message when the pointer dangles, so a stale pointer is
 * harmless rather than a constraint violation.
 *
 * Backfill preserves exactly what every existing conversation already showed:
 * each row's parent becomes the row with the next-lower `seq` in its session,
 * and the active leaf becomes the highest-`seq` row — i.e. the flat list is
 * reinterpreted as one straight branch with no siblings.
 */
const addMessageBranching: Migration = {
  version: 9,
  name: 'add_message_branching',
  up(database) {
    database.exec(`
      ALTER TABLE messages ADD COLUMN parent_id TEXT;
    `)
    database.exec(`
      UPDATE messages
      SET parent_id = (
        SELECT earlier.id
        FROM messages AS earlier
        WHERE earlier.session_id = messages.session_id
          AND earlier.seq < messages.seq
        ORDER BY earlier.seq DESC
        LIMIT 1
      );
    `)
    database.exec(`
      CREATE INDEX IF NOT EXISTS messages_session_parent_idx
        ON messages(session_id, parent_id);
    `)
    database.exec(`
      CREATE TABLE session_active_branch (
        session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
        leaf_id TEXT NOT NULL
      );
    `)
    database.exec(`
      INSERT INTO session_active_branch (session_id, leaf_id)
      SELECT session_id, id
      FROM messages AS m
      WHERE m.seq = (
        SELECT MAX(inner.seq)
        FROM messages AS inner
        WHERE inner.session_id = m.session_id
      );
    `)
  }
}

/**
 * Code IDE section (PRDIDE §11.5).
 *
 * The Code section reuses SXCLAW's single workspace pointer (the `settings`
 * row the chat tools and ide-service already read) as the ACTIVE workspace.
 * These tables only add what that pointer cannot express:
 *
 *  - `code_workspaces`: the recents list and per-folder permission level,
 *    keyed by absolute root path. Deleting a recent never touches the
 *    workspace pointer itself.
 *  - `code_ui_state`: per-workspace layout (sidebar tab/width, open tabs)
 *    so the IDE restores exactly where the developer left off. Layout is
 *    stored as validated JSON; the shape lives in shared-contracts
 *    (`codeUiStateSchema`), and rows are keyed by workspace id so removing
 *    a recent cascades its layout away with it.
 */
const addCodeIdeWorkspaces: Migration = {
  version: 10,
  name: 'add_code_ide_workspaces',
  up(database) {
    database.exec(`
      CREATE TABLE code_workspaces (
        id TEXT PRIMARY KEY,
        root_path TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        permission_level TEXT NOT NULL DEFAULT 'propose'
          CHECK (permission_level IN ('read-only', 'propose', 'edit', 'execute')),
        opened_at INTEGER NOT NULL,
        last_opened_at INTEGER NOT NULL
      );
    `)
    database.exec(`
      CREATE INDEX IF NOT EXISTS code_workspaces_recent_idx
        ON code_workspaces(last_opened_at DESC);
    `)
    database.exec(`
      CREATE TABLE code_ui_state (
        workspace_id TEXT PRIMARY KEY REFERENCES code_workspaces(id) ON DELETE CASCADE,
        layout_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `)
  }
}

/**
 * Code AI chat persistence (PRDIDE §11.5, PHASE 8).
 *
 * Sessions live per workspace concept but are NOT keyed by workspace — the
 * user may ask questions before opening a folder, and a session survives a
 * workspace switch. Titles are derived from the first user message and are
 * user-renameable later. Messages are append-only; an interrupted assistant
 * message keeps its partial content with `interrupted = 1` — deleting it
 * would rewrite history (RULE C applies to the transcript too).
 */
const addCodeChat: Migration = {
  version: 11,
  name: 'add_code_chat',
  up(database) {
    database.exec(`
      CREATE TABLE code_chat_sessions (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        model_ref TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `)
    database.exec(`
      CREATE INDEX IF NOT EXISTS code_chat_sessions_updated_idx
        ON code_chat_sessions(updated_at DESC);
    `)
    database.exec(`
      CREATE TABLE code_chat_messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES code_chat_sessions(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
        content TEXT NOT NULL,
        interrupted INTEGER NOT NULL DEFAULT 0 CHECK (interrupted IN (0, 1)),
        model_ref TEXT,
        created_at INTEGER NOT NULL
      );
    `)
    database.exec(`
      CREATE INDEX IF NOT EXISTS code_chat_messages_session_idx
        ON code_chat_messages(session_id, created_at);
    `)
  }
}

/**
 * Repository context map cache (PRDIDE §9.2, PHASE 9).
 *
 * The Code section builds a budgeted repository map on folder open — directory
 * skeleton, detected languages/frameworks, entry points, scripts, dependency
 * names, a symbol outline, and a git summary. Rebuilding it on every request
 * would rescan the tree needlessly, so the derived map is cached here as
 * validated JSON keyed by the workspace row.
 *
 * A nullable column (not a new table) is deliberate: the cache is a pure
 * function of the tree and can be discarded and rebuilt at any time, so it has
 * no independent lifecycle worth a foreign-key relationship. `map_cache_at`
 * records when it was built so a stale cache can be recognised and rebuilt.
 */
const addCodeContextMap: Migration = {
  version: 12,
  name: 'add_code_context_map',
  up(database) {
    database.exec(`ALTER TABLE code_workspaces ADD COLUMN map_cache_json TEXT;`)
    database.exec(`ALTER TABLE code_workspaces ADD COLUMN map_cache_at INTEGER;`)
  }
}

/**
 * Structured patch records (PRDIDE §7.3, §11.5, PHASE 10).
 *
 * A patch the agent (or the user, by hand) proposes is persisted BEFORE it is
 * applied, so the Changes review surface can list what is pending, an accepted
 * patch is one auditable record, and a rejected one leaves a trace rather than
 * vanishing. `ops_json` and `base_hashes_json` are opaque validated JSON — the
 * shape lives in shared-contracts (`codePatchSchema`); the code never queries
 * "all patches touching src/x.ts", so a normalised op table would buy nothing.
 *
 * `status` moves proposed → applied | rejected | conflicted and never back to
 * proposed: history is append-only (RULE C). Sessions are NOT a foreign key —
 * a patch can be authored with no chat session — so a null session id is
 * allowed and orphaning is impossible.
 */
const addCodePatches: Migration = {
  version: 13,
  name: 'add_code_patches',
  up(database) {
    database.exec(`
      CREATE TABLE code_patches (
        id TEXT PRIMARY KEY,
        turn_id TEXT,
        session_id TEXT,
        ops_json TEXT NOT NULL,
        base_hashes_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'proposed'
          CHECK (status IN ('proposed', 'applied', 'rejected', 'conflicted')),
        created_at INTEGER NOT NULL,
        applied_at INTEGER
      );
    `)
    database.exec(`
      CREATE INDEX IF NOT EXISTS code_patches_status_created_idx
        ON code_patches(status, created_at DESC);
    `)
    database.exec(`
      CREATE INDEX IF NOT EXISTS code_patches_turn_idx
        ON code_patches(turn_id, created_at);
    `)
  }
}

/**
 * Coding-agent audit trail (PRDIDE §7.10, PHASE 13).
 *
 * Every significant action the coding agent takes in a session — a proposed
 * patch, a task run, a verify verdict, a browser check, an approval decision,
 * the turn's start and end — is appended here as one link in a SHA-256 hash
 * chain (see @openassist/computer-use AuditChain). Persisting it turns the live,
 * ephemeral activity stream into a durable, tamper-evident timeline the user can
 * review after the fact.
 *
 * `payload_json` is the REDACTED payload the chain hashed (secrets are stripped
 * by SecretRedactor before it ever reaches this layer — RULE: no credential is
 * written to SQLite). `prev_hash`/`hash` are the chain links; `seq` is the
 * per-session ordinal. `UNIQUE(session_id, seq)` makes the ordering a hard
 * invariant rather than a convention. Rows are append-only — history is never
 * rewritten — and cascade away with their session.
 */
const addCodeAgentAudit: Migration = {
  version: 14,
  name: 'add_code_agent_audit',
  up(database) {
    database.exec(`
      CREATE TABLE code_agent_audit (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES code_chat_sessions(id) ON DELETE CASCADE,
        turn_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        type TEXT NOT NULL,
        summary TEXT NOT NULL DEFAULT '',
        payload_json TEXT NOT NULL DEFAULT '{}',
        prev_hash TEXT NOT NULL,
        hash TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE (session_id, seq)
      );
    `)
    database.exec(`
      CREATE INDEX IF NOT EXISTS code_agent_audit_session_seq_idx
        ON code_agent_audit(session_id, seq);
    `)
  }
}

/**
 * Persisted per-turn usage on code-chat assistant messages (PRDIDE §11.5,
 * FR-CODE-071 — sessions store token/cost "where provider reports it, else
 * unavailable").
 *
 * FR-CODE-074 already measures a turn's real usage and streams it live, but it
 * was discarded once the turn ended, so reopening a session showed no totals.
 * These nullable columns make that usage DURABLE against the assistant message
 * that produced it: `latency_ms` is set for every turn that actually ran (so a
 * silent-provider turn is still distinguishable from a user row, which keeps
 * all five NULL), while the token columns and `cost_usd` stay NULL when the
 * provider reported nothing — the session detail then reads "unavailable"
 * rather than a fabricated 0 (RULE A). No credential or content is stored here,
 * only counts (RULE: nothing sensitive in SQLite).
 */
const addCodeChatUsage: Migration = {
  version: 15,
  name: 'add_code_chat_usage',
  up(database) {
    database.exec(`ALTER TABLE code_chat_messages ADD COLUMN input_tokens INTEGER;`)
    database.exec(`ALTER TABLE code_chat_messages ADD COLUMN output_tokens INTEGER;`)
    database.exec(`ALTER TABLE code_chat_messages ADD COLUMN total_tokens INTEGER;`)
    database.exec(`ALTER TABLE code_chat_messages ADD COLUMN cost_usd REAL;`)
    database.exec(`ALTER TABLE code_chat_messages ADD COLUMN latency_ms INTEGER;`)
  }
}

const addProviderVerification: Migration = {
  version: 16,
  name: 'add_provider_verification',
  up(database) {
    database.exec('ALTER TABLE providers ADD COLUMN verification_json TEXT;')
  }
}

/**
 * Durable task/run/ledger foundation (arreui §§26, 34–36). Tasks and runs are
 * first-class records; events are append-only and sequence constrained. Payloads
 * are bounded and redacted by RunLedgerRepository before insertion. Checkpoints
 * store file metadata and content hashes only; the blob store/restore operation
 * remains a separate capability and is never implied by this table.
 */
const addRunLedger: Migration = {
  version: 17,
  name: 'add_run_ledger',
  up(database) {
    database.exec(`
      CREATE TABLE tasks (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 240),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1))
      );

      CREATE INDEX tasks_workspace_updated_idx ON tasks(workspace_id, updated_at DESC, id DESC);

      CREATE TABLE runs (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        workspace_id TEXT NOT NULL,
        mode TEXT NOT NULL CHECK (mode IN ('ask', 'plan', 'act', 'autopilot')),
        model_id TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        origin TEXT NOT NULL CHECK (origin IN ('composer', 'automation', 'palette')),
        status TEXT NOT NULL DEFAULT 'starting'
          CHECK (status IN ('starting', 'planning', 'running', 'paused', 'waiting', 'completed', 'failed', 'stopped', 'interrupted')),
        started_at INTEGER NOT NULL,
        ended_at INTEGER,
        parent_run_id TEXT REFERENCES runs(id) ON DELETE SET NULL,
        kind TEXT NOT NULL DEFAULT 'initial'
          CHECK (kind IN ('initial', 'retry', 'continue', 'duplicate')),
        last_seq INTEGER NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
        last_event_at INTEGER
      );

      CREATE INDEX runs_workspace_started_idx ON runs(workspace_id, started_at DESC, id DESC);
      CREATE INDEX runs_task_started_idx ON runs(task_id, started_at DESC, id DESC);
      CREATE INDEX runs_status_started_idx ON runs(status, started_at DESC);

      CREATE TABLE events (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL CHECK (seq > 0),
        at INTEGER NOT NULL,
        type TEXT NOT NULL CHECK (length(type) BETWEEN 1 AND 96),
        payload_json TEXT NOT NULL DEFAULT '{}',
        checkpoint_id TEXT,
        permission_decision_id TEXT,
        UNIQUE (run_id, seq)
      );

      CREATE INDEX events_run_seq_idx ON events(run_id, seq);
      CREATE INDEX events_type_at_idx ON events(type, at DESC);

      CREATE TABLE checkpoints (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        files_json TEXT NOT NULL DEFAULT '[]'
      );

      CREATE INDEX checkpoints_run_created_idx ON checkpoints(run_id, created_at ASC, id ASC);
    `)
  }
}

/** Expand producer origins without rewriting or dropping any existing ledger rows. */
const addLedgerProducerOrigins: Migration = {
  version: 18,
  name: 'add_ledger_producer_origins',
  up(database) {
    database.exec(`
      ALTER TABLE runs RENAME TO runs_v17;
      CREATE TABLE runs (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        workspace_id TEXT NOT NULL,
        mode TEXT NOT NULL CHECK (mode IN ('ask', 'plan', 'act', 'autopilot')),
        model_id TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        origin TEXT NOT NULL CHECK (origin IN ('composer', 'automation', 'palette', 'code', 'computer-use')),
        status TEXT NOT NULL DEFAULT 'starting'
          CHECK (status IN ('starting', 'planning', 'running', 'paused', 'waiting', 'completed', 'failed', 'stopped', 'interrupted')),
        started_at INTEGER NOT NULL,
        ended_at INTEGER,
        parent_run_id TEXT REFERENCES runs(id) ON DELETE SET NULL,
        kind TEXT NOT NULL DEFAULT 'initial' CHECK (kind IN ('initial', 'retry', 'continue', 'duplicate')),
        last_seq INTEGER NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
        last_event_at INTEGER
      );
      INSERT INTO runs SELECT * FROM runs_v17;
      ALTER TABLE events RENAME TO events_v17;
      CREATE TABLE events (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL CHECK (seq > 0),
        at INTEGER NOT NULL,
        type TEXT NOT NULL CHECK (length(type) BETWEEN 1 AND 96),
        payload_json TEXT NOT NULL DEFAULT '{}',
        checkpoint_id TEXT,
        permission_decision_id TEXT,
        UNIQUE (run_id, seq)
      );
      INSERT INTO events SELECT * FROM events_v17;
      ALTER TABLE checkpoints RENAME TO checkpoints_v17;
      CREATE TABLE checkpoints (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        files_json TEXT NOT NULL DEFAULT '[]'
      );
      INSERT INTO checkpoints SELECT * FROM checkpoints_v17;
      DROP TABLE events_v17;
      DROP TABLE checkpoints_v17;
      DROP TABLE runs_v17;
      CREATE INDEX runs_workspace_started_idx ON runs(workspace_id, started_at DESC, id DESC);
      CREATE INDEX runs_task_started_idx ON runs(task_id, started_at DESC, id DESC);
      CREATE INDEX runs_status_started_idx ON runs(status, started_at DESC);
      CREATE INDEX events_run_seq_idx ON events(run_id, seq);
      CREATE INDEX events_type_at_idx ON events(type, at DESC);
      CREATE INDEX checkpoints_run_created_idx ON checkpoints(run_id, created_at ASC, id ASC);
    `)
  }
}

/** Link a scheduler occurrence and its transport execution to the generic ledger without
 * copying prompts, provider output, or credentials into either record. */
const addScheduleRunLedgerCorrelation: Migration = {
  version: 19,
  name: 'add_schedule_run_ledger_correlation',
  up(database) {
    database.exec(`
      ALTER TABLE schedule_runs ADD COLUMN gateway_execution_id TEXT;
      ALTER TABLE schedule_runs ADD COLUMN ledger_run_id TEXT;
      ALTER TABLE runs ADD COLUMN schedule_run_id TEXT;
      ALTER TABLE runs ADD COLUMN gateway_execution_id TEXT;
      CREATE INDEX schedule_runs_gateway_execution_idx
        ON schedule_runs(gateway_execution_id);
      CREATE INDEX schedule_runs_ledger_run_idx
        ON schedule_runs(ledger_run_id);
      CREATE INDEX runs_schedule_run_idx
        ON runs(schedule_run_id);
      CREATE INDEX runs_gateway_execution_idx
        ON runs(gateway_execution_id);
    `)
  }
}

/** Source pointers only: the ledger never becomes a second chat transcript. */
const addChatRunSources: Migration = {
  version: 20,
  name: 'add_chat_run_sources',
  up(database) {
    database.exec(`
      CREATE TABLE chat_turn_settings (
        assistant_message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
        verbosity TEXT NOT NULL CHECK (verbosity IN ('concise', 'standard', 'detailed')),
        clarify TEXT NOT NULL CHECK (clarify IN ('rarely', 'whenUnsure', 'often')),
        verification TEXT NOT NULL CHECK (verification IN ('basic', 'thorough'))
      );
      CREATE TABLE run_chat_sources (
        run_id TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        user_message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        assistant_message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE
      );
      CREATE INDEX run_chat_sources_session_idx ON run_chat_sources(session_id);
    `)
  }
}

const addExplicitMemoryItems: Migration = {
  version: 21,
  name: 'add_explicit_memory_items',
  up(database) {
    database.exec(`
      CREATE TABLE memory_items (
        id TEXT PRIMARY KEY,
        scope TEXT NOT NULL CHECK (scope IN ('global', 'workspace')),
        workspace_id TEXT,
        text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 10000),
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        source TEXT NOT NULL CHECK (source = 'manual'),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        CHECK ((scope = 'global' AND workspace_id IS NULL) OR (scope = 'workspace' AND workspace_id IS NOT NULL))
      );
      CREATE INDEX memory_items_workspace_idx ON memory_items(workspace_id, enabled);
    `)
  }
}

const addPermissionGrantsAndDecisions: Migration = {
  version: 22,
  name: 'add_permission_grants_and_decisions',
  up(database) {
    database.exec(`
      CREATE TABLE permission_grants (
        id TEXT PRIMARY KEY,
        scope TEXT NOT NULL CHECK (scope IN ('task', 'workspace', 'global')),
        category TEXT NOT NULL CHECK (category IN (
          'read', 'write', 'delete', 'external_send', 'payment', 'credential', 'system_change', 'computer_input'
        )),
        tool_key TEXT NOT NULL CHECK (length(tool_key) BETWEEN 1 AND 200),
        workspace_id TEXT,
        task_id TEXT,
        created_at INTEGER NOT NULL,
        expires_at INTEGER,
        revoked_at INTEGER,
        CHECK (
          (scope = 'global' AND workspace_id IS NULL AND task_id IS NULL) OR
          (scope = 'workspace' AND workspace_id IS NOT NULL AND task_id IS NULL) OR
          (scope = 'task' AND workspace_id IS NOT NULL AND task_id IS NOT NULL)
        ),
        CHECK (expires_at IS NULL OR expires_at > created_at)
      );
      CREATE INDEX permission_grants_lookup_idx
        ON permission_grants(category, tool_key, scope, revoked_at);

      CREATE TABLE permission_decisions (
        id TEXT PRIMARY KEY,
        run_id TEXT,
        category TEXT NOT NULL CHECK (category IN (
          'read', 'write', 'delete', 'external_send', 'payment', 'credential', 'system_change', 'computer_input'
        )),
        target TEXT NOT NULL CHECK (length(target) BETWEEN 1 AND 400),
        tier TEXT NOT NULL CHECK (tier IN ('low', 'medium', 'high', 'destructive')),
        rule_id TEXT,
        outcome TEXT NOT NULL CHECK (outcome IN (
          'allowed', 'granted', 'confirmed', 'denied', 'blocked', 'timeout'
        )),
        decided_by TEXT NOT NULL CHECK (decided_by IN ('policy', 'grant', 'user', 'system')),
        grant_scope TEXT CHECK (grant_scope IS NULL OR grant_scope IN ('task', 'workspace', 'global')),
        expires_at INTEGER,
        decided_at INTEGER NOT NULL
      );
      CREATE INDEX permission_decisions_run_idx ON permission_decisions(run_id, decided_at);
    `)
  }
}

/**
 * E25 install jobs in the Run Ledger (arreui E25 `install.job.*` events, E8.5 step 9):
 * provisioning runs are first-class Runs with their own origin, so an install is as
 * inspectable as any agent action. The `runs` table is rebuilt to widen the origin
 * CHECK — the documented recipe, preserving every column including the two added by
 * migrations 23/24 (`execution_mode`, `permission_mode`), whose values are copied
 * verbatim. No other table references `runs` by id (events does, by CASCADE, and is
 * rebuilt by name association), so the rebuild keeps the ledger intact.
 */
const addEnvironmentRunOrigin: Migration = {
  version: 27,
  name: 'add_environment_run_origin',
  disableForeignKeys: true,
  up(database) {
    // events / chat_run_sources / the schedule-correlation table all carry
    // `REFERENCES runs(id)`. With legacy_alter_table OFF (modern default), a RENAME
    // rewrites those clauses to the temporary name and the later DROP would strand
    // them. Turning it ON for exactly this rebuild makes RENAME a pure rename; the
    // new `runs` takes the name back and every reference resolves again.
    database.pragma('legacy_alter_table = ON')
    try {
      database.exec(`
      ALTER TABLE runs RENAME TO runs_v26;
      CREATE TABLE runs (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        workspace_id TEXT NOT NULL,
        mode TEXT NOT NULL CHECK (mode IN ('ask', 'plan', 'act', 'autopilot')),
        execution_mode TEXT
          CHECK (execution_mode IS NULL OR execution_mode IN ('ask', 'plan', 'agent', 'code', 'debug', 'review', 'automate')),
        permission_mode TEXT
          CHECK (permission_mode IS NULL OR permission_mode IN ('read-only', 'ask', 'trust-task', 'trust-workspace', 'full')),
        model_id TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        origin TEXT NOT NULL CHECK (origin IN ('composer', 'automation', 'palette', 'code', 'computer-use', 'environment')),
        status TEXT NOT NULL DEFAULT 'starting'
          CHECK (status IN ('starting', 'planning', 'running', 'paused', 'waiting', 'completed', 'failed', 'stopped', 'interrupted')),
        started_at INTEGER NOT NULL,
        ended_at INTEGER,
        parent_run_id TEXT REFERENCES runs(id) ON DELETE SET NULL,
        kind TEXT NOT NULL DEFAULT 'initial' CHECK (kind IN ('initial', 'retry', 'continue', 'duplicate')),
        schedule_run_id TEXT,
        gateway_execution_id TEXT,
        last_seq INTEGER NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
        last_event_at INTEGER
      );
      INSERT INTO runs (id, task_id, workspace_id, mode, execution_mode, permission_mode, model_id, profile_id, origin, status, started_at, ended_at, parent_run_id, kind, schedule_run_id, gateway_execution_id, last_seq, last_event_at)
        SELECT id, task_id, workspace_id, mode, execution_mode, permission_mode, model_id, profile_id, origin, status, started_at, ended_at, parent_run_id, kind, schedule_run_id, gateway_execution_id, last_seq, last_event_at FROM runs_v26;
      DROP TABLE runs_v26;
    `)
    } finally {
      database.pragma('legacy_alter_table = OFF')
    }
  }
}

/**
 * Record the real §17.1 seven-mode execution mode a run selected. This is additive: the
 * legacy `runs.mode` CHECK enum (ask/plan/act/autopilot) is left untouched, so no table
 * rewrite or value migration is needed. Existing rows are NULL and the Ledger header
 * falls back to `resolveExecutionMode(mode)`. Only new runs that carry an explicit mode
 * set this column; a NULL value means "no explicit mode recorded".
 */
const addRunExecutionMode: Migration = {
  version: 23,
  name: 'add_run_execution_mode',
  up(database) {
    database.exec(`
      ALTER TABLE runs ADD COLUMN execution_mode TEXT
        CHECK (execution_mode IS NULL OR execution_mode IN (
          'ask', 'plan', 'agent', 'code', 'debug', 'review', 'automate'
        ));
    `)
  }
}

/**
 * Record the real §30.1 permission mode a run selected. Additive like migration 23: the
 * column is nullable and only new runs that carry an explicit mode set it; a NULL value
 * means "behaved as Ask", which is the historical default. No table rewrite.
 */
const addRunPermissionMode: Migration = {
  version: 24,
  name: 'add_run_permission_mode',
  up(database) {
    database.exec(`
      ALTER TABLE runs ADD COLUMN permission_mode TEXT
        CHECK (permission_mode IS NULL OR permission_mode IN (
          'read-only', 'ask', 'trust-task', 'trust-workspace', 'full'
        ));
    `)
  }
}

/**
 * E25 environment permission categories (arreui E25): `runtime.install`,
 * `package.install`, `env.system_change`, `script.approve`.
 *
 * The contracts (shared-contracts sentinel/policy.ts) and the tool descriptors already
 * carry these categories, but the two durable permission tables still CHECK against the
 * legacy eight-category enum, so a package-install consent or an exposure change could
 * not be persisted under its real category — install consent was being recorded as
 * `system_change`, which says nothing about third-party code running on the machine.
 *
 * SQLite cannot alter a CHECK constraint, so both tables are rebuilt in place with the
 * widened enum (the documented recipe): create `*_new`, copy every row verbatim, drop
 * the old table, rename, recreate the indexes. `install_jobs.consent_decision_id`
 * references `permission_decisions(id)`, so this migration sets
 * `disableForeignKeys: true` and the runner re-validates every reference before
 * committing — ids are preserved byte-for-byte, so the FK chain survives.
 */
const addEnvironmentPermissionCategories: Migration = {
  version: 26,
  name: 'add_environment_permission_categories',
  disableForeignKeys: true,
  up(database) {
    // The category list must stay in lockstep with actionCategorySchema in
    // packages/shared-contracts/src/sentinel/policy.ts.
    database.exec(`
      CREATE TABLE permission_grants_new (
        id TEXT PRIMARY KEY,
        scope TEXT NOT NULL CHECK (scope IN ('task', 'workspace', 'global')),
        category TEXT NOT NULL CHECK (category IN (
          'read', 'write', 'delete', 'external_send', 'payment', 'credential', 'system_change', 'computer_input',
          'runtime.install', 'package.install', 'env.system_change', 'script.approve'
        )),
        tool_key TEXT NOT NULL CHECK (length(tool_key) BETWEEN 1 AND 200),
        workspace_id TEXT,
        task_id TEXT,
        created_at INTEGER NOT NULL,
        expires_at INTEGER,
        revoked_at INTEGER,
        CHECK (
          (scope = 'global' AND workspace_id IS NULL AND task_id IS NULL) OR
          (scope = 'workspace' AND workspace_id IS NOT NULL AND task_id IS NULL) OR
          (scope = 'task' AND workspace_id IS NOT NULL AND task_id IS NOT NULL)
        ),
        CHECK (expires_at IS NULL OR expires_at > created_at)
      );
      INSERT INTO permission_grants_new
        (id, scope, category, tool_key, workspace_id, task_id, created_at, expires_at, revoked_at)
      SELECT id, scope, category, tool_key, workspace_id, task_id, created_at, expires_at, revoked_at
        FROM permission_grants;
      DROP TABLE permission_grants;
      ALTER TABLE permission_grants_new RENAME TO permission_grants;
      CREATE INDEX permission_grants_lookup_idx
        ON permission_grants(category, tool_key, scope, revoked_at);

      CREATE TABLE permission_decisions_new (
        id TEXT PRIMARY KEY,
        run_id TEXT,
        category TEXT NOT NULL CHECK (category IN (
          'read', 'write', 'delete', 'external_send', 'payment', 'credential', 'system_change', 'computer_input',
          'runtime.install', 'package.install', 'env.system_change', 'script.approve'
        )),
        target TEXT NOT NULL CHECK (length(target) BETWEEN 1 AND 400),
        tier TEXT NOT NULL CHECK (tier IN ('low', 'medium', 'high', 'destructive')),
        rule_id TEXT,
        outcome TEXT NOT NULL CHECK (outcome IN (
          'allowed', 'granted', 'confirmed', 'denied', 'blocked', 'timeout'
        )),
        decided_by TEXT NOT NULL CHECK (decided_by IN ('policy', 'grant', 'user', 'system')),
        grant_scope TEXT CHECK (grant_scope IS NULL OR grant_scope IN ('task', 'workspace', 'global')),
        expires_at INTEGER,
        decided_at INTEGER NOT NULL
      );
      INSERT INTO permission_decisions_new
        (id, run_id, category, target, tier, rule_id, outcome, decided_by, grant_scope, expires_at, decided_at)
      SELECT id, run_id, category, target, tier, rule_id, outcome, decided_by, grant_scope, expires_at, decided_at
        FROM permission_decisions;
      DROP TABLE permission_decisions;
      ALTER TABLE permission_decisions_new RENAME TO permission_decisions;
      CREATE INDEX permission_decisions_run_idx ON permission_decisions(run_id, decided_at);
    `)
  }
}

/**
 * Environment persistence (arreui E23).
 *
 * The tables the environment layer needs so a restart reconstructs a truthful
 * picture instead of a blank one:
 *
 *   platform_profile     the last platform fingerprint (E5.1)
 *   toolchains           one row per discovered candidate (E5.2)
 *   toolchain_probes     one row per probe run, with its evidence (E5.3)
 *   catalog_versions     which catalog versions were fetched and trusted (E4)
 *   artifacts            what was downloaded and what was proved about it (E8.3)
 *   install_jobs         the install state machine, resumable after a restart (E8.1)
 *   project_requirements what a project's manifests declare (E7)
 *   env_plans            what the composer resolved for a workspace (E11)
 *   run_configs          saved run configurations (E14.1)
 *   lsp_instances        language servers and their advertised capabilities (E13)
 *   dap_adapters         debug adapters and their advertised capabilities (E13)
 *   script_approvals     install-script decisions (E10)
 *   repairs              repair plans and outcomes (E18)
 *   toolchain_manifests  file-hash manifests for store installs (E23)
 *
 * Design rules encoded in the schema itself:
 *
 *  - **Foreign keys carry the evidence chain.** `install_jobs.consent_decision_id`
 *    points at the permission decision that allowed the install, and the job
 *    points at the artifact it downloaded; probes belong to a toolchain and
 *    disappear with it. A "Ready" claim therefore cannot exist without a probe
 *    row and a consent row behind it.
 *  - **Two links are plain columns, not foreign keys, on purpose.**
 *    `toolchains.last_probe_id` and `toolchains.installed_by_job_id` point at
 *    rows in tables that themselves point back at `toolchains`; SQLite cannot
 *    close that cycle with a foreign key. `EnvironmentRepository` checks both
 *    references on write and refuses to record a probe id that does not exist.
 *  - **A `healthy` toolchain needs a passing probe.** SQL cannot express
 *    "this row's health is healthy only if the probe it names passed", so that
 *    rule is enforced where the truth is written — see
 *    `EnvironmentRepository.recordProbe`, which is the only path that can set
 *    `healthy`.
 *  - **Nulls are honest.** `version`, `fingerprint`, `total_bytes`,
 *    `stored_path` and the signature results are nullable because they are
 *    genuinely unknown until the thing that fills them runs. A NOT NULL 0
 *    would read as "measured, and it was zero".
 *  - **Sizes are integers, never percentages.** `install_jobs` carries `bytes`
 *    and `total_bytes` (ER6). There is no percent column, because a percentage
 *    can only be invented when the total is unknown.
 */
const addEnvironmentTables: Migration = {
  version: 25,
  name: 'add_environment_tables',
  up(database) {
    database.exec(`
      CREATE TABLE platform_profile (
        id TEXT PRIMARY KEY,
        os TEXT NOT NULL CHECK (os IN ('win32', 'darwin', 'linux')),
        os_version TEXT NOT NULL,
        arch TEXT NOT NULL CHECK (arch IN ('x64', 'arm64')),
        emulated INTEGER NOT NULL DEFAULT 0 CHECK (emulated IN (0, 1)),
        libc TEXT,
        store_free_bytes INTEGER,
        workspace_free_bytes INTEGER,
        total_memory_bytes INTEGER NOT NULL,
        available_memory_bytes INTEGER NOT NULL,
        shells_json TEXT NOT NULL DEFAULT '[]',
        proxy_json TEXT NOT NULL DEFAULT '{}',
        ca_source TEXT CHECK (ca_source IS NULL OR ca_source IN ('os-store', 'env')),
        admin_capable INTEGER NOT NULL DEFAULT 0 CHECK (admin_capable IN (0, 1)),
        fingerprint TEXT NOT NULL,
        probed_at INTEGER NOT NULL,
        notes_json TEXT NOT NULL DEFAULT '[]'
      );

      CREATE TABLE toolchains (
        id TEXT PRIMARY KEY,
        tool TEXT NOT NULL CHECK (tool IN (
          'git', 'node', 'python', 'jdk', 'go', 'rust', 'dotnet', 'c-compiler', 'php', 'ruby'
        )),
        version TEXT,
        source TEXT NOT NULL CHECK (source IN (
          'store', 'version-manager', 'path', 'standard', 'registry', 'venv'
        )),
        path TEXT NOT NULL,
        arch TEXT CHECK (arch IS NULL OR arch IN ('x64', 'arm64')),
        fingerprint TEXT,
        health TEXT NOT NULL DEFAULT 'unverified' CHECK (health IN (
          'healthy', 'missing', 'outdated', 'broken', 'incompatible',
          'misconfigured', 'permission-denied', 'unverified'
        )),
        last_probe_id TEXT,
        installed_by_job_id TEXT,
        note TEXT,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX toolchains_tool_idx ON toolchains(tool, health);
      CREATE UNIQUE INDEX toolchains_path_idx ON toolchains(tool, path);

      CREATE TABLE toolchain_probes (
        id TEXT PRIMARY KEY,
        toolchain_id TEXT NOT NULL REFERENCES toolchains(id) ON DELETE CASCADE,
        commands_json TEXT NOT NULL DEFAULT '[]',
        stdout_hash TEXT NOT NULL DEFAULT '',
        exit_codes_json TEXT NOT NULL DEFAULT '[]',
        passed INTEGER NOT NULL CHECK (passed IN (0, 1)),
        duration_ms INTEGER NOT NULL,
        ts INTEGER NOT NULL,
        version TEXT,
        notes_json TEXT NOT NULL DEFAULT '[]',
        failure_code TEXT
      );

      CREATE INDEX toolchain_probes_toolchain_idx ON toolchain_probes(toolchain_id, ts DESC);

      CREATE TABLE catalog_versions (
        version INTEGER PRIMARY KEY,
        signature_ok INTEGER NOT NULL DEFAULT 0 CHECK (signature_ok IN (0, 1)),
        fetched_at INTEGER NOT NULL,
        active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1)),
        catalog_json TEXT
      );

      CREATE UNIQUE INDEX catalog_versions_active_idx ON catalog_versions(active) WHERE active = 1;

      CREATE TABLE artifacts (
        id TEXT PRIMARY KEY,
        url TEXT NOT NULL,
        size INTEGER,
        sha256 TEXT,
        verify_method TEXT CHECK (verify_method IS NULL OR verify_method IN (
          'shasums+gpg', 'sha256-sidecar', 'sha256-index', 'sha256-pinned'
        )),
        verify_result TEXT NOT NULL DEFAULT 'pending' CHECK (verify_result IN (
          'pending', 'verified', 'failed', 'manual-only'
        )),
        publisher_sig_result TEXT,
        os_sig_result TEXT,
        stored_path TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE install_jobs (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('runtime', 'pkgmgr', 'lsp', 'dap', 'deps')),
        target TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN (
          'planned', 'awaitingConsent', 'downloading', 'verifying', 'extracting',
          'registering', 'probing', 'ready', 'cancelled', 'denied', 'failed'
        )),
        consent_decision_id TEXT REFERENCES permission_decisions(id) ON DELETE SET NULL,
        artifact_id TEXT REFERENCES artifacts(id) ON DELETE SET NULL,
        toolchain_id TEXT REFERENCES toolchains(id) ON DELETE SET NULL,
        trigger TEXT NOT NULL CHECK (trigger IN ('user', 'run', 'agent', 'extension', 'setup')),
        started_at INTEGER NOT NULL,
        ended_at INTEGER,
        bytes INTEGER NOT NULL DEFAULT 0 CHECK (bytes >= 0),
        total_bytes INTEGER,
        log_ref TEXT,
        error_json TEXT,
        failure_class TEXT CHECK (failure_class IS NULL OR failure_class IN (
          'network', 'space', 'integrity', 'installer', 'probe', 'interrupted'
        )),
        error_code TEXT,
        retry_of_job_id TEXT REFERENCES install_jobs(id) ON DELETE SET NULL
      );

      CREATE INDEX install_jobs_state_idx ON install_jobs(state, started_at DESC);
      CREATE INDEX install_jobs_target_idx ON install_jobs(target, started_at DESC);

      CREATE TABLE project_requirements (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        root TEXT NOT NULL,
        ecosystem TEXT NOT NULL,
        runtime_constraint TEXT,
        constraint_source TEXT,
        pkg_manager TEXT,
        deps_state_json TEXT,
        analyzed_at INTEGER NOT NULL
      );

      CREATE UNIQUE INDEX project_requirements_scope_idx
        ON project_requirements(workspace_id, root, ecosystem);
      CREATE INDEX project_requirements_workspace_idx ON project_requirements(workspace_id);

      CREATE TABLE env_plans (
        workspace_id TEXT NOT NULL,
        root TEXT NOT NULL,
        resolved_json TEXT NOT NULL DEFAULT '{}',
        env_diff_json TEXT NOT NULL DEFAULT '{}',
        computed_at INTEGER NOT NULL,
        PRIMARY KEY (workspace_id, root)
      );

      CREATE TABLE run_configs (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        name TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('run', 'build', 'test', 'debug')),
        command TEXT NOT NULL,
        args_json TEXT NOT NULL DEFAULT '[]',
        cwd TEXT,
        env_json TEXT NOT NULL DEFAULT '{}',
        env_file TEXT,
        runtime_json TEXT NOT NULL DEFAULT '{}',
        pre_launch TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX run_configs_workspace_idx ON run_configs(workspace_id, name);

      CREATE TABLE lsp_instances (
        id TEXT PRIMARY KEY,
        language TEXT NOT NULL,
        toolchain_id TEXT REFERENCES toolchains(id) ON DELETE SET NULL,
        capabilities_json TEXT NOT NULL DEFAULT '{}',
        state TEXT NOT NULL CHECK (state IN (
          'stopped', 'starting', 'indexing', 'ready', 'error', 'disabled'
        )),
        crash_count INTEGER NOT NULL DEFAULT 0 CHECK (crash_count >= 0),
        log_ref TEXT,
        updated_at INTEGER NOT NULL
      );

      CREATE UNIQUE INDEX lsp_instances_language_idx ON lsp_instances(language);

      CREATE TABLE dap_adapters (
        id TEXT PRIMARY KEY,
        language TEXT NOT NULL,
        toolchain_id TEXT REFERENCES toolchains(id) ON DELETE SET NULL,
        capabilities_json TEXT NOT NULL DEFAULT '{}',
        state TEXT NOT NULL CHECK (state IN (
          'stopped', 'starting', 'indexing', 'ready', 'error', 'disabled'
        )),
        crash_count INTEGER NOT NULL DEFAULT 0 CHECK (crash_count >= 0),
        log_ref TEXT,
        updated_at INTEGER NOT NULL
      );

      CREATE UNIQUE INDEX dap_adapters_language_idx ON dap_adapters(language);

      CREATE TABLE script_approvals (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        ecosystem TEXT NOT NULL,
        package TEXT NOT NULL,
        version TEXT NOT NULL,
        decision TEXT NOT NULL CHECK (decision IN ('approved', 'denied', 'blocked')),
        decided_at INTEGER NOT NULL
      );

      CREATE UNIQUE INDEX script_approvals_scope_idx
        ON script_approvals(workspace_id, ecosystem, package, version);

      CREATE TABLE repairs (
        id TEXT PRIMARY KEY,
        problem_code TEXT NOT NULL,
        plan_json TEXT NOT NULL DEFAULT '{}',
        consent TEXT CHECK (consent IS NULL OR consent IN ('auto', 'granted', 'denied', 'not-required')),
        result TEXT CHECK (result IS NULL OR result IN ('planned', 'applied', 'failed', 'skipped')),
        ts INTEGER NOT NULL
      );

      CREATE INDEX repairs_ts_idx ON repairs(ts DESC);

      CREATE TABLE toolchain_manifests (
        id TEXT PRIMARY KEY,
        toolchain_id TEXT REFERENCES toolchains(id) ON DELETE CASCADE,
        tool TEXT NOT NULL,
        version TEXT NOT NULL,
        os TEXT NOT NULL,
        arch TEXT NOT NULL,
        files_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL
      );

      CREATE INDEX toolchain_manifests_toolchain_idx ON toolchain_manifests(toolchain_id);
    `)
  }
}

const addExtensions: Migration = {
  version: 28,
  name: 'add_extensions',
  up(database) {
    // A25 §25 — the installed-extension registry (PRD E23's `extensions` row).
    // `manifest_json` is the validated package.json; `contributions_json` is the
    // activation payload THIS build actually supports (declarative snippets and
    // language configurations). Enable/disable/uninstall therefore survive restart,
    // and unsupported contributions stay visible instead of silently vanishing.
    database.exec(`
      CREATE TABLE extensions (
        id TEXT PRIMARY KEY,
        version TEXT NOT NULL,
        source TEXT NOT NULL CHECK (source IN ('vsix', 'open-vsx')),
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        approved_permissions_json TEXT NOT NULL DEFAULT '[]',
        installed_at INTEGER NOT NULL,
        display_name TEXT,
        description TEXT,
        path TEXT NOT NULL,
        manifest_json TEXT NOT NULL,
        compatibility TEXT NOT NULL CHECK (compatibility IN ('compatible', 'partial')),
        contributions_json TEXT NOT NULL DEFAULT '{}'
      );

      CREATE INDEX extensions_installed_idx ON extensions(installed_at DESC);
    `)
  }
}

const addProjectCreations: Migration = {
  version: 29,
  name: 'add_project_creations',
  up(database) {
    // Master PRD PRJ-006. Stage rows make an interrupted project creation resumable;
    // the files on disk remain ordinary project files, never a proprietary container.
    database.exec(`
      CREATE TABLE project_creations (
        id TEXT PRIMARY KEY,
        parent_dir TEXT NOT NULL,
        project_name TEXT NOT NULL,
        template TEXT NOT NULL,
        stage TEXT NOT NULL CHECK (stage IN ('planned', 'generating', 'written', 'verified', 'ready', 'failed')),
        error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX project_creations_updated_idx ON project_creations(updated_at DESC);
    `)
  }
}

const addCodePatchFileState: Migration = {
  version: 31,
  name: 'add_code_patch_file_state',
  up(database) {
    // Session G — per-file proposal state, workspace scoping and undo backups.
    // Existing rows were not scoped to a workspace, so they get '' and are not
    // shown in any current folder; they remain auditable in the database.
    database.exec(`
      ALTER TABLE code_patches RENAME TO code_patches_v30;
      CREATE TABLE code_patches (
        id TEXT PRIMARY KEY,
        turn_id TEXT,
        session_id TEXT,
        ops_json TEXT NOT NULL,
        base_hashes_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'proposed'
          CHECK (status IN ('proposed', 'partially-applied', 'applied', 'rejected', 'conflicted')),
        workspace_path TEXT NOT NULL DEFAULT '',
        file_statuses_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        applied_at INTEGER
      );
      INSERT INTO code_patches (
        id, turn_id, session_id, ops_json, base_hashes_json, status,
        workspace_path, file_statuses_json, created_at, applied_at
      )
      SELECT id, turn_id, session_id, ops_json, base_hashes_json, status,
             '', '{}', created_at, applied_at
      FROM code_patches_v30;
      DROP TABLE code_patches_v30;
      CREATE INDEX code_patches_status_created_idx ON code_patches(status, created_at DESC);
      CREATE INDEX code_patches_turn_idx ON code_patches(turn_id, created_at);
      CREATE INDEX code_patches_workspace_idx ON code_patches(workspace_path, created_at DESC);

      CREATE TABLE code_patch_backups (
        patch_id TEXT NOT NULL,
        path TEXT NOT NULL,
        before_exists INTEGER NOT NULL CHECK (before_exists IN (0, 1)),
        before_content TEXT NOT NULL DEFAULT '',
        after_hash TEXT NOT NULL,
        after_content TEXT NOT NULL DEFAULT '',
        after_exists INTEGER NOT NULL DEFAULT 0 CHECK (after_exists IN (0, 1)),
        applied_at INTEGER NOT NULL,
        PRIMARY KEY (patch_id, path)
      );
      CREATE INDEX code_patch_backups_patch_idx ON code_patch_backups(patch_id);

      ALTER TABLE code_chat_sessions ADD COLUMN workspace_path TEXT NOT NULL DEFAULT '';
      CREATE INDEX code_chat_sessions_workspace_idx ON code_chat_sessions(workspace_path, updated_at DESC);
    `)
  }
}

const addExtensionConfiguration: Migration = {
  version: 30,
  name: 'add_extension_configuration',
  up(database) {
    // Session F — package-declared settings, overridden at user level (`workspace_id = ''`)
    // or per CODE workspace. The service validates every key/type/range before writing,
    // so this table never holds arbitrary extension-chosen data.
    database.exec(`
      CREATE TABLE extension_configuration (
        extension_id TEXT NOT NULL,
        key TEXT NOT NULL,
        workspace_id TEXT NOT NULL DEFAULT '',
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (extension_id, key, workspace_id)
      );

      CREATE INDEX extension_configuration_extension_idx ON extension_configuration(extension_id);
    `)
  }
}

const addMultiWindowState: Migration = {
  version: 32,
  name: 'add_multi_window_state',
  up(database) {
    // Session H — recoverable native windows. `open` rows are restored at the next
    // launch; a window the user explicitly closes is marked `closed` and is not
    // resurrected. Workspace paths are absolute because this table is main-process
    // state, never renderer input.
    database.exec(`
      CREATE TABLE code_windows (
        id TEXT PRIMARY KEY,
        workspace_path TEXT,
        state TEXT NOT NULL CHECK (state IN ('open', 'closed')),
        bounds_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE UNIQUE INDEX code_windows_open_workspace
        ON code_windows(workspace_path)
        WHERE state = 'open' AND workspace_path IS NOT NULL;
      CREATE INDEX code_windows_state_created_idx ON code_windows(state, created_at);
    `)
  }
}

const addExtensionRuntimeState: Migration = {
  version: 33,
  name: 'add_extension_runtime_state',
  up(database) {
    // Session M — extension `globalState` / `workspaceState` plus the secret-reference
    // index. Scope is part of the key, so a workspace row can never be read as global.
    // Secret VALUES are not stored here; they remain in the encrypted secret store.
    database.exec(`
      CREATE TABLE extension_state (
        extension_id TEXT NOT NULL,
        scope TEXT NOT NULL CHECK (scope IN ('global', 'workspace')),
        workspace_id TEXT NOT NULL DEFAULT '',
        key TEXT NOT NULL,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (extension_id, scope, workspace_id, key)
      );

      CREATE INDEX extension_state_extension_idx ON extension_state(extension_id);

      CREATE TABLE extension_secret_index (
        extension_id TEXT NOT NULL,
        secret_key TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (extension_id, secret_key)
      );

      CREATE INDEX extension_secret_index_extension_idx ON extension_secret_index(extension_id);
    `)
  }
}

const addCodePatchHunks: Migration = {
  version: 34,
  name: 'add_code_patch_hunks',
  up(database) {
    // Session M — hunk-level AI decisions are persisted in MAIN. The file row keeps
    // the captured original source/hash so a later decision set can be applied to
    // the same base without trusting renderer offsets.
    database.exec(`
      CREATE TABLE code_patch_hunk_files (
        patch_id TEXT NOT NULL,
        path TEXT NOT NULL,
        before_hash TEXT NOT NULL,
        before_content TEXT NOT NULL,
        current_hash TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (patch_id, path),
        FOREIGN KEY (patch_id) REFERENCES code_patches(id) ON DELETE CASCADE
      );

      CREATE TABLE code_patch_hunks (
        patch_id TEXT NOT NULL,
        path TEXT NOT NULL,
        hunk_id TEXT NOT NULL,
        old_start INTEGER NOT NULL,
        old_lines INTEGER NOT NULL,
        new_start INTEGER NOT NULL,
        new_lines INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'rejected')),
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (patch_id, path, hunk_id),
        FOREIGN KEY (patch_id) REFERENCES code_patches(id) ON DELETE CASCADE
      );

      CREATE INDEX code_patch_hunks_patch_idx ON code_patch_hunks(patch_id, path);
    `)
  }
}

const addExtensionAuthSessions: Migration = {
  version: 35,
  name: 'add_extension_auth_sessions',
  up(database) {
    // Session M — metadata only. The access token lives in the encrypted secret
    // store; `token_ref` is a deterministic reference, never the token itself.
    database.exec(`
      CREATE TABLE extension_auth_sessions (
        session_id TEXT PRIMARY KEY,
        extension_id TEXT NOT NULL,
        provider_id TEXT NOT NULL,
        account_id TEXT NOT NULL,
        account_label TEXT NOT NULL,
        scopes_json TEXT NOT NULL,
        token_ref TEXT NOT NULL,
        expires_at INTEGER,
        created_at INTEGER NOT NULL,
        UNIQUE (extension_id, provider_id, account_id)
      );

      CREATE INDEX extension_auth_sessions_extension_idx ON extension_auth_sessions(extension_id, provider_id);
    `)
  }
}

const addHistoryPagingIndexes: Migration = {
  version: 36,
  name: 'add_history_paging_indexes',
  up(database) {
    database.exec(`
      CREATE INDEX IF NOT EXISTS sessions_updated_id_idx ON sessions(updated_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS sessions_archived_updated_id_idx ON sessions(archived, updated_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS code_chat_sessions_workspace_updated_id_idx ON code_chat_sessions(workspace_path, updated_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS messages_session_parent_order_idx ON messages(session_id, parent_id, created_at, seq, id);
    `)
  }
}

const addCodeConversationKinds: Migration = {
  version: 37,
  name: 'add_code_conversation_kinds',
  up(database) {
    database.exec(`
      ALTER TABLE code_chat_sessions ADD COLUMN kind TEXT NOT NULL DEFAULT 'chat' CHECK (kind IN ('chat', 'agent'));
      UPDATE code_chat_sessions SET kind = 'agent' WHERE id IN (SELECT DISTINCT session_id FROM code_agent_audit);
      CREATE INDEX code_chat_sessions_kind_workspace_idx ON code_chat_sessions(workspace_path, kind, updated_at DESC, id DESC);
    `)
  }
}

// Old rows have no reliable attribution. They stay in the offline profile.
const addHistoryOwner: Migration = {
  version: 38,
  name: 'add_history_owner',
  up(database) {
    database.exec(`
      ALTER TABLE sessions ADD COLUMN history_owner TEXT NOT NULL DEFAULT 'local';
      ALTER TABLE code_chat_sessions ADD COLUMN history_owner TEXT NOT NULL DEFAULT 'local';
      CREATE INDEX sessions_history_idx ON sessions(history_owner, archived, updated_at DESC, id DESC);
      CREATE INDEX code_history_idx ON code_chat_sessions(history_owner, workspace_path, kind, updated_at DESC, id DESC);
    `)
  }
}

export const getMigrations = (fts5Available: boolean): readonly Migration[] => [
  createInitialSchema(fts5Available),
  addMessageStatus,
  addPromptAttribution,
  addGatewaySchedules,
  addChannelSecurityState,
  addMeetingsAndAttachments,
  addMessageSequence,
  addSkills,
  addMessageBranching,
  addCodeIdeWorkspaces,
  addCodeChat,
  addCodeContextMap,
  addCodePatches,
  addCodeAgentAudit,
  addCodeChatUsage,
  addProviderVerification,
  addRunLedger,
  addLedgerProducerOrigins,
  addScheduleRunLedgerCorrelation,
  addChatRunSources,
  addExplicitMemoryItems,
  addPermissionGrantsAndDecisions,
  addRunExecutionMode,
  addRunPermissionMode,
  addEnvironmentTables,
  addEnvironmentPermissionCategories,
  addEnvironmentRunOrigin,
  addExtensions,
  addProjectCreations,
  addExtensionConfiguration,
  addCodePatchFileState,
  addMultiWindowState,
  addExtensionRuntimeState,
  addCodePatchHunks,
  addExtensionAuthSessions,
  addHistoryPagingIndexes,
  addCodeConversationKinds,
  addHistoryOwner
]
