import { DISTRICTS, type DecreeIdValue, type DistrictId, type PartyIdValue, type PolicyIdValue } from "@/lib/cards/schema";
import { policyFrozen } from "@/lib/game/abilities";
import { victoryRace, type VictoryStanding } from "@/lib/game/progress";
import { decreeShowsActive, meetsDecree } from "@/lib/game/decrees";
import { civilElectorsInDistrict, lordsSymbols, tallyElection } from "@/lib/game/election";
import { playerDistrictInfluence, type DistrictInfluence } from "@/lib/game/influence";
import { senateTotalVotes, senateVotesNeeded } from "@/lib/game/senate";
import type { CardInstance, GameState, PlayerId, PlayerState, VictoryKindId } from "@/lib/game/types";
import { otherPlayer } from "@/lib/game/zones";
import { eventCost, marketRows } from "@/lib/game/draw";
import { isEventId, VICTORY_CARDS, WORLD_POWERS, type ExpansionVictoryId, type WorldPowerId } from "@/lib/cards/expansion";
import type { PhaseStep } from "./SidePanel";
import { privateSymbols, sharedSymbols } from "@/lib/game/victory";
import { supportZeroedBy } from "@/lib/game/world";
import { networkDistricts } from "@/lib/game/network";
import type { SymbolId } from "@/lib/cards/schema";

/** Legacy & Diplomacy: what the table shows besides the base game. */
export type ExpansionView = {
  /** Market rows (two during an election). */
  rows: CardInstance[][];
  /** Event costs by instance id (fixed for the turn). */
  eventCosts: Record<string, number>;
  inEffect: { card: CardInstance; owner: "you" | "opponent" | "all" }[];
  relations: { power: WorldPowerId; you: number; opponent: number }[];
  victories: { id: ExpansionVictoryId; active: boolean }[];
  eventDeck: number;
};

export type DecreeView = {
  id: DecreeIdValue;
  active: boolean;
  youMeet: boolean;
  theyMeet: boolean;
};

export type TablePlayerView = {
  id: PlayerId;
  hand: CardInstance[];
  tableau: PlayerState["tableau"];
  support: Record<DistrictId, number>;
  /** The support piles' cards (public), oldest first. */
  supportCards: Record<DistrictId, CardInstance[]>;
  influence: Record<DistrictId, DistrictInfluence>;
  /** Network cards: face up, outside the hand limit, usable as if in hand. Yours show in a tray beside your hand. */
  network: CardInstance[];
  /** Your hand cards the opponent can see (taken face up, or back from the network): they get an eye. */
  revealedIds: string[];
  partyId: PartyIdValue | null;
  monuments: string[];
  partisans: number;
  electionWins: number;
  /** Wins a tied election: the last election's winner (the first player before any). */
  incumbent: boolean;
  /** Electorates this player would win if the election were scored now. */
  electorates: number;
  lords: number;
};

/** The victory race from one seat's point of view. */
export type RaceView = {
  /** `onlyFor`: only that seat can win it (base-game Cultural Victory: Hospitaller Chapel's owner). */
  rows: { kind: VictoryKindId; active: boolean; onlyFor?: "you" | "opponent"; you: VictoryStanding; opponent: VictoryStanding }[];
  civil: {
    electionsLeft: number;
    projected: "you" | "opponent" | null;
    /** Hospitaller Chapel's owner: wins Civil Victory at the end of the final election. */
    chapel: "you" | "opponent" | null;
  };
};

/** Ideological symbol copies: shared (policies, active decrees) and each seat's private ones. */
export type SymbolsView = {
  shared: Record<SymbolId, number>;
  you: Record<SymbolId, number>;
  opponent: Record<SymbolId, number>;
};

/** Display order for the Legacy Victories (Ian, 2026-11-16). The engine's own order is unchanged. */
export const LEGACY_VICTORY_ORDER: readonly ExpansionVictoryId[] = ["cultural", "diplomatic", "military", "popularity", "ideological"];

