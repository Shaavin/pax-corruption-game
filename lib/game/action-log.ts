import { playerName, type PlayerNames } from "./names.ts";
import { getCard } from "../cards/catalog.ts";
import { getEvent, isEventId, WORLD_POWER_NAME } from "../cards/expansion.ts";
import { CardKind, type DistrictId } from "../cards/schema.ts";
import { VictoryKind, type GameEvent, type PlayerId, type VictoryKindId } from "./types.ts";

/**
 * The four kinds of move the log lists. Everything else that happens (relations gained, elections,
 * decrees, cards discarded by an ability, ...) is a consequence of one of these and is listed in
 * that entry's details instead of getting a tile of its own.
 */
export const ActionLogCategory = {
  Main: "main",
  Free: "free",
  Politics: "politics",
  Market: "market",
} as const;
export type ActionLogCategoryId = (typeof ActionLogCategory)[keyof typeof ActionLogCategory];

/** Which move within its category, for the tile's icon. */
export const ActionLogKind = {
  Play: "play",
  Recruit: "recruit",
  Construct: "construct",
  Ability: "ability",
  Network: "network",
  Senate: "senate",
  Proposal: "proposal",
  Fund: "fund",
  Victory: "victory",
  Market: "market",
  Event: "event",
} as const;
export type ActionLogKindId = (typeof ActionLogKind)[keyof typeof ActionLogKind];

const CATEGORY_OF: Record<ActionLogKindId, ActionLogCategoryId> = {
  [ActionLogKind.Play]: ActionLogCategory.Main,
  [ActionLogKind.Recruit]: ActionLogCategory.Main,
  [ActionLogKind.Construct]: ActionLogCategory.Main,
  [ActionLogKind.Ability]: ActionLogCategory.Free,
  [ActionLogKind.Network]: ActionLogCategory.Free,
  [ActionLogKind.Senate]: ActionLogCategory.Politics,
  [ActionLogKind.Proposal]: ActionLogCategory.Politics,
  [ActionLogKind.Fund]: ActionLogCategory.Politics,
  [ActionLogKind.Victory]: ActionLogCategory.Politics,
  [ActionLogKind.Market]: ActionLogCategory.Market,
  [ActionLogKind.Event]: ActionLogCategory.Market,
};

export type ActionLogCard = {
  cardId: string;
  faceUp: boolean;
};

export type ActionLogEntry = {
  id: string;
  category: ActionLogCategoryId;
  kind: ActionLogKindId;
  /** Who acted. */
  player: PlayerId;
  summary: string;
  primary: ActionLogCard | null;
  related: ActionLogCard[];
  relatedLabel?: string;
  district?: DistrictId;
  /** What happened because of this move, in order (shown on hover). */
  details: string[];
};

const DISTRICT_LABEL: Record<DistrictId, string> = {
  dragonara: "Dragonara",
  horsard: "Horsard",
  shavvinne: "Shavvinne",
  smarbbit: "Smarbbit",
};

const VICTORY_LABEL: Record<VictoryKindId, string> = {
  [VictoryKind.Civil]: "Civil",
  [VictoryKind.Political]: "Political",
  [VictoryKind.Military]: "Military",
  [VictoryKind.Popularity]: "Popularity",
  [VictoryKind.Ideological]: "Ideological",
  [VictoryKind.Cultural]: "Cultural",
  [VictoryKind.Diplomatic]: "Diplomatic",
};

const EVENT_USE_LABEL = {
  effect: "for its effect",
  civil: "as a civil card",
  legacyDiscard: "to discard that power's events",
  legacyActivate: "to activate a victory",
} as const;

/**
 * What each free action does next, in the same step: those events are its effect, so they
 * become details of the free action instead of looking like a main or politics action.
 */
const FREE_ACTION_EFFECT: Record<string, readonly GameEvent["type"][]> = {
  foreignInc: ["senateInfluenced"],
  architectureInc: ["monumentConstructed"],
  rebelInc: ["partisansRecruited"],
  eastTake: ["marketTaken"],
  capitolInc: ["policyProposed", "policyChanged"],
};

/** Events that come between a move and the cards it discards, so they keep the cost open. */
const KEEPS_COST_OPEN = new Set<GameEvent["type"]>(["monumentReplenished", "basilicaBuilt", "eventsRemoved"]);

type Draft = ActionLogEntry & {
  /** Discards by this player right after the move belong to it (a cost, a wipe, an unseated Senator). */
  absorb?: "related" | "detail";
  /** Event types still to come from a free action's effect. */
  effect?: GameEvent["type"][];
  /** Vote tally carried from a proposal to the policy change it causes. */
  votes?: string;
  /** General Elections revealed during this move (details merge into one line). */
  elections?: number;
};

