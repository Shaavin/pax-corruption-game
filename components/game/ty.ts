"use client";

import { chooseAiAction, setTyEvaluator, tyEvaluatorLoaded, type AiLevel } from "@/lib/game/ai";
import { EVALUATOR_PATH, EXPANSION_EVALUATOR_PATH, loadNet } from "@/lib/game/ai-net";
import { createSeededRng, type Rng } from "@/lib/game/rng";
import type { Action, GameState, PlayerId } from "@/lib/game/types";
import type { AiWorkerReply, AiWorkerRequest } from "./ai.worker";

let loading: Promise<void> | null = null;
/** Ty's evaluators as fetched, for the worker. */
let nets: { main: ArrayBuffer; expansion: ArrayBuffer | null } | null = null;

async function fetchNet(path: string): Promise<ArrayBuffer> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.arrayBuffer();
}

/**
 * Fetch Ty's trained evaluators (public/ai, saved for offline play by the service worker),
 * once: the main one and its Legacy & Diplomacy specialist. Resolves either way: without the main
 * one, Ty plays as Hard; without the specialist, the main one plays the expansion if it
 * learned it.
 */
export function loadTy(): Promise<void> {
  if (tyEvaluatorLoaded()) return Promise.resolve();
  loading ??= Promise.all([
    fetchNet(EVALUATOR_PATH),
    fetchNet(EXPANSION_EVALUATOR_PATH).catch((error: unknown) => {
      console.warn("Ty's Legacy & Diplomacy evaluator didn't load.", error);
      return null;
    }),
  ])
    .then(([main, expansion]) => {
      // Loaded on the page too: it thinks for itself when the worker can't start.
      setTyEvaluator(loadNet(main), { expansion: expansion ? loadNet(expansion) : null });
      nets = { main, expansion };
    })
    .catch((error: unknown) => {
      console.warn("Ty's evaluator didn't load; it plays as Hard.", error);
      loading = null;
    });
  return loading;
}

let worker: Worker | null = null;
/** The worker couldn't start (offline before it was ever saved, say): think on the page. */
let noWorker = false;
let sentNets = false;
let nextId = 0;
/** Requests the worker hasn't answered: each one's answer, or undefined to think on the page. */
const pending = new Map<number, (action: Action | null | undefined) => void>();

function startWorker(): Worker | null {
  if (worker || noWorker) return worker;
  if (typeof Worker === "undefined") {
    noWorker = true;
    return null;
  }
  try {
    worker = new Worker(new URL("./ai.worker.ts", import.meta.url), { type: "module" });
  } catch (error) {
    console.warn("The computer opponent thinks on the page: its worker didn't start.", error);
    noWorker = true;
    return null;
  }
  sentNets = false;
  worker.onmessage = (event: MessageEvent<AiWorkerReply>) => {
    const reply = event.data;
    const answer = pending.get(reply.id);
    pending.delete(reply.id);
    if (!reply.ok) console.warn("The computer opponent's worker failed; it thinks on the page.", reply.error);
    answer?.(reply.ok ? reply.action : undefined);
  };
  worker.onerror = (event) => {
    event.preventDefault();
    console.warn("The computer opponent thinks on the page: its worker stopped.", event.message);
    noWorker = true;
    worker?.terminate();
    worker = null;
    const waiting = [...pending.values()];
    pending.clear();
    for (const answer of waiting) answer(undefined);
  };
  return worker;
}

/** A move being thought about: `move` resolves with it; after `cancel` it never does. */
export type Thinking = { move: Promise<Action | null>; cancel: () => void };

/**
 * The computer's move for `seat`, as `chooseAiAction` picks it, thought about in a worker so the
 * page stays responsive (Ty's search takes a few seconds a move on a phone). If the worker
 * can't start, or fails, the page thinks for itself.
 */
export function thinkAiAction(state: GameState, seat: PlayerId, level: AiLevel, rng: Rng): Thinking {
  const seed = rng.nextInt(0x7fffffff);
  const onPage = () => chooseAiAction(state, seat, level, createSeededRng(seed));
  const thread = startWorker();
  if (!thread) {
    let live = true;
    // A beat later, so the page draws first.
    const move = new Promise<Action | null>((resolve) => window.setTimeout(() => live && resolve(onPage()), 0));
    return { move, cancel: () => void (live = false) };
  }
  if (nets && !sentNets) {
    thread.postMessage({ type: "nets", ...nets } satisfies AiWorkerRequest);
    sentNets = true;
  }
  const id = ++nextId;
  let settled = false;
  const move = new Promise<Action | null>((resolve) => {
    pending.set(id, (action) => {
      settled = true;
      resolve(action === undefined ? onPage() : action);
    });
  });
  thread.postMessage({ type: "choose", id, state, seat, level, seed } satisfies AiWorkerRequest);
  return {
    move,
    cancel: () => {
      if (settled || !pending.delete(id)) return;
      // Nothing else waits on the worker: stop its thinking (a fresh one starts for the next move).
      if (pending.size === 0 && worker === thread) {
        thread.terminate();
        worker = null;
      }
    },
  };
}
