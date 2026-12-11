/**
 * Online play protocol between the browser and the game server (a Cloudflare
 * Durable Object per game, see server/). Pure types and helpers: no DOM, no
 * Workers APIs, so both sides import it.
 *
 * The server is authoritative: it holds the full state, applies actions with
 * the same engine, and sends each seat a redacted view (lib/game/redact.ts).
 */
import type { GameRecord } from "../game/record.ts";
import type { Action, GameEvent, GameModeId, GameState, PlayerId } from "../game/types.ts";

export const PROTOCOL_VERSION = 1;

export type GameSettings = {
  mode: GameModeId;
  expansion: boolean;
  foreignInfluence: boolean;
};

// --- HTTP -----------------------------------------------------------------------------------

/** POST /api/games */
export type CreateGameRequest = Partial<GameSettings> & { /** Player 1's display name (optional). */ name?: string };

/** POST /api/games/:id/join body. */
export type JoinGameRequest = { /** Player 2's display name (optional). */ name?: string };
export type CreateGameResponse = { gameId: string; seat: PlayerId; token: string };

/** GET /api/games/:id — public settings, so an invite can say what's being played before joining. */
export type GameInfoResponse = { gameId: string; settings: GameSettings; open: boolean };

/** Plain-words summary of a game's settings, e.g. ["Tourney deck", "Legacy & Diplomacy", "Foreign Influence"]. */
export function describeSettings(settings: GameSettings): string[] {
  const deck = { standard: "Standard", tourney: "Tourney", chaotic: "Chaotic", epic: "Epic" }[settings.mode] ?? settings.mode;
  return [
    `${deck} deck`,
    settings.expansion ? "Legacy & Diplomacy expansion" : "Base game",
    ...(settings.expansion && settings.foreignInfluence ? ["Foreign Influence"] : []),
  ];
}

/** POST /api/games/:id/join — claims the second seat. */
export type JoinGameResponse = { gameId: string; seat: PlayerId; token: string };

export type ErrorResponse = { error: string };

// --- Finished games (so the computer opponents can learn from real games) --------------------

/**
 * POST /api/finished — a finished game played on one device (hotseat or against the computer),
 * sent unless the player turned off "Send finished games" in Settings. Finished online games are
 * kept by the server itself unless either player turned it off.
 */
export type FinishedGameRequest = { record: GameRecord };
export type FinishedGameResponse = { id: string; duplicate: boolean };

/** GET /api/finished?after=N&limit=N, developer only (Authorization: Bearer <ARCHIVE_KEY>). */
export type FinishedGamesResponse = { games: FinishedGameEntry[]; next: number };
export type FinishedGameEntry = {
  /** Order of arrival (1, 2, ...): pass the last one as `after` to fetch only newer games. */
  n: number;
  /** Hash of the game's seed, settings and moves: the same game is kept once. */
  id: string;
  received: number;
  source: "local" | "online";
  record: GameRecord;
};

// --- WebSocket: GET /api/games/:id/ws -------------------------------------------------------

export type ClientMessage =
  /** First message on every connection. */
  | {
      t: "hello";
      token: string;
      protocol: number;
      /** This player's "Send finished games" setting (absent from older clients: on). */
      share?: boolean;
    }
  | { t: "action"; action: Action }
  | { t: "undo" }
  /** After the game ends: start (or join) a rematch with the same settings and seats. */
  | { t: "rematch" }
  | { t: "ping" };

export type ServerMessage =
  | {
      t: "state";
      seat: PlayerId;
      settings: GameSettings;
      /** This seat's view of the game (hidden cards replaced, no seed). */
      state: GameState;
      /** `full`: the whole history (replace); otherwise only new events (append). */
      events: GameEvent[];
      full: boolean;
      /** The last action can be taken back by this seat. */
      canUndo: boolean;
      /** Which seats have joined, and which are connected right now. */
      joined: [boolean, boolean];
      connected: [boolean, boolean];
      /** Display names by seat (absent from older servers). */
      names?: [string | null, string | null];
    }
  | { t: "presence"; joined: [boolean, boolean]; connected: [boolean, boolean]; names?: [string | null, string | null] }
  | { t: "error"; message: string }
  /** A rematch exists: this seat's place in it. */
  | { t: "rematch"; gameId: string; token: string; by: PlayerId }
  | { t: "pong" };

/** Game ids: 10 characters from an unambiguous alphabet. */
export const GAME_ID_PATTERN = /^[a-z2-9]{10}$/;
export const GAME_ID_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

/** A fresh random game id. */
export function newGameId(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => GAME_ID_ALPHABET[byte % GAME_ID_ALPHABET.length]).join("");
}

export function isGameId(value: string): boolean {
  return GAME_ID_PATTERN.test(value);
}
