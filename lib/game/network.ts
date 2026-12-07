/**
 * Network (rules update 2026-11-18, Joe via Ian): a voluntarily revealed part of
 * your hand that does not count toward the hand limit. Disabled by default; an
 * ability enables it for one district, and only cards of that district can sit
 * there. A network is exclusive to its ability's owner unless the card says
 * "both players". When a network is disabled, its cards bounce back to the hand,
 * even past the hand limit (no discard; you just can't take or draw until under it).
 *
 * Moving cards in (Joe, 2026-12-04): "Playing cards into Network is now considered a
 * free action", and a turn has one free action. Ruled with Ian: one move puts in any
 * number of cards, from any districts enabled for the player, during the action step
 * only; once made, no more cards go in that turn (2026-12-07). Taking cards back out
 * to the hand stays free during your own turn (action, politics, income).
 *
 * Enabled by: Consultative Office (Smarbbit policy, both players), Planet Next
 * (its owner, Horsard), and the East events (their buyer, or both players for a
 * Foreign Influence setup event).
 */
import { MonumentId, PolicyId, DISTRICTS, type DistrictId } from "../cards/schema.ts";
import { getCard } from "../cards/catalog.ts";
import { ownsMonument, policyActive } from "./abilities.ts";
import { IllegalActionError } from "./errors.ts";
import { Phase, type CardInstance, type GameEvent, type GameState, type NetworkAction, type PlayerId } from "./types.ts";
import { eastNetworkDistricts } from "./world.ts";

/** `turn.freeActionsUsed` entry for moving cards into the network (a free action since 2026-12-04). */
export const NETWORK_FREE_ACTION = "network";

function districtOf(cardId: string): DistrictId | null {
  const def = getCard(cardId);
  return "district" in def ? def.district : null;
}

/** Districts whose network is enabled for `player` right now. */
export function networkDistricts(state: GameState, player: PlayerId): DistrictId[] {
  const enabled = new Set<DistrictId>(eastNetworkDistricts(state, player));
  // Consultative Office: "The network is enabled for both players in Smarbbit."
  if (policyActive(state, PolicyId.SmarbbitB)) enabled.add("smarbbit");
  // Planet Next: "You enable network in Horsard."
  if (ownsMonument(state, player, MonumentId.PlanetNext)) enabled.add("horsard");
  return DISTRICTS.filter((district) => enabled.has(district));
}

export function networkEnabled(state: GameState, player: PlayerId, district: DistrictId): boolean {
  return networkDistricts(state, player).includes(district);
}

/** Cards in `player`'s network for one district. */
export function networkCards(state: GameState, player: PlayerId, district: DistrictId): CardInstance[] {
  return state.players[player].network.filter((card) => districtOf(card.cardId) === district);
}

/** Taking cards out: "at any time during their turn": own action, politics, or income step, with no choice pending. */
function canMoveOut(state: GameState, player: PlayerId): boolean {
  return (
    state.activePlayer === player &&
    state.pending.length === 0 &&
    state.victory === null &&
    (state.phase === Phase.Action || state.phase === Phase.Politics || state.phase === Phase.Income)
  );
}

/**
 * Putting cards in: the turn's free action, in the action step, open while no free action has
 * been taken (this one included). (The engine also requires a main action to stay reachable
 * before the main action, as for any free action.)
 */
export function networkInBlock(state: GameState, player: PlayerId): string | null {
  if (state.activePlayer !== player || state.pending.length > 0 || state.victory !== null) {
    return "You can add cards to your network only during your own turn";
  }
  if (state.phase !== Phase.Action) return "Adding cards to your network is a free action: action step only";
  // One free action per turn, the network's own included: the message is the same either way.
  if (state.turn.freeActionsUsed.length > 0) return "You've already taken this turn's free action";
  return null;
}

/**
 * One action per card: hand → network (enabled districts), network → hand. A `toNetwork`
 * action may carry several cards; the board sends them together.
 */
export function networkActions(state: GameState, player: PlayerId): NetworkAction[] {
  const seat = state.players[player];
  const districts = new Set(networkDistricts(state, player));
  const into =
    networkInBlock(state, player) === null
      ? seat.hand
          .filter((card) => {
            const district = districtOf(card.cardId);
            return district !== null && districts.has(district);
          })
          .map((card) => ({ type: "toNetwork" as const, player, instanceIds: [card.instanceId] }))
      : [];
  const out = canMoveOut(state, player)
    ? seat.network.map((card) => ({ type: "fromNetwork" as const, player, instanceIds: [card.instanceId] }))
    : [];
  return [...into, ...out];
}

export function applyNetworkMove(state: GameState, action: NetworkAction, events: GameEvent[]): void {
  if (action.type === "toNetwork") {
    const block = networkInBlock(state, action.player);
    if (block) throw new IllegalActionError(block);
  } else if (!canMoveOut(state, action.player)) {
    throw new IllegalActionError("You can take cards out of your network only during your own turn");
  }
  const seat = state.players[action.player];
  const ids = new Set(action.instanceIds);
  if (ids.size === 0) throw new IllegalActionError("Pick a card to move");
  if (action.type === "toNetwork") {
    const districts = new Set(networkDistricts(state, action.player));
    const cards = seat.hand.filter((card) => ids.has(card.instanceId));
    if (cards.length !== ids.size) throw new IllegalActionError("Only cards from your hand can go into your network");
    for (const card of cards) {
      const district = districtOf(card.cardId);
      if (district === null || !districts.has(district)) {
        throw new IllegalActionError("That card's district has no network enabled for you");
      }
    }
    seat.hand = seat.hand.filter((card) => !ids.has(card.instanceId));
    seat.network.push(...cards.map((card) => ({ ...card, faceUp: true })));
    // All of them together are the turn's free action: no more go in this turn.
    state.turn.freeActionsUsed.push(NETWORK_FREE_ACTION);
    events.push({ type: "networkMoved", player: action.player, direction: "in", cardIds: cards.map((card) => card.cardId) });
  } else {
    const cards = seat.network.filter((card) => ids.has(card.instanceId));
    if (cards.length !== ids.size) throw new IllegalActionError("That card is not in your network");
    seat.network = seat.network.filter((card) => !ids.has(card.instanceId));
    // Still face up: the opponent has seen it.
    seat.hand.push(...cards);
    events.push({ type: "networkMoved", player: action.player, direction: "out", cardIds: cards.map((card) => card.cardId) });
  }
}

/**
 * After every action: cards whose district's network is no longer enabled for
 * their owner go back to the hand, even past the hand limit.
 */
export function syncNetworks(state: GameState, events: GameEvent[]): void {
  for (const player of [0, 1] as const) {
    const seat = state.players[player];
    if (seat.network.length === 0) continue;
    const districts = new Set(networkDistricts(state, player));
    const back = seat.network.filter((card) => {
      const district = districtOf(card.cardId);
      return district === null || !districts.has(district);
    });
    if (back.length === 0) continue;
    seat.network = seat.network.filter((card) => !back.includes(card));
    seat.hand.push(...back);
    events.push({ type: "networkReturned", player, cardIds: back.map((card) => card.cardId) });
  }
}