export type TableModel = {
  /** Symbol copies for the Ideological tally (null during setup). */
  symbols: SymbolsView | null;
  /** How close each player is to each victory (null during setup). */
  race: RaceView | null;
  districtOrder: DistrictId[];
  policies: Record<DistrictId, PolicyIdValue | null>;
  /** Who would win each district if the election were tallied now (influence, then Divine Inquisitors over Diet of Saints, then Civil Service). */
  districtLeader: Record<DistrictId, "you" | "opponent" | null>;
  /** A District Governor protects the district's policy from proposals. */
  policyFrozen: Record<DistrictId, boolean>;
  /** West "support remains at zero": the event's name per district (null when support counts normally). */
  supportZeroedBy: Record<DistrictId, string | null>;
  /** Whose network is enabled in each district (Consultative Office, Planet Next, East events). */
  networkEnabled: Record<DistrictId, { you: boolean; opponent: boolean }>;
  you: TablePlayerView;
  opponent: TablePlayerView;
  activePlayer: PlayerId;
  phase: PhaseStep;
  senate: CardInstance[];
  senateVotes: number;
  senateVotesNeeded: number;
  decrees: DecreeView[];
  market: CardInstance[];
  availableMonuments: CardInstance[];
  /** Cards tucked under each available monument (Fund a monument), by its instance id. */
  monumentFunding: Record<string, CardInstance[]>;
  deckCount: number;
  electionsOut: number;
  /** General Elections revealed during the election under way (0 when none is). */
  electionsOngoing: number;
  electionActive: boolean;
  /** Electors at stake per district (civil cards in play), during an election. */
  electors: Record<DistrictId, number> | null;
  expansion: ExpansionView | null;
};

export function tableModel(state: GameState, viewer: PlayerId): TableModel {
  const opponentId = otherPlayer(viewer);
  const inPlay = state.phase !== "setup";
  const tally = state.phase === "setup" || state.firstPlayer === null ? null : tallyElection(state);
  const electorates: [number, number] = tally ? tally.electorates : [0, 0];
  const districtLeader = Object.fromEntries(
    DISTRICTS.map((district) => {
      const winner = tally?.districts[district]?.winner ?? null;
      return [district, winner === null ? null : winner === viewer ? "you" : "opponent"];
    }),
  ) as Record<DistrictId, "you" | "opponent" | null>;
  const side = (player: PlayerId): "you" | "opponent" => (player === viewer ? "you" : "opponent");
  let race: RaceView | null = null;
  if (tally) {
    const raw = victoryRace(state);
    race = {
      rows: raw.rows.map((row) => ({
        kind: row.kind,
        active: row.active,
        ...(row.onlyFor === undefined ? {} : { onlyFor: side(row.onlyFor) }),
        you: row.standing[viewer],
        opponent: row.standing[opponentId],
      })),
      civil: {
        electionsLeft: raw.civil.electionsLeft,
        projected: raw.civil.projected === null ? null : side(raw.civil.projected),
        chapel: raw.civil.chapel === null ? null : side(raw.civil.chapel),
      },
    };
  }
  return {
    race,
    symbols: tally
      ? { shared: sharedSymbols(state), you: privateSymbols(state, viewer), opponent: privateSymbols(state, opponentId) }
      : null,
    districtOrder: state.districtOrder,
    districtLeader,
    policies: state.policy,
    policyFrozen: Object.fromEntries(DISTRICTS.map((district) => [district, policyFrozen(state, district)])) as Record<
      DistrictId,
      boolean
    >,
    supportZeroedBy: Object.fromEntries(DISTRICTS.map((district) => [district, supportZeroedBy(state, district)])) as Record<
      DistrictId,
      string | null
    >,
    networkEnabled: (() => {
      const yours = new Set(networkDistricts(state, viewer));
      const theirs = new Set(networkDistricts(state, opponentId));
      return Object.fromEntries(
        DISTRICTS.map((district) => [district, { you: yours.has(district), opponent: theirs.has(district) }]),
      ) as Record<DistrictId, { you: boolean; opponent: boolean }>;
    })(),
    you: playerView(state, viewer, true, electorates[viewer]),
    opponent: playerView(state, opponentId, false, electorates[opponentId]),
    activePlayer: state.activePlayer,
    phase: phaseStep(state),
    senate: state.senate,
    senateVotes: senateTotalVotes(state),
    senateVotesNeeded: senateVotesNeeded(state),
    // The side each decree shows now: a North event ("Flip over Pax <decree>") turns it over.
    decrees: state.decrees.map((decree) => {
      const active = decreeShowsActive(state, decree);
      return {
        id: decree.id,
        active,
        youMeet: inPlay && active && meetsDecree(state, viewer, decree.id),
        theyMeet: inPlay && active && meetsDecree(state, opponentId, decree.id),
      };
    }),
    market: state.market,
    availableMonuments: state.availableMonuments,
    monumentFunding: state.funding ?? {},
    deckCount: state.deck.length,
    electionsOut: state.electionsOut.length,
    electionsOngoing: state.election.active ? state.election.generalElections : 0,
    electionActive: state.election.active,
    electors: state.election.active
      ? (Object.fromEntries(
          DISTRICTS.map((district) => [district, civilElectorsInDistrict(state, district)]),
        ) as Record<DistrictId, number>)
      : null,
    expansion: expansionView(state, viewer),
  };
}

