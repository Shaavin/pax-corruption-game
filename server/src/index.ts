/**
 * Pax Corruption online server: a Cloudflare Worker that routes to one
 * Durable Object (GameRoom) per game. Free plan friendly: requests only on
 * moves, WebSocket hibernation while idle, and only a few keys per game.
 *
 *   POST /api/games            create a game (you are Player 1)
 *   GET  /api/games/:id        settings and whether the second seat is free (for invites)
 *   POST /api/games/:id/join   claim Player 2
 *   GET  /api/games/:id/ws     WebSocket (send `hello` with your seat token)
 *   POST /api/finished         a finished game from one device (players can turn this off)
 *   GET  /api/finished         finished games, for the developer (Authorization: Bearer <ARCHIVE_KEY>)
 */
import { parseRecord } from "../../lib/game/record.ts";
import {
  isGameId,
  newGameId,
  type CreateGameRequest,
  type FinishedGameEntry,
  type FinishedGameRequest,
  type FinishedGamesResponse,
  type JoinGameRequest,
} from "../../lib/online/protocol.ts";
import { GameArchive } from "./archive.ts";
import { GameRoom, type Env } from "./room.ts";

export { GameArchive, GameRoom };

/** A finished game's record is ~10 KB; anything this big isn't one. */
const MAX_FINISHED_BYTES = 512 * 1024;

const DEFAULT_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"];

function allowedOrigin(request: Request, env: Env): string | null {
  const origin = request.headers.get("Origin");
  if (!origin) return null;
  const allowed = [...DEFAULT_ORIGINS, ...(env.ALLOWED_ORIGINS ?? "").split(",").map((entry) => entry.trim()).filter(Boolean)];
  return allowed.includes(origin) ? origin : null;
}

function cors(request: Request, env: Env): Record<string, string> {
  const origin = allowedOrigin(request, env);
  return origin
    ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400",
        Vary: "Origin",
      }
    : { Vary: "Origin" };
}

/** The developer's key, compared in constant time; never true when no key is set. */
function developer(request: Request, env: Env): boolean {
  const key = env.ARCHIVE_KEY ?? "";
  const given = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (key.length < 16 || given.length !== key.length) return false;
  let diff = 0;
  for (let i = 0; i < key.length; i++) diff |= key.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

function json(request: Request, env: Env, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...cors(request, env) },
  });
}


export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(request, env) });

    if (url.pathname === "/" || url.pathname === "/health") {
      return json(request, env, { ok: true, service: "pax-corruption-server" });
    }

    if (url.pathname === "/api/games" && request.method === "POST") {
      // Only the site may create games (keeps the free quota for real players).
      if (!allowedOrigin(request, env)) return json(request, env, { error: "Origin not allowed" }, 403);
      let body: CreateGameRequest = {};
      try {
        body = (await request.json()) as CreateGameRequest;
      } catch {
        // Defaults.
      }
      const gameId = newGameId();
      const room = env.GAMES.get(env.GAMES.idFromName(gameId));
      const seat = await room.create(body);
      return json(request, env, { gameId, ...seat });
    }

    if (url.pathname === "/api/finished") {
      const archive = env.ARCHIVE.get(env.ARCHIVE.idFromName("archive"));
      if (request.method === "POST") {
        if (!allowedOrigin(request, env)) return json(request, env, { error: "Origin not allowed" }, 403);
        const text = await request.text();
        if (text.length > MAX_FINISHED_BYTES) return json(request, env, { error: "Too large" }, 413);
        let record = null;
        try {
          record = parseRecord((JSON.parse(text) as FinishedGameRequest).record);
        } catch {
          // Not JSON.
        }
        if (!record || record.actions.length === 0) return json(request, env, { error: "Not a game record" }, 400);
        const result = await archive.add("local", record);
        return json(request, env, result, "error" in result ? 507 : 200);
      }
      if (request.method === "GET") {
        if (!developer(request, env)) return json(request, env, { error: "Not found" }, 404);
        const after = Math.max(0, Math.floor(Number(url.searchParams.get("after")) || 0));
        const limit = Math.min(500, Math.max(1, Math.floor(Number(url.searchParams.get("limit")) || 100)));
        const games = (await archive.list(after, limit)) as FinishedGameEntry[];
        return json(request, env, { games, next: games.at(-1)?.n ?? after } satisfies FinishedGamesResponse);
      }
    }

    const info = url.pathname.match(/^\/api\/games\/([^/]+)$/);
    if (info && isGameId(info[1]!) && request.method === "GET") {
      const room = env.GAMES.get(env.GAMES.idFromName(info[1]!));
      const result = await room.info();
      return "error" in result ? json(request, env, result, 404) : json(request, env, { gameId: info[1], ...result });
    }

    const match = url.pathname.match(/^\/api\/games\/([^/]+)\/(join|ws)$/);
    if (match && isGameId(match[1]!)) {
      const room = env.GAMES.get(env.GAMES.idFromName(match[1]!));
      if (match[2] === "join" && request.method === "POST") {
        if (!allowedOrigin(request, env)) return json(request, env, { error: "Origin not allowed" }, 403);
        let name: unknown;
        try {
          name = ((await request.json()) as JoinGameRequest).name;
        } catch {
          // No body: no name.
        }
        const result = await room.join(name);
        return "error" in result ? json(request, env, result, 409) : json(request, env, { gameId: match[1], ...result });
      }
      if (match[2] === "ws" && request.method === "GET") {
        if (request.headers.get("Origin") && !allowedOrigin(request, env)) {
          return new Response("Origin not allowed", { status: 403 });
        }
        return room.fetch(request);
      }
    }
    return json(request, env, { error: "Not found" }, 404);
  },
} satisfies ExportedHandler<Env>;
