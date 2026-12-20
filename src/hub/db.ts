// Hub SQLite 持久化层：管理 Pinned 与 Recent 工作区（~/.paimon/hub.db）

import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DEFAULTS, type WorkspaceRecord } from "../protocol/types";
import { STATE_DIR } from "../utils/env";
import { normalizeCwd } from "../protocol/workspace";

type GitWorkspaceMeta = Pick<WorkspaceRecord, "gitRepoId" | "gitRepoName">;

interface WorkspaceRow {
  id: number;
  edge_id: string;
  cwd: string;
  pinned: number;
  pinned_at: number | null;
  git_repo_id: string | null;
  git_repo_name: string | null;
  last_used_at: number;
}

function rowToRecord(row: WorkspaceRow): WorkspaceRecord {
  return {
    id: row.id,
    edgeId: row.edge_id,
    cwd: row.cwd,
    pinned: row.pinned === 1,
    pinnedAt: row.pinned_at,
    gitRepoId: row.git_repo_id,
    gitRepoName: row.git_repo_name,
    lastUsedAt: row.last_used_at,
  };
}

class HubDatabase {
  private readonly db: Database;

  constructor() {
    mkdirSync(STATE_DIR, { recursive: true });
    this.db = new Database(join(STATE_DIR, "hub.db"), { create: true });
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA busy_timeout = 3000;");
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at INTEGER NOT NULL
      );
    `);

    const applied = this.db
      .query<
        { version: number },
        []
      >("SELECT version FROM schema_migrations WHERE version = 1")
      .get();

    if (!applied) {
      this.db.transaction(() => {
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS workspaces (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            edge_id TEXT NOT NULL,
            cwd TEXT NOT NULL,
            pinned INTEGER NOT NULL DEFAULT 0,
            pinned_at INTEGER,
            git_repo_id TEXT,
            git_repo_name TEXT,
            last_used_at INTEGER NOT NULL,
            UNIQUE(edge_id, cwd)
          );
          CREATE INDEX IF NOT EXISTS idx_workspaces_pinned
            ON workspaces(pinned, pinned_at, id);
          CREATE INDEX IF NOT EXISTS idx_workspaces_recent
            ON workspaces(pinned, last_used_at DESC, id DESC);
        `);
        this.db
          .query(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (1, ?)",
          )
          .run(Date.now());
      })();
    }
  }

  /** 获取 Pinned 与 Recent 工作区列表 */
  getWorkspaces(): { pinned: WorkspaceRecord[]; recent: WorkspaceRecord[] } {
    const pinnedRows = this.db
      .query<
        WorkspaceRow,
        []
      >("SELECT * FROM workspaces WHERE pinned = 1 ORDER BY pinned_at ASC, id ASC")
      .all();
    const recentRows = this.db
      .query<
        WorkspaceRow,
        [number]
      >("SELECT * FROM workspaces WHERE pinned = 0 ORDER BY last_used_at DESC, id DESC LIMIT ?")
      .all(DEFAULTS.RECENT_WORKSPACES_LIMIT);

    return {
      pinned: pinnedRows.map(rowToRecord),
      recent: recentRows.map(rowToRecord),
    };
  }

  /** 仅实际使用目录时更新最近记录，旧实例未上报的仓库信息沿用已有值 */
  recordUsage(edgeId: string, rawCwd: string, meta: GitWorkspaceMeta): void {
    this.db.transaction(() => {
      this.db
        .query(
          `INSERT INTO workspaces (edge_id, cwd, git_repo_id, git_repo_name, last_used_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(edge_id, cwd) DO UPDATE SET
           git_repo_id = COALESCE(excluded.git_repo_id, workspaces.git_repo_id),
           git_repo_name = COALESCE(excluded.git_repo_name, workspaces.git_repo_name),
           last_used_at = excluded.last_used_at`,
        )
        .run(
          edgeId,
          normalizeCwd(rawCwd),
          meta.gitRepoId,
          meta.gitRepoName,
          Date.now(),
        );
      this.pruneRecent();
    })();
  }

  /** 探测失败时保留已有元信息，探测到普通目录时清除旧仓库关联 */
  pin(
    edgeId: string,
    rawCwd: string,
    gitMeta?: GitWorkspaceMeta,
  ): WorkspaceRecord {
    const params = {
      $edge: edgeId,
      $cwd: normalizeCwd(rawCwd),
      $now: Date.now(),
      $repoId: gitMeta?.gitRepoId ?? null,
      $repoName: gitMeta?.gitRepoName ?? null,
      $detected: gitMeta !== undefined,
    };
    const row = this.db
      .query<WorkspaceRow, typeof params>(
        `INSERT INTO workspaces (edge_id, cwd, pinned, pinned_at, git_repo_id, git_repo_name, last_used_at)
       VALUES ($edge, $cwd, 1, $now, $repoId, $repoName, $now)
       ON CONFLICT(edge_id, cwd) DO UPDATE SET
         pinned = 1,
         pinned_at = COALESCE(workspaces.pinned_at, excluded.pinned_at),
         git_repo_id = CASE WHEN $detected THEN $repoId ELSE workspaces.git_repo_id END,
         git_repo_name = CASE WHEN $detected THEN $repoName ELSE workspaces.git_repo_name END
       RETURNING *`,
      )
      .get(params);
    if (!row) throw new Error(`Failed to pin workspace: ${edgeId} ${rawCwd}`);
    return rowToRecord(row);
  }

  /** 取消固定（保留为 Recent，并按上限淘汰） */
  unpin(edgeId: string, rawCwd: string): void {
    const cwd = normalizeCwd(rawCwd);
    this.db.transaction(() => {
      this.db
        .query(
          "UPDATE workspaces SET pinned = 0, pinned_at = NULL WHERE edge_id = ? AND cwd = ?",
        )
        .run(edgeId, cwd);
      this.pruneRecent();
    })();
  }

  /** 从 Recent 中移除单条未固定记录 */
  removeRecent(edgeId: string, rawCwd: string): void {
    const cwd = normalizeCwd(rawCwd);
    this.db
      .query(
        "DELETE FROM workspaces WHERE edge_id = ? AND cwd = ? AND pinned = 0",
      )
      .run(edgeId, cwd);
  }

  /** 淘汰超出上限的 Recent 记录 */
  private pruneRecent(): void {
    this.db
      .query(
        `DELETE FROM workspaces
         WHERE pinned = 0
           AND id NOT IN (
             SELECT id FROM workspaces
             WHERE pinned = 0
             ORDER BY last_used_at DESC, id DESC
             LIMIT ?
           )`,
      )
      .run(DEFAULTS.RECENT_WORKSPACES_LIMIT);
  }

  close(): void {
    this.db.close();
  }
}

export const hubDb = new HubDatabase();
