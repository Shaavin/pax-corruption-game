import { DurableObject } from "cloudflare:workers";
import type { GameRecord } from "../../lib/game/record.ts";
import type { FinishedGameEntry } from "../../lib/online/protocol.ts";
import type { Env } from "./room.ts";

/** Stop accepting games past this many (protects the free plan's storage from a flood). */
const ARCHIVE_LIMIT = 50_000;

/**
 * Finished games, kept so the computer opponents can learn from real players: one Durable Object
 * (named "archive") with a SQLite table. Only the developer can read it (GET /api/finished with
 * the ARCHIVE_KEY secret). Players can turn sending off in Settings.
 */
export class GameArchive extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      `CREATE TABLE IF NOT EXISTS games (
        n INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT UNIQUE NOT NULL,
        received INTEGER NOT NULL,
        source TEXT NOT NULL,
        record TEXT NOT NULL
      )`,
    );
  }

  async add(source: FinishedGameEntry["source"], record: GameRecord): Promise<{ id: string; duplicate: boolean } | { error: string }> {
    const sql = this.ctx.storage.sql;
    const id = await finishedGameId(record);
    if (sql.exec("SELECT 1 FROM games WHERE id = ?", id).toArray().length > 0) return { id, duplicate: true };
    const count = Number(sql.exec("SELECT COUNT(*) AS count FROM games").one().count);
    if (count >= ARCHIVE_LIMIT) return { error: "The archive is full" };
    sql.exec("INSERT INTO games (id, received, source, record) VALUES (?, ?, ?, ?)", id, Date.now(), source, JSON.stringify(record));
    return { id, duplicate: false };
  }

  /** Games that arrived after `after`, oldest first. */
  async list(after: number, limit: number): Promise<FinishedGameEntry[]> {
    return this.ctx.storage.sql
      .exec("SELECT n, id, received, source, record FROM games WHERE n > ? ORDER BY n LIMIT ?", after, limit)
      .toArray()
      .map((row) => ({
        n: Number(row.n),
        id: String(row.id),
        received: Number(row.received),
        source: row.source === "online" ? "online" : "local",
        record: JSON.parse(String(row.record)) as GameRecord,
      }));
  }
}

/** The same game (seed, settings and moves) always gets the same id, whoever sends it. */
export async function finishedGameId(record: GameRecord): Promise<string> {
  const key = JSON.stringify([record.seed, record.mode ?? "standard", Boolean(record.expansion), Boolean(record.foreignInfluence), record.actions]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return [...new Uint8Array(digest)]
    .slice(0, 16)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