function expansionView(state: GameState, viewer: PlayerId): ExpansionView | null {
  const x = state.expansion;
  if (!x) return null;
  const opponent = otherPlayer(viewer);
  return {
    rows: marketRows(state),
    eventCosts: Object.fromEntries(
      state.market.filter((card) => isEventId(card.cardId)).map((card) => [card.instanceId, eventCost(state, card.instanceId)]),
    ),
    inEffect: x.commonArea.map((played) => ({
      card: played.card,
      owner: played.owner === null ? "all" : played.owner === viewer ? "you" : "opponent",
    })),
    relations: WORLD_POWERS.map((power) => ({ power, you: x.relations[viewer][power], opponent: x.relations[opponent][power] })),
    victories: [...VICTORY_CARDS]
      .sort((a, b) => LEGACY_VICTORY_ORDER.indexOf(a.id) - LEGACY_VICTORY_ORDER.indexOf(b.id))
      .map((card) => ({ id: card.id, active: x.activeVictories.includes(card.id) })),
    eventDeck: x.eventDeck.length,
  };
}

function phaseStep(state: GameState): PhaseStep {
  switch (state.phase) {
    case "setup":
      return "setup";
    case "action":
      return "action";
    case "politics":
      return "politics";
    case "income":
      return "income";
    case "decreeChoice":
      return "decree";
    default:
      return "over";
  }
}

function playerView(state: GameState, player: PlayerId, isYou: boolean, electorates: number): TablePlayerView {
  const seat = state.players[player];
  const partyId = isYou ? (seat.partyId ?? state.setup?.chosenParty[player] ?? null) : seat.partyId;
  return {
    id: player,
    hand: isYou ? seat.hand.map((card) => ({ ...card, faceUp: true })) : seat.hand,
    revealedIds: isYou ? seat.hand.filter((card) => card.faceUp).map((card) => card.instanceId) : [],
    tableau: seat.tableau,
    support: Object.fromEntries(
      DISTRICTS.map((district) => [district, seat.support[district].length]),
    ) as Record<DistrictId, number>,
    supportCards: seat.support,
    influence: Object.fromEntries(
      DISTRICTS.map((district) => [district, playerDistrictInfluence(state, player, district)]),
    ) as Record<DistrictId, DistrictInfluence>,
    network: seat.network.map((card) => ({ ...card, faceUp: true })),
    partyId,
    monuments: seat.monuments.map((card) => card.cardId),
    partisans: seat.partisans,
    electionWins: seat.electionWins,
    incumbent: (state.election.lastWinner ?? state.firstPlayer) === player,
    electorates,
    lords: lordsSymbols(state, player),
  };
}
