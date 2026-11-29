/**
 * The computer opponent's thinking, off the page's thread (started by `components/game/ty.ts`):
 * Ty's search takes up to a few seconds a move on a phone, and the page stays responsive meanwhile.
 * It gets Ty's evaluators once (`nets`), then answers each `choose` with the move
 * `chooseAiAction` picks.
 */
import { chooseAiAction, setTyEvaluator, type AiLevel } from "@/lib/game/ai";
import { loadNet } from "@/lib/game/ai-net";
import { createSeededRng } from "@/lib/game/rng";
import type { Action, GameState, PlayerId } from "@/lib/game/types";

export type AiWorkerRequest =
  | { type: "nets"; main: ArrayBuffer; expansion: ArrayBuffer | null }
  | { type: "choose"; id: number; state: GameState; seat: PlayerId; level: AiLevel; seed: number };

export type AiWorkerReply = { id: number; ok: true; action: Action | null } | { id: number; ok: false; error: string };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<AiWorkerRequest>) => void) | null;
  postMessage: (reply: AiWorkerReply) => void;
};

scope.onmessage = (event) => {
  const request = event.data;
  if (request.type === "nets") {
    try {
      setTyEvaluator(loadNet(request.main), { expansion: request.expansion ? loadNet(request.expansion) : null });
    } catch (error) {
      // Without them Ty plays as Hard, as on the page when they don't load.
      console.warn("Ty's evaluator didn't load in the worker; it plays as Hard.", error);
    }
    return;
  }
  try {
    const action = chooseAiAction(request.state, request.seat, request.level, createSeededRng(request.seed));
    scope.postMessage({ id: request.id, ok: true, action });
  } catch (error) {
    scope.postMessage({ id: request.id, ok: false, error: String(error) });
  }
};
