"use client";

import type { GameRecord } from "@/lib/game/record";
import type { FinishedGameRequest } from "@/lib/online/protocol";
import { onlineConfigured, SERVER_URL } from "../online/online-client";
import { getSettings } from "./settings";

/**
 * Finished games played on this device (hotseat or against the computer) are sent to the game
 * server, so the computer opponents can learn from real games, unless the player turned off
 * "Send finished games" in Settings. A game that can't be sent right away (offline, server
 * down) waits here and goes with the next one, or the next time a game is opened.
 */
const OUTBOX_KEY = "pax-finished-outbox-v1";
const MAX_WAITING = 30;
/** Browsers drop `keepalive` requests over 64 KB. */
const KEEPALIVE_BYTES = 60_000;

const keyOf = (record: GameRecord) => `${record.seed}:${record.actions.length}`;

function readOutbox(): GameRecord[] {
  try {
    const value = JSON.parse(localStorage.getItem(OUTBOX_KEY) ?? "[]") as unknown;
    return Array.isArray(value) ? (value as GameRecord[]) : [];
  } catch {
    return [];
  }
}

function writeOutbox(records: GameRecord[]): void {
  try {
    if (records.length === 0) localStorage.removeItem(OUTBOX_KEY);
    else localStorage.setItem(OUTBOX_KEY, JSON.stringify(records.slice(-MAX_WAITING)));
  } catch {
    // Storage blocked or full: this game just isn't retried.
  }
}

/** A game just ended on this device: send it (or keep it to send later). */
export function reportFinishedGame(record: GameRecord): void {
  if (!onlineConfigured() || !getSettings().shareGames) return;
  const waiting = readOutbox().filter((entry) => keyOf(entry) !== keyOf(record));
  writeOutbox([...waiting, record]);
  void flushFinishedGames();
}

let flushing = false;

/** Send the games waiting on this device; stops at the first one the server can't take now. */
export async function flushFinishedGames(): Promise<void> {
  if (flushing || typeof window === "undefined" || !onlineConfigured()) return;
  flushing = true;
  try {
    for (const record of readOutbox()) {
      // Turned off since: nothing waiting is sent.
      if (!getSettings().shareGames) return writeOutbox([]);
      if (!(await send(record))) return;
      writeOutbox(readOutbox().filter((entry) => keyOf(entry) !== keyOf(record)));
    }
  } finally {
    flushing = false;
  }
}

/** True when the game needs no more tries: kept, a duplicate, or refused for good. */
async function send(record: GameRecord): Promise<boolean> {
  const body = JSON.stringify({ record } satisfies FinishedGameRequest);
  try {
    const response = await fetch(`${SERVER_URL}/api/finished`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: body.length < KEEPALIVE_BYTES,
    });
    if (response.ok) return true;
    // 404: a server from before finished games (try again after it's updated); 429/5xx: later.
    return response.status >= 400 && response.status < 500 && response.status !== 404 && response.status !== 429;
  } catch {
    return false;
  }
}
