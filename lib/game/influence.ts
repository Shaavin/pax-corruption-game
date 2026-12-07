import { getCard } from "../cards/catalog.ts";
import { EffectId } from "../cards/effects.ts";
import { CardKind, District, MonumentId, PolicyId, type DistrictId } from "../cards/schema.ts";
import { hasActiveAlliance, ownsMonument, policyActive } from "./abilities.ts";
import { networkCards } from "./network.ts";
import type { GameState, PlayerId } from "./types.ts";
import { influenceIsSupport, supportCount } from "./world.ts";

/** Each card in a player's network gives them this much influence in its district (Ian, 2026-12-07). */
export const NETWORK_CARD_INFLUENCE = 2;

export type DistrictInfluence = {
  /** Printed civil values (Secularism doubles small Shavvinne civils). */
  civil: number;
  /** Support-pile cards (Populist Forum makes Dragonara ones worth 2). */
  support: number;
  /**
   * Network cards (Ian, 2026-12-07): +2 per card in the owner's network for this district,
   * and Planet Next's +1 more per card in its owner's Horsard network.
   */
  bank: number;
  /** Order of Knights +1s and Economic Reform +3s. */
  bonus: number;
  total: number;
};

/**
 * Plain influence: civil printed values, plus 1 per support-pile card, plus
 * `bankCount` from network cards. Used where no game state is at hand; prefer
 * `playerDistrictInfluence`, which applies card abilities.
 */
export function districtInfluence(
  tableau: readonly { cardId: string }[],
  supportCount: number,
  bankCount = 0,
): DistrictInfluence {
  let civil = 0;
  for (const entry of tableau) {
    const card = getCard(entry.cardId);
    if (card.kind === CardKind.Civil) civil += card.influence;
  }
  return { civil, support: supportCount, bank: bankCount, bonus: 0, total: civil + supportCount + bankCount };
}

/** Influence with every live ability applied. */
export function playerDistrictInfluence(
  state: GameState,
  player: PlayerId,
  district: DistrictId,
): DistrictInfluence {
  const seat = state.players[player];
  const tableau = seat.tableau[district];
  const secularism = district === District.Shavvinne && policyActive(state, PolicyId.ShavvinneB);
  const knights = hasActiveAlliance(state, player, EffectId.CivilPlusTwoBlockConspiracy, district);

  let civil = 0;
  let bonus = 0;
  let played = 0;
  for (const entry of tableau) {
    const card = getCard(entry.cardId);
    if (card.kind === CardKind.Alliance) played += 1;
    if (card.kind !== CardKind.Civil) continue;
    played += 1;
    civil += secularism && card.influence <= 5 ? card.influence * 2 : card.influence;
    // Order of Knights: "Each of your <district> civil cards now gives you +2 influence."
    if (knights && card.district === district) bonus += 2;
  }
  // Economic Reform: "Each played card in Horsard, even alliance, gains +3 influence."
  if (district === District.Horsard && policyActive(state, PolicyId.HorsardA)) bonus += 3 * played;

  const perDiscard = district === District.Dragonara && policyActive(state, PolicyId.DragonaraB) ? 2 : 1;
  const support = supportCount(state, player, district) * perDiscard;
  // South (expansion): "Influence in <district> is now reduced to player's support."
  // Strictly the support count: Populist Forum's doubling drops out too (Joe, 2026-11-15).
  if (influenceIsSupport(state, district)) {
    const plain = supportCount(state, player, district);
    return { civil: 0, support: plain, bank: 0, bonus: 0, total: plain };
  }
  const networked = networkCards(state, player, district).length;
  // Planet Next: "Each card in your Horsard network provides +1 influence in Horsard."
  const planetNext = district === District.Horsard && ownsMonument(state, player, MonumentId.PlanetNext);
  const bank = networked * (NETWORK_CARD_INFLUENCE + (planetNext ? 1 : 0));
  return { civil, support, bank, bonus, total: civil + support + bank + bonus };
}
