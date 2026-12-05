import { DISTRICTS, type DistrictId } from "../cards/schema.ts";
import type { CardInstance, PlayerId, PlayerState, TurnState } from "./types.ts";

export function otherPlayer(player: PlayerId): PlayerId {
  return player === 0 ? 1 : 0;
}

export function emptyTurn(): TurnState {
  return { constructedMonument: false, mainActionDone: false, skipIncome: false, freeActionsUsed: [], addingToNetwork: false };
}

export function emptyByDistrict<T>(make: () => T): Record<DistrictId, T> {
  return Object.fromEntries(DISTRICTS.map((district) => [district, make()])) as Record<
    DistrictId,
    T
  >;
}

export function createEmptyPlayer(): PlayerState {
  return {
    hand: [],
    tableau: emptyByDistrict(() => []),
    support: emptyByDistrict(() => []),
    network: [],
    partyId: null,
    monuments: [],
    partisans: 0,
    handLimit: 5,
    electionWins: 0,
  };
}

export function instantiate(cardId: string, faceUp = false): CardInstance {
  return { instanceId: cardId, cardId, faceUp };
}

/**
 * A deep copy of a game state. A state is plain data (objects, arrays, strings, numbers,
 * booleans, null: it travels as JSON), so a direct copy gives what structuredClone would, several
 * times faster. Every move the computer tries copies the whole state, so this is a large share
 * of a search's time.
 */
export function cloneState<T>(value: T): T {
  return clonePlain(value) as T;
}

function clonePlain(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) {
    const copy: unknown[] = [];
    for (let index = 0; index < value.length; index++) copy.push(clonePlain(value[index]));
    return copy;
  }
  const copy: Record<string, unknown> = {};
  for (const key in value) {
    const inner = (value as Record<string, unknown>)[key];
    copy[key] = typeof inner !== "object" || inner === null ? inner : clonePlain(inner);
  }
  return copy;
}

export function sameIdSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const other = new Set(b);
  return a.every((id) => other.has(id));
}

export function takeInstance(
  cards: CardInstance[],
  instanceId: string,
): CardInstance {
  const index = cards.findIndex((card) => card.instanceId === instanceId);
  if (index < 0) {
    throw new Error(`Card ${instanceId} is not in this zone`);
  }
  return cards.splice(index, 1)[0]!;
}
