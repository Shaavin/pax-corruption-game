# Pax Corruption online server

A Cloudflare Worker with one Durable Object (`GameRoom`) per online game. The
Next.js site on Vercel serves the pages; this server relays moves and keeps
finished games for the developer (`GameArchive`).

- **Authoritative.** The server runs the same engine (`lib/game`) and sends each
  player a redacted view (`lib/game/redact.ts`): never the opponent's hand, the
  deck order, or the seed.
- **Free plan.** Runs on the Cloudflare Workers Free plan (SQLite-backed Durable
  Objects). WebSocket hibernation means an idle game costs nothing; keep-alive
  pings are answered by the runtime without waking the game. A game stores only
  its seed, settings, two seat tokens, and the action list (rebuilt by replay),
  and deletes itself 30 days after its last move.
- **No accounts.** Creating a game gives you Player 1's seat token; the invite
  link lets one more browser claim Player 2. Tokens live in each browser's
  `localStorage`.
- **Finished games.** So the computer opponents can learn from real games, the
  server keeps every finished game's record (seed, settings, moves, the names
  entered, and the computer's level) in one `GameArchive` Durable Object, kept
  until deleted. Players opt out with Settings → "Send finished games" (on by
  default). Games played on one device are posted by the browser when they end
  (`POST /api/finished`, site origins only; offline games wait and go later).
  Online games are kept by the room itself unless either player turned it off
  (each `hello` carries the setting). The same game is kept once (id = hash of
  seed, settings, and moves); at most 50,000. Only the developer can read them:
  `GET /api/finished` needs the `ARCHIVE_KEY` secret (without it the route is a
  404). Download with `scripts/fetch-finished-games.ts` (see below).

## Run locally

```sh
cd server
npm install
npm run dev            # http://127.0.0.1:8787
```

Point the site at it with `.env.local` in the repo root:

```
NEXT_PUBLIC_PAX_SERVER_URL=http://127.0.0.1:8787
```

Smoke test (two scripted players over WebSockets):

```sh
node --experimental-strip-types server/smoke.ts http://127.0.0.1:8787 300
node --experimental-strip-types server/smoke.ts http://127.0.0.1:8787 300 expansion
```

## Deploy

1. Create a free Cloudflare account. No paid plan is needed.
2. Set your site's origin in `wrangler.jsonc` → `vars.ALLOWED_ORIGINS`
   (comma-separated, for example `https://your-site.vercel.app`). Only these
   origins (and `localhost:3000`) can create or join games.
3. Deploy:

   ```sh
   cd server
   npx wrangler login
   npm run deploy
   ```

   Wrangler prints the Worker URL, for example `https://pax-corruption-server.<you>.workers.dev`.
4. In Vercel → Project → Settings → Environment Variables, add
   `NEXT_PUBLIC_PAX_SERVER_URL` = that URL, then redeploy the site. Without it,
   `/online` says online play isn't set up, and the rest of the site is unaffected.
5. Set the developer key that reads finished games (any long random string, at
   least 16 characters; keep a copy for step 6):

   ```sh
   npx wrangler secret put ARCHIVE_KEY
   ```

6. To download finished games, put the server URL and key in the repo root's
   `.env.local` (not in git):

   ```
   NEXT_PUBLIC_PAX_SERVER_URL=https://pax-corruption-server.<you>.workers.dev
   PAX_ARCHIVE_KEY=<the key from step 5>
   ```

   then run `npm run games` (or `npm run games:codes` for every saved game with its PAX1 code)
   (paste a code into `/troubleshoot` to watch the game; `npm run games -- --all` lists every saved game).
   It saves to `training/data/human/` and replays each game with today's engine;
   `games.records.jsonl` there is ready for `scripts/ai-encode.ts`.

Deploy the Worker before the site: until the Worker has `/api/finished`,
browsers keep finished games and retry, so none are lost.

Local runs: `npx wrangler dev --port 8787 --var ARCHIVE_KEY:<any 16+ characters>`.

## Protocol

`lib/online/protocol.ts` (shared with the client):

| Route | Purpose |
| --- | --- |
| `POST /api/games` | Create a game (optional `name`) → `{ gameId, seat: 0, token }` |
| `GET /api/games/:id` | Public settings and whether seat 1 is free → `{ gameId, settings, open }` (for invites) |
| `POST /api/games/:id/join` | Claim seat 1 (optional `name`) → `{ gameId, seat: 1, token }` (409 when full) |
| `GET /api/games/:id/ws` | WebSocket. Send `{ t: "hello", token, protocol }`, then `action` / `undo` / `rematch` messages |

The server answers every change with a `state` message per seat (redacted state,
new or full events, `canUndo`, presence and names). After a game ends, `rematch`
creates one new game with the same settings, names, and seats; each seat gets a
`rematch` message with its own token (also re-sent on reconnect). Seat tokens can
travel in a rejoin link after `#seat=<seat>.<token>` (the client stores and strips it). Bump `PROTOCOL_VERSION` when the
messages change; old clients are asked to reload.