/** Names for the build in progress (set for the duration of one synchronous `buildActionLog`). */
let logNames: PlayerNames | undefined;

/**
 * Fold engine events into public history tiles: one per main action, free action, politics
 * action, or Market move, each with what followed from it as details. Only information both
 * players can see is shown: deck draws never name the card.
 */
export function buildActionLog(events: readonly GameEvent[], viewer: PlayerId, names?: PlayerNames): ActionLogEntry[] {
  logNames = names;
  try {
    return buildEntries(events, viewer);
  } finally {
    logNames = undefined;
  }
}

function buildEntries(events: readonly GameEvent[], viewer: PlayerId): ActionLogEntry[] {
  const drafts: Draft[] = [];
  let current: Draft | undefined;
  /** Discards no move has claimed yet: a recruit's cost (it arrives first) or a consequence. */
  let pending: { player: PlayerId; cardIds: string[] } | null = null;
  /** Discards already named by a detail line (an alliance-limit discard), by this player. */
  let named: PlayerId | null = null;

  const open = (entry: Omit<Draft, "id" | "category" | "details">): Draft => {
    const draft: Draft = { ...entry, summary: tidy(entry.summary), id: `${drafts.length}-${entry.kind}`, category: CATEGORY_OF[entry.kind], details: [] };
    drafts.push(draft);
    current = draft;
    return draft;
  };
  const note = (line: string) => current?.details.push(tidy(line));
  const flush = () => {
    if (!pending) return;
    note(`${who(pending.player, viewer)} discarded ${list(pending.cardIds.map(cardName))}.`);
    pending = null;
  };
  /** A free action's effect, when this event is the next part of it. */
  const effectOf = (event: GameEvent): boolean => {
    const index = current?.effect?.indexOf(event.type) ?? -1;
    if (index < 0) return false;
    current!.effect!.splice(0, index + 1);
    return true;
  };

  for (const event of events) {
    if (event.type === "cardDiscarded") {
      if (named === event.player) continue;
      if (current?.absorb && current.player === event.player) {
        if (current.absorb === "related") current.related.push(face(event.cardId));
        else note(`${who(event.player, viewer)} discarded ${cardName(event.cardId)}.`);
        continue;
      }
      if (pending && pending.player !== event.player) flush();
      pending ??= { player: event.player, cardIds: [] };
      pending.cardIds.push(event.cardId);
      continue;
    }
    named = null;
    // The Senator a seat pushes out is discarded just before the seat: the seat shows it.
    if (event.type === "senateInfluenced" && pending?.player === event.player) {
      const at = pending.cardIds.lastIndexOf(event.removedCardId);
      if (at >= 0) pending.cardIds.splice(at, 1);
      if (pending.cardIds.length === 0) pending = null;
    }
    // A recruit's cost arrives before it; any other event settles waiting discards as a consequence.
    const recruitCost = event.type === "partisansRecruited" && pending?.player === event.player && !current?.effect?.includes(event.type);
    if (!recruitCost) flush();
    if (current && !KEEPS_COST_OPEN.has(event.type) && !current.effect?.includes(event.type)) current.absorb = undefined;

    switch (event.type) {
      // --- Main actions ---
      case "civilPlayed":
      case "alliancePlayed":
      case "conspiracyPlayed": {
        const label =
          event.type === "conspiracyPlayed" ? "conspiracy " : event.type === "alliancePlayed" ? "alliance " : "";
        open({
          kind: ActionLogKind.Play,
          player: event.player,
          summary: `${who(event.player, viewer)} played ${label}${cardName(event.cardId)} in ${DISTRICT_LABEL[event.district]}.`,
          primary: face(event.cardId),
          related: [],
          relatedLabel: event.type === "conspiracyPlayed" ? "Wiped" : undefined,
          district: event.district,
          absorb: event.type === "conspiracyPlayed" ? "related" : undefined,
        });
        break;
      }
      case "partisansRecruited": {
        const line = `${who(event.player, viewer)} recruited a partisan (now ${event.count}).`;
        if (effectOf(event)) {
          note(line);
          break;
        }
        const spent = recruitCost ? pending!.cardIds : [];
        pending = null;
        open({
          kind: ActionLogKind.Recruit,
          player: event.player,
          summary: line,
          primary: null,
          related: spent.map(face),
          relatedLabel: "Spent",
        });
        break;
      }
      case "monumentConstructed": {
        const line = `${who(event.player, viewer)} constructed ${cardName(event.cardId)}${
          event.funded ? ` (${event.funded} card${event.funded === 1 ? "" : "s"} had funded it)` : ""
        }.`;
        if (effectOf(event)) {
          note(line);
          break;
        }
        open({
          kind: ActionLogKind.Construct,
          player: event.player,
          summary: line,
          primary: face(event.cardId),
          related: [],
          relatedLabel: "Spent",
          absorb: "related",
        });
        break;
      }

      // --- Free actions ---
      case "freeActionUsed": {
        const effect = [...(FREE_ACTION_EFFECT[event.ability] ?? [])];
        open({
          kind: ActionLogKind.Ability,
          player: event.player,
          summary: `${who(event.player, viewer)} used ${cardName(event.sourceCardId).replace(/\.$/, "")}.`,
          primary: face(event.sourceCardId),
          related: [],
          relatedLabel: "Discarded",
          // Only an effect that spends or pushes out cards (Rebel, Architecture, Capitol, Foreign) has discards of its own.
          absorb: effect.length > 0 ? "related" : undefined,
          effect,
        });
        break;
      }
      case "networkMoved":
        open({
          kind: ActionLogKind.Network,
          player: event.player,
          summary: `${who(event.player, viewer)} moved ${list(event.cardIds.map(cardName))} ${event.direction === "in" ? "into their network" : "from their network back to hand"}.`,
          primary: face(event.cardIds[0]!),
          related: event.cardIds.slice(1).map(face),
        });
        break;

      // --- Politics ---
      case "senateInfluenced": {
        const line = `${who(event.player, viewer)} seated ${cardName(event.seatedCardId)} in the Senate${
          event.removedCardId ? `, unseating ${cardName(event.removedCardId)}` : ""
        }.`;
        if (effectOf(event)) {
          note(line);
          break;
        }
        open({
          kind: ActionLogKind.Senate,
          player: event.player,
          summary: line,
          primary: face(event.seatedCardId),
          related: event.removedCardId ? [face(event.removedCardId)] : [],
          relatedLabel: "Unseated",
        });
        break;
      }
      case "policyProposed": {
        const votes = `${event.votes} of ${event.totalVotes} Senate votes`;
        if (effectOf(event)) {
          current!.votes = votes;
          current!.related.push(...event.revealedCardIds.map(face));
          current!.relatedLabel = "Revealed";
          current!.absorb = "detail";
          break;
        }
        open({
          kind: ActionLogKind.Proposal,
          player: event.player,
          summary: `${who(event.player, viewer)} proposed a policy.`,
          votes,
          primary: null,
          related: event.revealedCardIds.map(face),
          relatedLabel: "Revealed",
          absorb: "detail",
        });
        break;
      }
      case "policyChanged": {
        const to = event.policyId ? cardName(event.policyId) : "neutral";
        const line = `${who(event.player, viewer)} set ${DISTRICT_LABEL[event.district]} to ${to}`;
        if (effectOf(event)) {
          note(`${line}${current!.votes ? ` with ${current!.votes}` : ""}.`);
          current!.absorb = undefined;
          break;
        }
        if (current?.kind === ActionLogKind.Proposal && current.votes && current.player === event.player && !current.district) {
          current.summary = tidy(`${line} with ${current.votes}.`);
          current.primary = event.policyId ? face(event.policyId) : null;
          current.district = event.district;
          current.absorb = undefined;
          break;
        }
        note(`${line}.`);
        break;
      }
      case "monumentFunded":
        open({
          kind: ActionLogKind.Fund,
          player: event.player,
          summary: `${who(event.player, viewer)} funded ${cardName(event.monumentCardId)} with ${cardName(event.cardId)}: it costs ${event.cost} now.`,
          primary: face(event.monumentCardId),
          related: [face(event.cardId)],
          relatedLabel: "Tucked",
        });
        break;
      case "victory": {
        const line = `${who(event.victory.player, viewer)} won by ${VICTORY_LABEL[event.victory.kind]} Victory${
          event.victory.district ? ` in ${DISTRICT_LABEL[event.victory.district]}` : ""
        }.`;
        // Civil Victory comes from the final election; every other victory is declared in Politics.
        if (event.victory.kind === VictoryKind.Civil) {
          note(line);
          break;
        }
        open({
          kind: ActionLogKind.Victory,
          player: event.victory.player,
          summary: line,
          primary: null,
          related: [],
          district: event.victory.district,
        });
        break;
      }

      // --- Market ---
      case "marketTaken": {
        const line = `${who(event.player, viewer)} took ${cardName(event.cardId)} from the Market.`;
        if (effectOf(event)) {
          note(line);
          break;
        }
        open({
          kind: ActionLogKind.Market,
          player: event.player,
          summary: line,
          primary: face(event.cardId),
          related: [],
        });
        break;
      }
      case "eventBought":
        open({
          kind: ActionLogKind.Event,
          player: event.player,
          summary: `${who(event.player, viewer)} bought ${eventName(event.cardId)} ${EVENT_USE_LABEL[event.use]}${event.use === "civil" ? ` (${cardName(event.cardId)})` : ""}, paying ${event.cost}.`,
          primary: face(event.cardId),
          related: [],
          relatedLabel: "Paid",
          absorb: "related",
        });
        break;

      // --- Consequences: details of the move they followed ---
      case "relationGained":
        note(`${who(event.player, viewer)} gained a relation with ${WORLD_POWER_NAME[event.power]} (now ${event.relation}).`);
        break;
      case "victoryActivated":
        note(`${who(event.player, viewer)} activated ${VICTORY_LABEL[event.victory]} Victory.`);
        break;
      case "basilicaBuilt":
        note(
          `Roman Basilica disabled Political Victory${
            event.flipped.length
              ? ` and flipped ${list(event.flipped.map((victory) => `${VICTORY_LABEL[victory]} Victory`))} back to inactive`
              : ""
          }.`,
        );
        break;
      case "monumentReplenished":
        note(`${cardName(event.cardId)} can now be constructed.`);
        break;
      case "eventsRemoved":
        note(`${list(event.cardIds.map(eventName))} left the game.`);
        break;
      case "electionSetAside":
        if (current) {
          current.elections = (current.elections ?? 0) + 1;
          const line =
            current.elections === 1
              ? "A General Election was revealed: the Market grows to 8 and stops refilling."
              : `${current.elections} General Elections revealed. The election grows.`;
          const at = current.details.findIndex((entry) => entry.startsWith("A General Election") || / General Elections revealed/.test(entry));
          if (at >= 0) current.details[at] = line;
          else note(line);
        }
        break;
      case "electionWon":
        note(`${who(event.player, viewer)} won the election (${event.wins} total).`);
        break;
      case "decreeActivated":
        note(`${who(event.player, viewer)} activated the decree ${cardName(event.decreeId)}.`);
        break;
      case "networkReturned":
        note(`${who(event.player, viewer)}'s network closed: ${list(event.cardIds.map(cardName))} went back to hand.`);
        break;
      case "alliancesOverLimit":
        note(
          `${who(event.player, viewer)} discarded ${list(event.cardIds.map(cardName))} from ${DISTRICT_LABEL[event.district]}: their alliance limit there is now ${event.limit} (Martial Law).`,
        );
        named = event.player;
        break;
      case "civilsSwapped":
        note(`${who(event.player, viewer)} swapped ${cardName(event.mineCardId)} for ${cardName(event.theirsCardId)} (Urban Aristocrats).`);
        break;
      case "allianceReplaced":
        note(
          `${who(event.player, viewer)} replaced ${cardName(event.replacedCardId)} with ${cardName(event.cardId)} in ${DISTRICT_LABEL[event.district]}.`,
        );
        named = event.player;
        break;
      case "cardRetrieved":
        note(
          `${who(event.player, viewer)} took ${cardName(event.cardId)} back from their ${DISTRICT_LABEL[event.district]} pile (People's Press).`,
        );
        break;
      case "discardsRouted":
        note(
          `${who(event.player, viewer)} moved ${list(event.moves.map((move) => `${cardName(move.cardId)} to ${DISTRICT_LABEL[move.district]}`))} (Space Academy).`,
        );
        break;
      case "deckReordered":
        note(`${who(event.player, viewer)} put the top cards of the deck back in a new order.`);
        break;
      default:
        // Setup, phase changes, refills, and deck draws (hidden) are not listed.
        break;
    }
  }
  flush();

  return drafts.map((draft) => ({
    id: draft.id,
    category: draft.category,
    kind: draft.kind,
    player: draft.player,
    summary: draft.summary,
    primary: draft.primary,
    related: draft.related,
    relatedLabel: draft.relatedLabel,
    district: draft.district,
    details: draft.details,
  }));
}

/** An event's own name (catalog names a regular event by its civil side). */
function eventName(cardId: string): string {
  return isEventId(cardId) ? getEvent(cardId).name : cardName(cardId);
}

/** Which card back to show for a face-down log card. */
export function logCardBack(cardId: string): "common" | "monument" | "party" {
  try {
    const kind = getCard(cardId).kind;
    if (kind === CardKind.Monument) return "monument";
    if (kind === CardKind.Party) return "party";
  } catch {
    return "common";
  }
  return "common";
}

function face(cardId: string): ActionLogCard {
  return { cardId, faceUp: true };
}

function who(player: PlayerId, viewer: PlayerId): string {
  return player === viewer ? "You" : playerName(logNames, player);
}

/** A card name ending in "." (Foreign Inc.) shouldn't double the sentence's full stop. */
function tidy(line: string): string {
  return line.replace(/\.\.(?=$|,| )/g, ".");
}

function list(items: readonly string[]): string {
  return items.join(", ");
}

function cardName(cardId: string): string {
  try {
    return getCard(cardId).name;
  } catch {
    return cardId;
  }
}
