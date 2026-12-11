/**
 * Download the finished games players sent to the game server (Settings → "Send finished games"),
 * check each one replays to its victory with today's engine, and list them.
 *
 * Usage:
 *   node --experimental-strip-types --no-warnings scripts/fetch-finished-games.ts [options]
 *
 * Needs the server URL (PAX_SERVER_URL, else NEXT_PUBLIC_PAX_SERVER_URL) and the developer key
 * (PAX_ARCHIVE_KEY, the Worker's ARCHIVE_KEY secret), from the environment or `.env.local`.
 *
 * Writes to training/data/human/ (not in git: records hold player names and every hidden card):
 *   finished.jsonl          every game as the server sent it ({n, id, received, source, record})
 *   games.records.jsonl     the games that replay to a victory, in the self-play format, so
 *                           scripts/ai-encode.ts can turn them into training positions
 * Only games newer than the last one saved are downloaded.
 *
 * Options:
 *   --all      list every saved game, not only the new ones
 *   --codes    also print each listed game's PAX1 code (paste into /troubleshoot to watch it)
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { aiPersona } from "../lib/game/ai.ts";
import { playerName } from "../lib/game/names.ts";
import { encodeShareCode, ENGINE_VERSION, parseRecord, replayRecord } from "../lib/game/record.ts";
import type { FinishedGameEntry, FinishedGamesResponse } from "../lib/online/protocol.ts";

const OUT = "training/data/human";
const RAW = join(OUT, "finished.jsonl");
const SELFPLAY = join(OUT, "games.records.jsonl");
/** Self-play game numbers for human games start here, clear of the training rounds' numbers. */
const GAME_BASE = 90_000_000;

const args = process.argv.slice(2);
const listAll = args.includes("--all");
const showCodes = args.includes("--codes");

function fromEnvFile(name: string): string | undefined {
  if (!existsSync(".env.local")) return undefined;
  const line = readFileSync(".env.local", "utf8")
    .split(/\r?\n/)
    .find((entry) => entry.startsWith(`${name}=`));
  return line?.slice(name.length + 1).trim().replace(/^["']|["']$/g, "");
}

const server = (process.env.PAX_SERVER_URL ?? process.env.NEXT_PUBLIC_PAX_SERVER_URL ?? fromEnvFile("PAX_SERVER_URL") ?? fromEnvFile("NEXT_PUBLIC_PAX_SERVER_URL") ?? "").replace(/\/+$/, "");
const key = process.env.PAX_ARCHIVE_KEY ?? fromEnvFile("PAX_ARCHIVE_KEY") ?? "";
if (!server || !key) {
  console.error("Set PAX_SERVER_URL (or NEXT_PUBLIC_PAX_SERVER_URL) and PAX_ARCHIVE_KEY, in the environment or .env.local.");
  process.exit(1);
}

mkdirSync(OUT, { recursive: true });
const saved: FinishedGameEntry[] = existsSync(RAW)
  ? readFileSync(RAW, "utf8")
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as FinishedGameEntry)
  : [];
let after = saved.reduce((most, entry) => Math.max(most, entry.n), 0);

const fresh: FinishedGameEntry[] = [];
for (;;) {
  const response = await fetch(`${server}/api/finished?after=${after}&limit=200`, { headers: { Authorization: `Bearer ${key}` } }).catch(() => {
    console.error(`Can't reach ${server}. Set PAX_SERVER_URL (in the environment or .env.local) to the live Worker's URL.`);
    process.exit(1);
  });
  if (!response.ok) {
    console.error(`The server said ${response.status}${response.status === 404 ? " (wrong key, or a server without finished games)" : ""}.`);
    process.exit(1);
  }
  const page = (await response.json()) as FinishedGamesResponse;
  if (page.games.length === 0) break;
  fresh.push(...page.games);
  after = page.next;
}

for (const entry of fresh) {
  appendFileSync(RAW, JSON.stringify(entry) + "\n");
  const outcome = check(entry);
  if (outcome.winner !== null) {
    const { record } = entry;
    appendFileSync(
      SELFPLAY,
      JSON.stringify({
        game: GAME_BASE + entry.n,
        seed: record.seed,
        ...(record.mode ? { mode: record.mode } : {}),
        ...(record.expansion ? { expansion: true } : {}),
        ...(record.foreignInfluence ? { foreignInfluence: true } : {}),
        players: players(entry),
        winner: outcome.winner,
        kind: outcome.kind,
        actions: record.actions,
      }) + "\n",
    );
  }
}

const listed = listAll ? [...saved, ...fresh] : fresh;
console.log(`${fresh.length} new game${fresh.length === 1 ? "" : "s"} (${saved.length + fresh.length} saved in ${RAW}).`);
for (const entry of listed) {
  const outcome = check(entry);
  const names = entry.record.names;
  const ai = entry.record.ai;
  const who = players(entry).map((player, seat) =>
    ai?.seat === seat ? `${aiPersona(ai.level).name} (${player})` : `${playerName(names, seat as 0 | 1)} (${player})`,
  );
  const result = outcome.winner === null ? `does not replay: ${outcome.problem}` : `${playerName(names, outcome.winner)} won (${outcome.kind})`;
  const date = new Date(entry.received).toLocaleString("sv-SE").slice(0, 16);
  const variant = [entry.record.expansion ? "L&D" : "base", entry.record.mode ?? "standard"].join(", ");
  console.log(`#${entry.n} ${date} ${entry.source} [${variant}] ${who.join(" vs ")}: ${result}, ${entry.record.actions.length} moves`);
  if (showCodes) console.log(`  ${encodeShareCode(entry.record)}`);
}

/** Who held each seat: the computer's level (easy, normal, hard, ty), else "human". */
function players(entry: FinishedGameEntry): [string, string] {
  const ai = entry.record.ai;
  const seat = (index: 0 | 1) => (ai?.seat === index ? ai.level : "human");
  return [seat(0), seat(1)];
}

function check(entry: FinishedGameEntry): { winner: 0 | 1; kind: string } | { winner: null; problem: string } {
  const record = parseRecord(entry.record);
  if (!record) return { winner: null, problem: "not a game record" };
  const engine = record.engineVersion && record.engineVersion !== ENGINE_VERSION ? ` (recorded on engine ${record.engineVersion}, now ${ENGINE_VERSION})` : "";
  try {
    const victory = replayRecord(record).state.victory;
    return victory ? { winner: victory.player, kind: victory.kind } : { winner: null, problem: `no victory at the end${engine}` };
  } catch (error) {
    return { winner: null, problem: `${error instanceof Error ? error.message : String(error)}${engine}` };
  }
}
