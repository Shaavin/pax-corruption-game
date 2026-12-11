"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { captureCards } from "./card-motion";
import { getSettings } from "./settings";
import { APP_BUILD, copyText } from "./share";
import type { TableMenuItem } from "./Table";
import { ChoiceOverlay } from "./ChoiceOverlay";
import { DecreeChoice } from "./DecreeChoice";
import { TableMoment, useTableMoments } from "./TableMoment";
import { GameOverOverlay } from "./GameOverOverlay";
import { VictoryStory } from "./VictoryStory";
import { PassDeviceGate } from "./PassDeviceGate";
import { playerLabel, PlayerNamesContext } from "./players";
import { NO_NAMES, type PlayerNames } from "@/lib/game/names";
import { handLimit } from "@/lib/game/abilities";
import { aiPersona, tyEvaluatorLoaded, type AiOpponent } from "@/lib/game/ai";
import { loadTy, thinkAiAction } from "./ty";
import { createSeededRng, randomUint32 } from "@/lib/game/rng";
import { ReportDialog } from "./ReportDialog";
import { saveGame } from "./saved-game";
import { flushFinishedGames, reportFinishedGame } from "./finished-games";
import { SetupOverlay } from "./SetupOverlay";
import { type ActionCardSpec } from "./ActionCards";
import { BuyEventDialog } from "./BuyEventDialog";
import { PolicyChooser } from "./PolicyChooser";
import type { MoveStage } from "@/lib/tutorial/lesson";
import { getEvent, isEventId } from "@/lib/cards/expansion";
import { Table, type DockBanner, type ExtraAction } from "./Table";
import { tableModel } from "./table-model";
import { getCard } from "@/lib/cards/catalog";
import { CardKind, SYMBOL_NAME, type DistrictId, type PolicyIdValue } from "@/lib/cards/schema";
import {
  alliancesInPlay,
  ARCHITECTURE_WILD,
  constructIssue,
  monumentCost,
  eastTakeTargets,
  playableFreeActions,
  freeActionSources,
  handLikeCards,
  networkDistricts,
  playableNetworkActions,
  type FreeActionAction,
  convincedSenators,
  convincedVotes,
  canUndo,
  currentActor,
  declarableVictories,
  inactiveDecrees,
  legalActions,
  otherPlayer,
  Phase,
  playTargetDistrict,
  policyFrozen,
  policyTargets,
  proposalDistricts,
  revealProblem,
  printedDistrict,
  recruitBlockReason,
  constructBlockReason,
  revealPasses,
  newReplay,
  RECRUIT_COST,
  replayRecord,
  SetupStep,
  stepReplay,
  toRecord,
  encodeShareCode,
  undoReplay,
  handCardBlockReason,
  victoryPassage,
  victoryRace,
  VictoryKind,
  type Action,
  type GameEvent,
  type GameModeId,
  type GameRecord,
  type GameState,
  type PlayerId,
  type Replay,
  type Victory,
} from "@/lib/game";

type Session = {
  /** Seed + every action so far; rebuilt by replay for undo and resume. */
  replay: Replay;
  /** Events since the current player's turn began, for the pass-device hint. */
  lastEvents: GameEvent[];
};

const DISTRICT_NAME: Record<DistrictId, string> = {
  dragonara: "Dragonara",
  horsard: "Horsard",
  shavvinne: "Shavvinne",
  smarbbit: "Smarbbit",
};

type SpendKind = "recruit" | "construct" | "propose" | "foreign" | "century" | "eastTake" | "network";

const FREE_LABEL: Record<FreeActionAction["ability"], (name: string, district: DistrictId | null) => string> = {
  kybernetik: () => "Kybernetik: draw to limit",
  foreignInc: (_name, district) => `Foreign Inc.: seat a ${district ? DISTRICT_NAME[district] : ""} card`,
  centuryInc: () => "Century Inc.: replace an alliance",
  architectureInc: () => "Architecture Inc.: build with 4",
  rebelInc: () => "Rebel Inc.: recruit",
  capitolInc: () => "Capitol Inc.: propose",
  intelNetwork: () => "Intel Network: inspect deck",
  eastTake: (name, district) => `${name}: take a ${district ? DISTRICT_NAME[district] : ""} Market card`,
};

type PolicyTarget = { district: DistrictId; policyId: PolicyIdValue | null };

// Moving a card into the network is a click on the network box (like playing to a district).
const BACK_TO_HAND_TITLE = "Take it back into your hand: it counts toward your hand limit again";

const START_OF_TURN = new Set<Action["type"]>([
  "playCivil",
  "playAlliance",
  "playConspiracy",
  "recruit",
  "construct",
  "endAction",
]);


/**
 * A game run somewhere else, shown for one seat: online play (the server owns the game) or
 * a tutorial lesson (the lesson runner owns it). The optional fields are for lessons.
 */
export type RemoteGame = {
  seat: PlayerId;
  /** This seat's redacted view, from the server. */
  state: GameState;
  history: GameEvent[];
  settings: { mode: GameModeId; expansion: boolean; foreignInfluence: boolean };
  canUndo: boolean;
  send: (action: Action) => void;
  undo: () => void;
  /** Shown in the turn dock while it is the other player's move. */
  waitingText: string;
  names?: PlayerNames;
  /** Game over: start or join a rematch. */
  rematch?: { label: string; note?: string; onClick: () => void } | null;
  /** Extra menu entries (rejoin link, turn alerts). A returned string is shown as a note. */
  menu?: TableMenuItem[];
  /** Only these moves light up (a lesson step asks for one move). Others stay hidden or dim. */
  allow?: (action: Action) => boolean;
  /** Why a card the rules allow can't be chosen now (shown when it's tapped). */
  blockedHint?: string;
  /** Replaces the "Online" label in the top bar. */
  label?: string;
  /** Where Menu / Leave game goes. */
  menuHref?: string;
  /** Offer the "How to play" tour (default true). */
  showTour?: boolean;
  /** The driver shows its own end screen. */
  hideGameOver?: boolean;
  /** Phone layout: hold this half of the table on screen. */
  view?: "districts" | "table" | null;
  /** Show every hand card in full color, none greyed out (a lesson note is showing the hand off). */
  showHand?: boolean;
  /** Where the player is in a move that takes several clicks (a lesson's note follows along). */
  onStage?: (stage: MoveStage) => void;
  /** A table moment (parties revealed, an election) is playing: a lesson holds its end screen until it's over. */
  onMoment?: (playing: boolean) => void;
  /** The computer opponent's portrait (a lesson's cast member). */
  opponentPortrait?: string;
};

type LocalProps = { remote?: undefined };
type HotseatSessionProps =
  | (LocalProps & {
      seed: number;
      mode?: GameModeId;
      expansion?: boolean;
      foreignInfluence?: boolean;
      names?: PlayerNames;
      /** Play against the computer in this seat. */
      ai?: AiOpponent;
      record?: undefined;
    })
  /** Resume a saved game. The caller has already checked that it replays. */
  | (LocalProps & { record: GameRecord; seed?: undefined; mode?: undefined; expansion?: undefined; foreignInfluence?: undefined; names?: undefined; ai?: undefined })
  /** Online: render one seat of a server-run game. */
  | { remote: RemoteGame; record?: undefined; seed?: undefined; mode?: undefined; expansion?: undefined; foreignInfluence?: undefined; names?: undefined; ai?: undefined };

export function HotseatSession(props: HotseatSessionProps) {
  const remote = props.remote ?? null;
  const [localSession, setSession] = useState<Session | null>(() =>
    props.remote
      ? null
      : {
          replay: props.record
            ? replayRecord(props.record)
            : newReplay(props.seed, { mode: props.mode, expansion: props.expansion, foreignInfluence: props.foreignInfluence }),
          lastEvents: [],
        },
  );
  const [localNames] = useState<PlayerNames>(() => props.record?.names ?? props.names ?? NO_NAMES);
  const names = remote ? (remote.names ?? NO_NAMES) : localNames;
  /** Against the computer: it holds this seat, and you keep the other one (no handoffs). */
  const [localAi] = useState<AiOpponent | null>(() => props.record?.ai ?? props.ai ?? null);
  const ai = remote ? null : localAi;
  const [aiRng] = useState(() => createSeededRng(randomUint32()));
  const [localSeated, setSeated] = useState<PlayerId | null>(null);
  /** Hotseat: how many moves each seat had seen when it last held the device. */
  const [lastSeen, setLastSeen] = useState<Partial<Record<PlayerId, number>>>({});
  /**
   * Hotseat: the other player's moves, replayed one at a time after the handoff. `states[0]` is
   * the position after the game's first `base` moves.
   */
  const [playback, setPlayback] = useState<{ states: GameState[]; actions: Action[]; index: number; base: number } | null>(null);
  const replaying = playback !== null;
  const seated = remote ? remote.seat : ai ? otherPlayer(ai.seat) : localSeated;
  const [selectedHandIds, setSelectedHandIds] = useState<string[]>([]);
  const [spendKind, setSpendKind] = useState<SpendKind | null>(null);
  const [proposeTarget, setProposeTarget] = useState<PolicyTarget | null>(null);
  /** Free-action source driving the current mode (Rebel, Architecture, Capitol, Foreign, Century). */
  const [via, setVia] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  /** Expansion: the event being bought (income). */
  const [buying, setBuying] = useState<string | null>(null);
  const [choosingPolicy, setChoosingPolicy] = useState(false);
  /** The victory whose story has been told (then the results show). */
  const [storySeen, setStorySeen] = useState<string | null>(null);
  const closeReport = useCallback(() => setReportOpen(false), []);

  // In local games `session` is always set; online games never touch it.
  const session = localSession!;
  const state = remote ? remote.state : session.replay.state;
  const settings = remote
    ? remote.settings
    : { mode: session.replay.mode, expansion: session.replay.expansion, foreignInfluence: session.replay.foreignInfluence };
  const remoteHistory = remote?.history;
  const history = useMemo(
    () => remoteHistory ?? localSession!.replay.steps.flatMap((step) => step.events),
    [remoteHistory, localSession],
  );
  const actor = currentActor(state);
  // Which game's victory this is (online views hide the seed, so the game's length tells rematches apart).
  const victoryKey = state.victory ? `${state.seed}:${history.length}:${state.victory.kind}:${state.victory.player}` : null;
  // Online and against the computer, this device is one seat: nothing to hide behind a pass-device screen.
  const veiled = !remote && !ai && seated !== null && seated !== actor && !state.victory;
  const waitingFirstSeat = seated === null;
  const myMove = remote ? actor === remote.seat : ai ? actor !== ai.seat : true;
  const viewer: PlayerId = seated ?? 0;
  // During a replay the table shows the replayed position; everything else uses the real one.
  const shownState = playback ? playback.states[playback.index]! : state;
  const model = useMemo(() => tableModel(shownState, viewer), [shownState, viewer]);
  // The events behind the position on screen (a replay shows an earlier one).
  const shownHistory = useMemo(
    () => (playback ? session.replay.steps.slice(0, playback.base + playback.index).flatMap((step) => step.events) : history),
    [playback, session, history],
  );
  // The parties revealed, or an election opening or being counted: the table holds still (no
  // computer move, no replay step, no setup or decree choice, no victory) until its moment has played.
  const { moment, done: momentDone, showMissed } = useTableMoments(shownHistory, shownState);
  const momentBusy = moment !== null;
  // A computer opponent with something to say at turning points (Time Traveller Ty).
  const momentVoice = useMemo(() => {
    const persona = ai ? aiPersona(ai.level) : null;
    return ai && persona?.voice ? { seat: ai.seat, name: persona.name, portrait: persona.portrait, color: persona.color, lines: persona.voice } : undefined;
  }, [ai]);
  const inSetup = state.phase === Phase.Setup;
  const allow = remote?.allow;
  const legal = useMemo(() => {
    if (veiled || waitingFirstSeat) return [];
    const all = legalActions(state, viewer);
    return allow ? all.filter(allow) : all;
  }, [state, veiled, waitingFirstSeat, viewer, allow]);
  /** A lesson limits the moves on offer: buttons and action cards for other moves stay hidden. */
  const offered = (type: Action["type"]) => !allow || legal.some((action) => action.type === type);

  function resetSelection() {
    setBuying(null);
    setChoosingPolicy(false);
    setSelectedHandIds([]);
    setSpendKind(null);
    setProposeTarget(null);
    setVia(null);
  }

  // Finished games that couldn't be sent earlier (offline) go now.
  useEffect(() => {
    void flushFinishedGames();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setSelectedHandIds([]);
      setSpendKind(null);
      setProposeTarget(null);
      setVia(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function commit(replay: Replay, lastEvents: GameEvent[]) {
    if (remote) return;
    resetSelection();
    setSession({ replay, lastEvents });
    if (seated !== null) setLastSeen((seen) => ({ ...seen, [seated]: replay.steps.length }));
    if (replay.steps.length > 0) saveGame(replay, names, ai ?? undefined);
    if (replay.state.victory && !session.replay.state.victory) reportFinishedGame(toRecord(replay, APP_BUILD, names, ai ?? undefined));
  }

  function dispatch(action: Action) {
    if (remote) {
      resetSelection();
      remote.send(action);
      return;
    }
    const replay = stepReplay(session.replay, action);
    const events = replay.steps.at(-1)!.events;
    captureCards(action.player);
    commit(replay, START_OF_TURN.has(action.type) ? events : [...session.lastEvents, ...events]);
  }

  /**
   * Hotseat handoff: seat `next`, then replay the moves made since they last held the
   * device (the other player's turn), one at a time, so they can see what changed.
   * Uses the final history, so moves the other player undid never show.
   */
  function takeSeat(next: PlayerId) {
    setSeated(next);
    const from = lastSeen[next];
    const total = session.replay.steps.length;
    setLastSeen((seen) => ({ ...seen, [next]: total }));
    if (from === undefined || from >= total) return;
    // The parties were revealed on the other player's setup move, which no replay shows.
    const revealed = session.replay.steps.slice(from).flatMap((step) => step.events.filter((event) => event.type === "partiesRevealed"));
    if (revealed.length) showMissed(revealed, session.replay.state);
    if (!getSettings().replay) return;
    const record = toRecord(session.replay);
    let step = replayRecord({ ...record, actions: record.actions.slice(0, from) });
    let states = [step.state];
    let actions: Action[] = [];
    for (const action of record.actions.slice(from)) {
      step = stepReplay(step, action);
      states.push(step.state);
      actions.push(action);
    }
    // Setup choices are private picks: start the replay once the game is under way.
    const start = states.findIndex((entry) => entry.phase !== Phase.Setup);
    if (start < 0) return;
    states = states.slice(start);
    actions = actions.slice(start);
    if (actions.length === 0) return;
    setPlayback({ states, actions, index: 0, base: from + start });
  }

  // Advance the replay: quiet steps (ending a step) go fast, moves get time to be seen.
  useEffect(() => {
    if (!playback || momentBusy) return;
    if (playback.index >= playback.actions.length) {
      const done = window.setTimeout(() => setPlayback(null), 400);
      return () => window.clearTimeout(done);
    }
    const action = playback.actions[playback.index]!;
    const quiet = action.type === "endAction" || action.type === "endPolitics" || action.type === "passIncome";
    const timer = window.setTimeout(
      () => {
        captureCards(action.player);
        setPlayback((current) => current && { ...current, index: current.index + 1 });
      },
      (playback.index === 0 ? 700 : quiet ? 250 : 950) * (getSettings().motion === "fast" ? 0.6 : 1),
    );
    return () => window.clearTimeout(timer);
  }, [playback, momentBusy]);

  // The computer's turn: pick a move (in a worker: Ty's search takes a few seconds on a phone), at
  // least a beat after its last one (so its plays can be followed), and make it. Ty waits for its
  // trained evaluator (fetched once; without it, it plays as Hard).
  const [tyReady, setTyReady] = useState(() => ai?.level !== "ty" || tyEvaluatorLoaded());
  useEffect(() => {
    if (tyReady) return;
    let live = true;
    void loadTy().then(() => {
      if (live) setTyReady(true);
    });
    return () => {
      live = false;
    };
  }, [tyReady]);
  const aiTurn = Boolean(ai && !state.victory && actor === ai.seat && !replaying && !momentBusy && tyReady);
  const dispatchRef = useRef(dispatch);
  useEffect(() => {
    dispatchRef.current = dispatch;
  });
  useEffect(() => {
    if (!ai || !aiTurn) return;
    const started = performance.now();
    const thinking = thinkAiAction(session.replay.state, ai.seat, ai.level, aiRng);
    let live = true;
    let timer: number | undefined;
    void thinking.move.then((action) => {
      if (!live || !action) return;
      const quiet = action.type === "endAction" || action.type === "endPolitics" || action.type === "passIncome";
      const pace = getSettings().motion === "fast" ? 0.6 : 1;
      const beat = (quiet ? 350 : 950) * pace - (performance.now() - started);
      timer = window.setTimeout(() => dispatchRef.current(action), Math.max(0, beat));
    });
    return () => {
      live = false;
      thinking.cancel();
      window.clearTimeout(timer);
    };
  }, [ai, aiTurn, session, aiRng]);

  const undoAvailable = remote
    ? remote.canUndo && actor === viewer
    : canUndo(session.replay) && !veiled && !waitingFirstSeat && actor === viewer && !replaying;

  function undo() {
    if (remote) {
      resetSelection();
      remote.undo();
      return;
    }
    if (!canUndo(session.replay)) return;
    captureCards(viewer);
    commit(undoReplay(session.replay), []);
  }

  useEffect(() => {
    if (!undoAvailable) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "z") {
        event.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Cards usable "as if in hand": hand, set-aside zones, and (State Enterprise) Market civils.
  const pool = useMemo(() => handLikeCards(state, viewer, { market: true }), [state, viewer]);
  const revealPool = useMemo(() => handLikeCards(state, viewer, { market: false }), [state, viewer]);
  const inPolitics = state.phase === Phase.Politics;
  const inAction = state.phase === Phase.Action;
  const choice = state.pending[0] ?? null;

  const playableHandIds = useMemo(() => {
    const ids = new Set<string>();
    for (const action of legal) {
      if (
        action.type === "playCivil" ||
        action.type === "playAlliance" ||
        action.type === "playConspiracy" ||
        action.type === "influenceSenate" ||
        action.type === "fromNetwork"
      ) {
        ids.add("instanceId" in action ? action.instanceId : action.instanceIds[0]!);
      }
    }
    return ids;
  }, [legal]);

  const freeOptions = useMemo(
    () => (inAction ? playableFreeActions(state, viewer).filter((action) => !allow || allow(action)) : []),
    [state, viewer, inAction, allow],
  );
  const freeSources = useMemo(
    () =>
      freeActionSources(state, viewer).filter((source) =>
        freeOptions.some((option) => option.source === source.source && option.ability === source.ability),
      ),
    [state, viewer, freeOptions],
  );

  // --- Spending (recruit / construct, also via Rebel Inc. / Architecture Inc.) ---------
  // A monument costs 5 cards of its district, less 1 per card funding it; Architecture Inc.
  // counts Shavvinne cards as any district's.
  const constructWild = spendKind === "construct" && via ? ARCHITECTURE_WILD : undefined;
  const constructPlan = useMemo(
    () => (spendKind === "construct" ? constructOptions(state, viewer, pool, selectedHandIds, constructWild) : null),
    [spendKind, state, viewer, pool, selectedHandIds, constructWild],
  );
  const spendCost = spendKind === "recruit" ? RECRUIT_COST : constructPlan ? constructPlan.most : 0;
  const selectedDistrict = districtOfSelection(pool, selectedHandIds);
  const spendReady =
    spendKind === "recruit"
      ? selectedHandIds.length === spendCost && selectedDistrict !== null
      : spendKind === "construct" && (constructPlan?.claimable.size ?? 0) > 0;

  // --- Propose Policy (also via Capitol Inc.) ----------------------------------------
  const revealedCardIds = selectedHandIds
    .map((id) => revealPool.find((card) => card.instanceId === id)?.cardId)
    .filter((id): id is string => Boolean(id));
  const proposing = spendKind === "propose";
  const revealIssue = proposing && revealedCardIds.length > 0 ? revealProblem(state, revealedCardIds) : null;
  const revealPassing = proposing && !revealIssue && revealPasses(state, revealedCardIds);
  const convinced = proposing ? new Set(convincedSenators(state, revealedCardIds)) : undefined;
  const revealVotes = proposing ? convincedVotes(state, revealedCardIds) : null;
  const wholeHandPasses = revealPasses(state, revealPool.map((card) => card.cardId));

  const foreignSource = spendKind === "foreign" ? freeSources.find((source) => source.source === via) : undefined;
  // Hand cards that may go into the network now (the turn's free action; any number at once).
  const networkInIds = useMemo(
    () =>
      new Set(
        (inAction ? playableNetworkActions(state, viewer) : [])
          .filter((action) => action.type === "toNetwork" && (!allow || allow(action)))
          .flatMap((action) => action.instanceIds),
      ),
    [state, viewer, inAction, allow],
  );

  const selectableHandIds = useMemo(() => {
    if (spendKind === "recruit") return spendSelectable(pool, selectedHandIds, spendCost);
    if (spendKind === "construct") return constructPlan?.selectable ?? new Set<string>();
    if (spendKind === "propose") {
      return proposeTarget ? new Set(selectedHandIds) : new Set(revealPool.map((card) => card.instanceId));
    }
    if (spendKind === "foreign" && foreignSource) {
      return new Set(
        revealPool
          .filter((card) => printedDistrictOrNull(card.cardId) === foreignSource.district)
          .map((card) => card.instanceId),
      );
    }
    if (spendKind === "century") {
      return new Set(revealPool.filter((card) => getCard(card.cardId).kind === CardKind.Alliance).map((card) => card.instanceId));
    }
    if (spendKind === "network") return networkInIds;
    if (inPolitics || inAction || state.phase === Phase.Income) return playableHandIds;
    return new Set<string>();
  }, [spendKind, pool, revealPool, selectedHandIds, spendCost, constructPlan, proposeTarget, foreignSource, networkInIds, inPolitics, inAction, state.phase, playableHandIds]);

  const selectedCard = selectedHandIds.length === 1 ? pool.find((card) => card.instanceId === selectedHandIds[0]) : undefined;
  const playDistrict =
    !spendKind && inAction && selectedCard && playableHandIds.has(selectedCard.instanceId)
      ? playTargetDistrict(state, viewer, selectedCard.instanceId)
      : null;
  const targetLabel =
    selectedCard && getCard(selectedCard.cardId).kind === CardKind.Conspiracy ? "Wipe this district" : "Play here";

  const claimableMonumentIds = constructPlan?.claimable ?? NO_IDS;

  // Market cards you can act on: take at income, or (State Enterprise) use as if in hand.
  const eastSource = spendKind === "eastTake" ? freeSources.find((source) => source.source === via) : undefined;
  const marketIds = useMemo(() => {
    const ids = new Set<string>();
    if (spendKind === "eastTake") {
      for (const id of eastTakeTargets(state, viewer, eastSource?.district ?? null)) ids.add(id);
      return ids;
    }
    for (const action of legal) {
      if (action.type === "takeMarket") ids.add(action.instanceId);
    }
    if (inAction && !choice) {
      for (const card of state.market) {
        if (pool.some((entry) => entry.instanceId === card.instanceId)) {
          if (spendKind ? selectableHandIds.has(card.instanceId) : playableHandIds.has(card.instanceId)) {
            ids.add(card.instanceId);
          }
        }
      }
    }
    return ids;
  }, [legal, inAction, choice, state, viewer, eastSource, pool, spendKind, selectableHandIds, playableHandIds]);

  const buyableEventIds = useMemo(
    () => new Set(legal.flatMap((action) => (action.type === "buyEvent" ? [action.instanceId] : []))),
    [legal],
  );

  const canEndAction = legal.some((action) => action.type === "endAction");
  const recruitReason = recruitBlockReason(state, viewer);
  const constructReason = constructBlockReason(state, viewer);
  const declarable = inPolitics
    ? declarableVictories(state, viewer).filter(
        (victory) => !allow || allow({ type: "declareVictory", player: viewer, victory }),
      )
    : [];
  const seatArmed = inPolitics && !spendKind && selectedCard !== undefined && !state.market.includes(selectedCard);
  const networkFor = selectedCard
    ? playableNetworkActions(state, viewer).filter((action) => action.instanceIds[0] === selectedCard.instanceId)
    : [];
  function addToNetwork(instanceIds: string[]) {
    dispatch({ type: "toNetwork", player: viewer, instanceIds });
  }
  const backToHand = networkFor.filter((action) => action.type === "fromNetwork");

  function startMode(kind: SpendKind, source: string | null = null) {
    setSpendKind(kind);
    setVia(source);
    setSelectedHandIds([]);
    setProposeTarget(null);
  }

  /** The proposal (or Capitol Inc.'s free one) that changes `target`, discarding `discardId`. */
  function proposalAction(target: PolicyTarget, discardId: string | null): Action {
    const proposal = { revealIds: selectedHandIds, discardId, district: target.district, policyId: target.policyId };
    return via
      ? { type: "freeAction", player: viewer, source: via, ability: "capitolInc", ...proposal }
      : { type: "proposePolicy", player: viewer, ...proposal };
  }

  function selectCard(instanceId: string) {
    if (spendKind === "propose") {
      if (proposeTarget) {
        if (!selectedHandIds.includes(instanceId)) return;
        dispatch(proposalAction(proposeTarget, instanceId));
        return;
      }
      setSelectedHandIds((current) =>
        current.includes(instanceId) ? current.filter((id) => id !== instanceId) : [...current, instanceId],
      );
      return;
    }
    if (spendKind === "foreign" && via) {
      dispatch({ type: "freeAction", player: viewer, source: via, ability: "foreignInc", instanceId });
      return;
    }
    if (spendKind === "century") {
      setSelectedHandIds([instanceId]);
      return;
    }
    if (spendKind === "network") {
      setSelectedHandIds((current) =>
        current.includes(instanceId) ? current.filter((id) => id !== instanceId) : [...current, instanceId],
      );
      return;
    }
    if (spendKind === "construct") {
      setSelectedHandIds((current) =>
        current.includes(instanceId)
          ? current.filter((id) => id !== instanceId)
          : constructPlan?.selectable.has(instanceId)
            ? [...current, instanceId]
            : constructOptions(state, viewer, pool, [], constructWild).selectable.has(instanceId)
              ? [instanceId]
              : current,
      );
      return;
    }
    if (spendKind) {
      setSelectedHandIds((current) => toggleSpend(pool, current, instanceId, spendCost));
      return;
    }
    setSelectedHandIds((current) => (current.length === 1 && current[0] === instanceId ? [] : [instanceId]));
  }

  // --- Special actions as cards beside the hand (main actions, free actions, politics) ---
  function runFreeSource(source: (typeof freeSources)[number]) {
    switch (source.ability) {
      case "kybernetik":
      case "intelNetwork":
        dispatch({ type: "freeAction", player: viewer, source: source.source, ability: source.ability });
        return;
      case "foreignInc":
        startMode("foreign", source.source);
        return;
      case "centuryInc":
        startMode("century", source.source);
        return;
      case "architectureInc":
        startMode("construct", source.source);
        return;
      case "rebelInc":
        startMode("recruit", source.source);
        return;
      case "capitolInc":
        startMode("propose", source.source);
        return;
      case "eastTake":
        startMode("eastTake", source.source);
        return;
    }
  }
  /** Toggle a mode from its card: a second tap cancels, another card switches. */
  function modeCard(kind: SpendKind, source: string | null, start: () => void) {
    return () => (spendKind === kind && via === source ? resetSelection() : (resetSelection(), start()));
  }
  const actionCards: ActionCardSpec[] = [];
  if (inAction && !state.turn.mainActionDone && (offered("recruit") || (spendKind === "recruit" && !via))) {
    actionCards.push({
      id: "recruit",
      kind: "recruit",
      title: "Recruit partisans",
      detail: "Discard 3 cards of one district: +1 partisan",
      blockedReason: spendKind === "recruit" && !via ? null : recruitReason,
      active: spendKind === "recruit" && !via,
      onClick: modeCard("recruit", null, () => startMode("recruit")),
    });
  }
  if (inAction && !state.turn.mainActionDone && (offered("construct") || (spendKind === "construct" && !via))) {
    actionCards.push({
      id: "construct",
      kind: "construct",
      title: "Build monument",
      detail: "Discard 5 cards of a monument's district to build it (1 fewer per card funding it)",
      blockedReason: spendKind === "construct" && !via ? null : constructReason,
      active: spendKind === "construct" && !via,
      onClick: modeCard("construct", null, () => startMode("construct")),
    });
  }
  // The network's free action: one move per turn, any number of cards. Once this turn's free action
  // is taken (this one or another), the card stays dimmed and says why; it's back next turn.
  const myNetworks = inAction && state.activePlayer === viewer && (!allow || offered("toNetwork")) ? networkDistricts(state, viewer) : [];
  if (myNetworks.length > 0 || spendKind === "network") {
    const fits = state.players[viewer].hand.some((card) => {
      const district = printedDistrictOrNull(card.cardId);
      return district !== null && myNetworks.includes(district);
    });
    actionCards.push({
      id: "network",
      kind: "network",
      title: "Network",
      detail: "Move any number of cards from your hand into your network, from every district it's enabled in: +2 influence each, outside your hand limit. Once per turn",
      blockedReason:
        spendKind === "network" || networkInIds.size > 0
          ? null
          : state.turn.freeActionsUsed.length > 0
            ? "you've already taken this turn's free action"
            : !fits
              ? `no card in your hand can go in (enabled: ${myNetworks.map((district) => DISTRICT_NAME[district]).join(", ")})`
              : "adding to your network now would leave you no main action",
      active: spendKind === "network",
      onClick: modeCard("network", null, () => startMode("network")),
    });
  }
  if (inAction) {
    for (const source of freeSources) {
      const def = isEventId(source.cardId) ? getEvent(source.cardId) : getCard(source.cardId);
      const startsMode = !["kybernetik", "intelNetwork"].includes(source.ability);
      const mode: SpendKind | null =
        source.ability === "architectureInc"
          ? "construct"
          : source.ability === "rebelInc"
            ? "recruit"
            : source.ability === "capitolInc"
              ? "propose"
              : source.ability === "foreignInc"
                ? "foreign"
                : source.ability === "centuryInc"
                  ? "century"
                  : source.ability === "eastTake"
                    ? "eastTake"
                    : null;
      actionCards.push({
        id: `free-${source.source}-${source.ability}`,
        kind: "free",
        title: def.name,
        detail: `${FREE_LABEL[source.ability](def.name, source.district)} · once this turn`,
        art: def.art,
        peek: { name: def.name, art: def.art, cardId: source.cardId },
        active: mode !== null && spendKind === mode && via === source.source,
        onClick: startsMode && mode ? modeCard(mode, source.source, () => runFreeSource(source)) : () => runFreeSource(source),
      });
    }
  }
  if (inPolitics && (offered("proposePolicy") || (spendKind === "propose" && !via))) {
    actionCards.push({
      id: "propose",
      kind: "propose",
      title: "Propose policy",
      detail: "Reveal cards that convince more than half of the Senate, then change a district's policy",
      blockedReason: wholeHandPasses || (spendKind === "propose" && !via) ? null : "your hand can't convince more than half of the Senate",
      active: spendKind === "propose" && !via,
      onClick: modeCard("propose", null, () => startMode("propose")),
    });
  }
  // Politics moves as cards beside the hand (2026-11-27): seat a Senator and fund a monument
  // with a card picked in the hand; the proposal's policy choice while proposing.
  if (inPolitics && !spendKind && offered("influenceSenate")) {
    const name = seatArmed ? getCard(selectedCard.cardId).name : null;
    actionCards.push({
      id: "senate",
      kind: "senate",
      title: name ? `Seat ${name}` : "Influence Senate",
      detail: name
        ? `Seat ${name} on the left of the Senate; the rightmost Senator goes to your support pile`
        : "Seat a card from your hand in the Senate; the rightmost Senator goes to your support pile",
      blockedReason: name ? null : "pick a card in your hand to seat it",
      active: Boolean(name),
      onClick: () => seatArmed && dispatch({ type: "influenceSenate", player: viewer, instanceId: selectedCard.instanceId }),
    });
  }
  if (inPolitics && !spendKind && offered("fundMonument")) {
    const funds = selectedCard
      ? legal.filter((action) => action.type === "fundMonument" && action.instanceId === selectedCard.instanceId)
      : [];
    for (const action of funds) {
      if (action.type !== "fundMonument") continue;
      const monument = getCard(state.availableMonuments.find((entry) => entry.instanceId === action.monumentInstanceId)!.cardId);
      const cost = monumentCost(state, action.monumentInstanceId);
      actionCards.push({
        id: `fund-${action.monumentInstanceId}`,
        kind: "fund",
        title: `Fund ${monument.name}`,
        detail: `Tuck ${getCard(selectedCard!.cardId).name} under ${monument.name}: it then costs ${cost - 1} for either player to build`,
        active: true,
        onClick: () => dispatch(action),
      });
    }
    if (funds.length === 0) {
      actionCards.push({
        id: "fund",
        kind: "fund",
        title: "Fund a monument",
        detail: "Tuck a card of a monument's district under it: it costs 1 fewer for either player to build",
        blockedReason: selectedCard
          ? `${getCard(selectedCard.cardId).name} can't fund a monument now (none of its district takes funding)`
          : "pick a card of a monument's district in your hand",
        onClick: () => undefined,
      });
    }
  }
  // While proposing: the policy choice, once the reveal convinces a majority (or to look ahead).
  if (spendKind === "propose" && !proposeTarget) {
    // Capitol Inc.'s free proposal (the only one made `via` a source) may target any district.
    const passing = revealPassing && policyTargets(state, revealedCardIds, { anyDistrict: via !== null }).length > 0;
    actionCards.push({
      id: "propose-choose",
      kind: "propose",
      title: passing ? "Choose a policy" : "See policies",
      detail: passing
        ? "Pick the district policy to change, then a revealed card to discard"
        : "Every district's policy and the changes a passing proposal could make",
      active: passing,
      onClick: () => setChoosingPolicy(true),
    });
  }
  if (inPolitics) {
    for (const victory of declarable) {
      actionCards.push({
        id: `declare-${victoryLabel(victory)}`,
        kind: "declare",
        title: `Declare ${victoryLabel(victory)}`,
        detail: "Win the game now",
        onClick: () => dispatch({ type: "declareVictory", player: viewer, victory }),
      });
    }
  }

  // Century Inc.: with an alliance chosen from hand, click the alliance in play it replaces.
  const centuryPick =
    spendKind === "century" && via && selectedCard
      ? {
          labels: new Map(
            alliancesInPlay(state).map((target) => [
              target.card.instanceId,
              `Replace ${getCard(target.card.cardId).name} (${target.owner === viewer ? "yours" : "theirs"}, ${DISTRICT_NAME[target.occupied]})`,
            ]),
          ),
          onPick: (instanceId: string) => {
            const target = alliancesInPlay(state).find((entry) => entry.card.instanceId === instanceId);
            if (!target) return;
            dispatch({
              type: "freeAction",
              player: viewer,
              source: via,
              ability: "centuryInc",
              instanceId: selectedCard.instanceId,
              target: { owner: target.owner, instanceId },
            });
          },
        }
      : null;

  const extraActions: ExtraAction[] = [];
  if (spendKind) {
    extraActions.push({ label: "Cancel", tone: "ghost", onClick: resetSelection });
    if (spendKind === "network" && selectedHandIds.length > 0) {
      extraActions.push({
        label: `Add ${selectedHandIds.length} to network`,
        onClick: () => addToNetwork(selectedHandIds),
      });
    }
    if (spendKind === "recruit" && spendReady) {
      extraActions.push({
        label: via ? "Recruit (Rebel Inc.)" : "Recruit",
        onClick: () =>
          via
            ? dispatch({ type: "freeAction", player: viewer, source: via, ability: "rebelInc", instanceIds: selectedHandIds })
            : dispatch({ type: "recruit", player: viewer, instanceIds: selectedHandIds }),
      });
    }
  } else if (inAction) {
    for (const action of backToHand) {
      extraActions.push({
        label: "Back to hand",
        title: BACK_TO_HAND_TITLE,
        tone: "neutral",
        onClick: () => dispatch(action),
      });
    }
    if (canEndAction) {
      extraActions.push({
        label: state.turn.mainActionDone ? "End action step" : "No main action — draw a card",
        tone: "neutral",
        onClick: () => dispatch({ type: "endAction", player: viewer }),
      });
    }
  } else if (inPolitics) {
    for (const action of backToHand) {
      extraActions.push({
        label: "Back to hand",
        title: BACK_TO_HAND_TITLE,
        tone: "neutral",
        onClick: () => dispatch(action),
      });
    }
    if (offered("endPolitics")) {
      extraActions.push({
        label: "Skip politics",
        tone: "neutral",
        onClick: () => dispatch({ type: "endPolitics", player: viewer }),
      });
    }
  } else if (state.phase === Phase.Income) {
    for (const action of backToHand) {
      extraActions.push({
        label: "Back to hand",
        title: BACK_TO_HAND_TITLE,
        tone: "neutral",
        onClick: () => dispatch(action),
      });
    }
    // Full hand: no Market card to take, but an event can still be bought (it's played at once).
    if (legal.some((action) => action.type === "passIncome")) {
      extraActions.push({
        label: "Don't buy an event",
        title: "Your hand is full, so you can't take a Market card. You may still buy an event: it's played at once.",
        tone: "neutral",
        onClick: () => dispatch({ type: "passIncome", player: viewer }),
      });
    }
  }

  // "Why can't I?" for every hand card that can't be chosen right now (tapping it says so).
  const handBlockedReasons = new Map<string, string>();
  if (myMove && !veiled && !waitingFirstSeat && !replaying && !inSetup && !state.victory) {
    for (const card of state.players[viewer].hand) {
      if (selectableHandIds.has(card.instanceId)) continue;
      const reason = handReason(card.cardId, card.instanceId);
      if (reason) handBlockedReasons.set(card.instanceId, reason);
    }
  }
  function handReason(cardId: string, instanceId: string): string | null {
    const district = printedDistrictOrNull(cardId);
    const name = district ? DISTRICT_NAME[district] : "";
    if (spendKind === "construct") {
      if (!district) return "Building a monument uses cards of its district.";
      return selectedHandIds.length > 0
        ? "These cards don't pay for one monument together. Tap a picked card to put it back."
        : `No available monument you can pay for with ${name} cards.`;
    }
    if (spendKind === "recruit") {
      const doing = "Recruiting";
      if (selectedHandIds.length >= spendCost) return `You've picked ${spendCost} cards. Confirm, or tap one to put it back.`;
      if (selectedDistrict && district !== selectedDistrict) {
        return `Pick cards from one district: you started with ${DISTRICT_NAME[selectedDistrict]}.`;
      }
      const have = pool.filter((entry) => printedDistrictOrNull(entry.cardId) === district).length;
      if (!district) return `${doing} uses cards of one district.`;
      if (have < spendCost) return `${doing} takes ${spendCost} ${name} cards; you have ${have}.`;
      return null;
    }
    if (spendKind === "foreign") return foreignSource?.district ? `Foreign Inc. seats only ${DISTRICT_NAME[foreignSource.district]} cards.` : null;
    if (spendKind === "century") return "Century Inc.: pick an alliance from your hand.";
    if (spendKind === "propose") return proposeTarget ? "Discard one of the cards you revealed." : null;
    if (spendKind === "eastTake") return "Take a card from the Market.";
    if (spendKind === "network") {
      const open = networkDistricts(state, viewer);
      return open.length > 0
        ? `Only ${open.map((entry) => DISTRICT_NAME[entry]).join(" and ")} cards can go into your network.`
        : "Your network isn't enabled in any district now.";
    }
    if (inAction) return handCardBlockReason(state, viewer, instanceId) ?? remote?.blockedHint ?? null;
    if (state.phase === Phase.Income) return "At Income you take a card from the Market; your hand isn't used.";
    return remote?.blockedHint ?? null;
  }

  // Your own last move this turn can't be taken back: keep Undo visible and say why.
  const lastStep = remote ? undefined : session.replay.steps.at(-1);
  const undoBlocked =
    !remote && !undoAvailable && !spendKind && !veiled && !waitingFirstSeat && !replaying && actor === viewer &&
    state.phase !== Phase.Setup && lastStep?.action.player === viewer && !lastStep.undoable
      ? (lastStep.undoBlock ?? "That move can't be undone")
      : null;
  if (undoBlocked) {
    extraActions.push({
      label: "Undo",
      tone: "ghost",
      disabled: true,
      title: `Can't undo: ${undoBlocked[0]!.toLowerCase()}${undoBlocked.slice(1)}.`,
      onClick: () => {},
    });
  }
  if (undoAvailable && !spendKind) {
    extraActions.push({
      label: "Undo",
      tone: "ghost",
      title: "Take back your last action (Ctrl+Z). Not available once cards are revealed or the turn passes.",
      onClick: undo,
    });
  }

  const banner = victoryBanner(state, viewer, declarable, names);

  // Where the player is in a several-click move, for a lesson's coach to follow.
  const stage: MoveStage = buying
    ? "buying"
    : spendKind === "propose" && !via
      ? proposeTarget
        ? "propose-discard"
        : choosingPolicy
          ? "propose-choosing"
          : revealPassing && selectedHandIds.length > 0
            ? "propose-passing"
            : "propose-reveal"
      : spendKind === "recruit" && !via
        ? spendReady
          ? "recruit-ready"
          : "recruit"
        : spendKind === "construct" && !via
          ? spendReady
            ? "construct-ready"
            : "construct"
          : playDistrict
            ? "play-selected"
            : seatArmed
              ? "seat-armed"
              : "idle";
  const onStage = remote?.onStage;
  useEffect(() => {
    onStage?.(stage);
  }, [onStage, stage]);
  const onMoment = remote?.onMoment;
  useEffect(() => {
    onMoment?.(momentBusy);
  }, [onMoment, momentBusy]);

  const pendingDecrees = state.phase === Phase.DecreeChoice ? state.pendingDecrees : null;

  const interaction =
    veiled || waitingFirstSeat || inSetup || state.victory || pendingDecrees || choice || replaying
      ? null
      : {
          playableHandIds: spendKind ? selectableHandIds : playableHandIds,
          selectableHandIds:
            !remote?.showHand && (spendKind || inAction || inPolitics || state.phase === Phase.Income)
              ? selectableHandIds
              : undefined,
          selectedHandIds: new Set(selectedHandIds),
          onSelectHand: selectCard,
          targetDistrict: playDistrict,
          targetLabel,
          // In Network mode the tray takes the picked cards (all of them: one move per turn).
          networkTarget:
            spendKind === "network" && selectedHandIds.length > 0
              ? { count: selectedHandIds.length, onSelect: () => addToNetwork(selectedHandIds) }
              : null,
          onSelectDistrict: (district: DistrictId) => {
            if (!inAction || !selectedCard || playDistrict !== district) return;
            const kind = getCard(selectedCard.cardId).kind;
            const instanceId = selectedCard.instanceId;
            if (kind === CardKind.Civil) dispatch({ type: "playCivil", player: viewer, instanceId });
            else if (kind === CardKind.Alliance) dispatch({ type: "playAlliance", player: viewer, instanceId });
            else if (kind === CardKind.Conspiracy) dispatch({ type: "playConspiracy", player: viewer, instanceId });
          },
          takeableMarketIds: marketIds,
          marketMode: state.phase === Phase.Income || spendKind === "eastTake" ? ("take" as const) : ("use" as const),
          onTakeMarket: (instanceId: string) => {
            if (spendKind === "eastTake" && via) {
              dispatch({ type: "freeAction", player: viewer, source: via, ability: "eastTake", instanceId });
            } else if (state.phase === Phase.Income) dispatch({ type: "takeMarket", player: viewer, instanceId });
            else selectCard(instanceId);
          },
          buyableEventIds,
          onBuyEvent: (instanceId: string) => setBuying(instanceId),
          claimableMonumentIds,
          onClaimMonument: (instanceId: string) =>
            via
              ? dispatch({
                  type: "freeAction",
                  player: viewer,
                  source: via,
                  ability: "architectureInc",
                  instanceIds: selectedHandIds,
                  monumentInstanceId: instanceId,
                })
              : dispatch({ type: "construct", player: viewer, instanceIds: selectedHandIds, monumentInstanceId: instanceId }),
          seatArmed,
          banner,
          convincedSenators: convinced,
          revealVotes,
          prompt: turnPrompt(state, {
            spendKind,
            via: via !== null,
            selectedCount: selectedHandIds.length,
            spendCost,
            spendReady,
            playDistrict,
            canEndAction,
            seatArmed,
            revealPassing,
            revealIssue,
            proposeTarget,
            declarable: declarable.length,
            spends: (["recruit", "construct"] as const).filter((type) => legal.some((action) => action.type === type)),
          }),
          extraActions,
          actionCards,
          handBlockedReasons,
          inPlayPick: centuryPick,
        };

  const showGate = !remote && !ai && (waitingFirstSeat || veiled) && !state.victory;

  return (
    <PlayerNamesContext.Provider value={names}>
    <Table
      model={model}
      seed={remote ? null : session.replay.seed}
      mode={settings.mode}
      expansion={settings.expansion}
      modeLabel={remote?.label}
      menuHref={remote?.menuHref}
      pinnedView={remote?.view ?? null}
      history={history}
      idlePrompt={
        replaying
          ? `Replaying ${playerLabel(otherPlayer(viewer), names)}'s moves…`
          : remote && !myMove && !state.victory
            ? remote.waitingText
            : ai && !myMove && !state.victory
              ? // A different line per move, in character.
                aiPersona(ai.level).thinking[session.replay.steps.length % aiPersona(ai.level).thinking.length]!
              : statusLine(state)
      }
      opponentPortrait={remote ? remote.opponentPortrait : ai ? aiPersona(ai.level).portrait : undefined}
      showTour={(remote?.showTour ?? true) && !veiled && !waitingFirstSeat && !inSetup && !state.victory}
      veiled={veiled || waitingFirstSeat}
      hotseat={viewer}
      interaction={myMove ? interaction : null}
      onReport={remote ? undefined : () => setReportOpen(true)}
      extraMenu={remote?.menu}
    >
      {veiled || waitingFirstSeat || momentBusy ? null : (
        <SetupOverlay state={state} viewer={viewer} onAction={dispatch} />
      )}
      {pendingDecrees && !veiled && !waitingFirstSeat && !replaying && !momentBusy ? (
        <DecreeChoice
          winner={pendingDecrees.player}
          chooserIsYou={viewer === pendingDecrees.player}
          remaining={pendingDecrees.remaining}
          options={inactiveDecrees(state)}
          onChoose={(decreeId) => dispatch({ type: "activateDecree", player: viewer, decreeId })}
        />
      ) : null}
      {choosingPolicy && spendKind === "propose" && !proposeTarget && !veiled && !waitingFirstSeat ? (
        <PolicyChooser
          districtOrder={state.districtOrder}
          policies={state.policy}
          frozen={Object.fromEntries(state.districtOrder.map((district) => [district, policyFrozen(state, district)])) as Record<DistrictId, boolean>}
          open={revealPassing ? proposalDistricts(state, revealedCardIds, { anyDistrict: via !== null }) : undefined}
          onChoose={
            revealPassing
              ? (target) => {
                  setChoosingPolicy(false);
                  if (selectedHandIds.length === 0) {
                    // Nothing revealed, so nothing to discard: propose right away.
                    dispatch(proposalAction(target, null));
                    resetSelection();
                    return;
                  }
                  setProposeTarget(target);
                }
              : null
          }
          // A lesson asking for one policy leaves only that one to choose.
          canPick={allow ? (target) => allow(proposalAction(target, selectedHandIds[0] ?? null)) : undefined}
          onClose={() => setChoosingPolicy(false)}
        />
      ) : null}
      {buying && state.market.some((card) => card.instanceId === buying) && !veiled && !waitingFirstSeat ? (
        <BuyEventDialog
          state={state}
          viewer={viewer}
          instanceId={buying}
          onAction={dispatch}
          onClose={() => setBuying(null)}
          // A lesson asking for one way to play the event leaves only that one.
          allowUse={
            allow
              ? (use, victory) =>
                  allow({ type: "buyEvent", player: viewer, instanceId: buying, payIds: [], use, ...(victory ? { victory } : {}) })
              : undefined
          }
        />
      ) : null}
      {choice && choice.player === viewer && !veiled && !waitingFirstSeat && !replaying ? (
        <ChoiceOverlay state={state} choice={choice} viewer={viewer} onAction={dispatch} />
      ) : null}
      {momentBusy ? null : state.victory && !remote?.hideGameOver && storySeen !== victoryKey ? (
        <VictoryStory
          victory={state.victory}
          text={victoryPassage(state, state.victory)}
          onDone={() => setStorySeen(victoryKey)}
        />
      ) : state.victory && !remote?.hideGameOver ? (
        <GameOverOverlay
          victory={state.victory}
          rematch={remote?.rematch ?? null}
          summary={[model.you, model.opponent]
            .sort((a, b) => a.id - b.id)
            .map((player) => ({
              name: playerLabel(player.id, names),
              winner: player.id === state.victory!.player,
              districts: Object.values(model.districtLeader).filter(
                (leader) => leader === (player.id === model.you.id ? "you" : "opponent"),
              ).length,
              elections: player.electionWins,
              partisans: player.partisans,
              monuments: player.monuments.length,
              support: Object.values(player.support).reduce((sum, count) => sum + count, 0),
            }))}
          onCopyRecord={remote ? undefined : () => copyText(encodeShareCode(toRecord(session.replay, APP_BUILD, names, ai ?? undefined)))}
          newGameHref={
            remote
              ? "/online"
              : `/play?mode=${settings.mode}${settings.expansion ? "&expansion=1" : ""}${settings.foreignInfluence ? "&fi=1" : ""}${namesQuery(names)}${ai ? `&ai=${ai.level}` : ""}`
          }
        />
      ) : null}
      {reportOpen && !remote ? <ReportDialog replay={session.replay} names={names} ai={ai ?? undefined} viewer={seated} onClose={closeReport} /> : null}
      {replaying ? (
        <div className="pointer-events-none fixed inset-x-0 top-14 z-[56] flex justify-center px-4">
          <div className="pointer-events-auto flex items-center gap-3 rounded-full glass-strong px-4 py-2 text-sm shadow-xl ring-1 ring-stamp-blue/50">
            <span className="text-stone-200">
              Replaying {playerLabel(otherPlayer(viewer), names)}&apos;s moves · {Math.min(playback.index + 1, playback.actions.length)}/
              {playback.actions.length}
            </span>
            <button
              type="button"
              onClick={() => setPlayback(null)}
              className="cursor-pointer rounded-full bg-pax-red px-3 py-1 text-xs font-semibold text-white hover:bg-pax-red-deep"
            >
              Skip
            </button>
          </div>
        </div>
      ) : null}
      {moment ? <TableMoment key={moment.id} moment={moment} viewer={viewer} voice={momentVoice} onDone={momentDone} /> : null}
      {showGate && !momentBusy ? (
        <PassDeviceGate
          to={actor}
          firstHandoff={waitingFirstSeat}
          hint={gateHint(state, session.lastEvents, names)}
          onConfirm={() => takeSeat(actor)}
        />
      ) : null}
    </Table>
    </PlayerNamesContext.Provider>
  );
}

function policyName(policyId: PolicyIdValue | null): string {
  return policyId ? getCard(policyId).name : "Neutral";
}

/** Victory prompts for the turn dock: yours to declare, or the opponent's threat. */
/** `&n1=…&n2=…` so "play again" keeps the names. */
function namesQuery(names: PlayerNames): string {
  return names
    .map((name, seat) => (name ? `&n${seat + 1}=${encodeURIComponent(name)}` : ""))
    .join("");
}

function victoryBanner(state: GameState, viewer: PlayerId, declarable: Victory[], names: PlayerNames): DockBanner | null {
  if (state.phase !== Phase.Action && state.phase !== Phase.Politics) return null;
  const labels = (list: Victory[]) => list.map(victoryLabel).join(", ");
  if (state.phase === Phase.Politics && declarable.length > 0) {
    return { tone: "win", text: `You can declare ${labels(declarable)} now.` };
  }
  const yours = state.phase === Phase.Action ? declarableVictories(state, viewer) : [];
  if (yours.length > 0) {
    return { tone: "win", text: `Victory in reach: ${labels(yours)}. Declare it in your Politics step.` };
  }
  const theirs = declarableVictories(state, otherPlayer(viewer));
  if (theirs.length > 0) {
    return { tone: "warn", text: `${playerLabel(otherPlayer(viewer), names)} can declare ${labels(theirs)} in their next Politics step.` };
  }
  // One step away (see the Victories panel for the numbers).
  const race = victoryRace(state);
  const oneAway = (player: PlayerId) =>
    race.rows
      .filter(
        (row) =>
          row.active &&
          (row.onlyFor === undefined || row.onlyFor === player) &&
          !row.standing[player].met &&
          row.standing[player].target - row.standing[player].value === 1,
      )
      .map((row) => `${row.kind[0]!.toUpperCase()}${row.kind.slice(1)}`);
  const threats = oneAway(otherPlayer(viewer));
  if (threats.length > 0) {
    return {
      tone: "warn",
      text: `${playerLabel(otherPlayer(viewer), names)} is one step from ${threats.join(" and ")} Victory.`,
    };
  }
  const chances = oneAway(viewer);
  if (chances.length > 0) return { tone: "win", text: `You're one step from ${chances.join(" and ")} Victory.` };
  return null;
}

function victoryLabel(victory: Victory): string {
  switch (victory.kind) {
    case VictoryKind.Civil:
      return "Civil Victory";
    case VictoryKind.Political:
      return "Political Victory";
    case VictoryKind.Military:
      return "Military Victory";
    case VictoryKind.Popularity:
      return `Popularity Victory${victory.district ? ` (${DISTRICT_NAME[victory.district]})` : ""}`;
    case VictoryKind.Ideological:
      return `Ideological Victory${victory.symbol ? ` (${SYMBOL_NAME[victory.symbol]})` : ""}`;
    case VictoryKind.Cultural:
      return "Cultural Victory";
    case VictoryKind.Diplomatic:
      return "Diplomatic Victory";
  }
}

const NO_IDS: ReadonlySet<string> = new Set();

/**
 * Building a monument with the picked cards: the hand cards that could join them, the monuments
 * they pay for exactly (claimable), and the most any monument they could still pay for costs.
 * Each costs 5 cards of its district, less 1 per card funding it; `wild` cards (Architecture
 * Inc.'s Shavvinne) count for any district.
 */
function constructOptions(
  state: GameState,
  viewer: PlayerId,
  pool: readonly { instanceId: string; cardId: string }[],
  selected: readonly string[],
  wild?: DistrictId,
): { selectable: Set<string>; claimable: Set<string>; most: number } {
  const districtOf = (id: string) => {
    const card = pool.find((entry) => entry.instanceId === id);
    return card ? printedDistrictOrNull(card.cardId) : null;
  };
  const selectable = new Set<string>(selected);
  const claimable = new Set<string>();
  let most = 0;
  for (const monument of state.availableMonuments) {
    const district = printedDistrict(monument.cardId);
    const cost = monumentCost(state, monument.instanceId);
    const fits = (id: string) => {
      const printed = districtOf(id);
      return printed === district || (wild !== undefined && printed === wild);
    };
    if (selected.length > cost || !selected.every(fits)) continue;
    const eligible = pool.filter((card) => fits(card.instanceId));
    if (eligible.length < cost) continue;
    most = Math.max(most, cost);
    if (selected.length < cost) for (const card of eligible) selectable.add(card.instanceId);
    if (constructIssue(state, viewer, selected, monument.instanceId, wild) === null) claimable.add(monument.instanceId);
  }
  return { selectable, claimable, most };
}

function districtOfSelection(
  hand: { instanceId: string; cardId: string }[],
  ids: readonly string[],
): DistrictId | null {
  if (ids.length === 0) return null;
  const districts = ids.map((id) => {
    const card = hand.find((entry) => entry.instanceId === id);
    return card ? printedDistrict(card.cardId) : null;
  });
  const first = districts[0];
  if (!first || districts.some((district) => district !== first)) return null;
  return first;
}

function spendSelectable(
  hand: { instanceId: string; cardId: string }[],
  selected: readonly string[],
  cost: number,
): Set<string> {
  const selectedDistrict = districtOfSelection(hand, selected);
  const ids = new Set<string>();
  for (const card of hand) {
    const def = getCard(card.cardId);
    if (def.kind === CardKind.Election) continue;
    const district = printedDistrict(card.cardId);
    if (selectedDistrict && district !== selectedDistrict) continue;
    if (!selected.includes(card.instanceId) && selected.length >= cost) continue;
    const inDistrict = hand.filter((entry) => printedDistrict(entry.cardId) === district);
    if (inDistrict.length >= cost) ids.add(card.instanceId);
  }
  return ids;
}

function toggleSpend(
  hand: { instanceId: string; cardId: string }[],
  current: string[],
  instanceId: string,
  cost: number,
): string[] {
  if (current.includes(instanceId)) {
    return current.filter((id) => id !== instanceId);
  }
  const card = hand.find((entry) => entry.instanceId === instanceId);
  if (!card) return current;
  const district = printedDistrict(card.cardId);
  const currentDistrict = districtOfSelection(hand, current);
  const base = currentDistrict && currentDistrict !== district ? [] : current;
  if (base.length >= cost) return base;
  return [...base, instanceId];
}

function turnPrompt(
  state: GameState,
  opts: {
    spendKind: SpendKind | null;
    via: boolean;
    selectedCount: number;
    spendCost: number;
    spendReady: boolean;
    playDistrict: DistrictId | null;
    canEndAction: boolean;
    seatArmed: boolean;
    revealPassing: boolean;
    revealIssue: string | null;
    proposeTarget: PolicyTarget | null;
    declarable: number;
    /** Recruit and construct, when one is a legal main action now. */
    spends: readonly ("recruit" | "construct")[];
  },
): string {
  const election = state.election.active ? "Election · " : "";
  if (state.phase === Phase.Income) {
    // Full hand: only an event can be bought (it's played at once, so it needs no room).
    if (state.players[state.activePlayer].hand.length >= handLimit(state, state.activePlayer)) {
      return `${state.election.active ? "Election income" : "Income"} · hand full: buy an event (◆ cost), or don't`;
    }
    const buy = state.expansion ? ", or buy an event (◆ cost)" : "";
    return state.election.active
      ? `Election income · take one market card${buy} (the market does not refill)`
      : `Income · take one market card${buy}`;
  }
  if (opts.spendKind === "eastTake") return "East · pick a highlighted Market card to take into your hand";
  if (opts.spendKind === "propose") {
    if (opts.proposeTarget) {
      return `Propose · click one revealed card to discard (sets ${DISTRICT_NAME[opts.proposeTarget.district]} to ${policyName(opts.proposeTarget.policyId)})`;
    }
    if (opts.revealIssue) return `Propose · ${opts.revealIssue}. Each revealed card must convince its own Senators`;
    if (opts.revealPassing) return "Propose · majority convinced. Choose the policy change";
    return opts.selectedCount === 0
      ? "Propose · select cards to reveal: a higher civil of a Senator's district, or an alliance of its district"
      : "Propose · reveal more cards to convince more than half of the votes";
  }
  if (state.phase === Phase.Politics) {
    if (opts.seatArmed) return "Politics · seat the selected card in the Senate, fund a monument with it, or pick another";
    const declare = opts.declarable > 0 ? ", declare a victory" : "";
    return `${election}Politics · select a card to seat in the Senate or fund a monument, propose a policy${declare}, or skip`;
  }
  if (opts.spendKind === "foreign") return "Foreign Inc. · pick a card of its district to seat in the Senate (then draw)";
  if (opts.spendKind === "century") {
    return opts.selectedCount === 1
      ? "Century Inc. · click the alliance in play to replace (yours or theirs)"
      : "Century Inc. · pick an alliance from your hand";
  }
  if (state.phase === Phase.Action && state.turn.mainActionDone) {
    return "Action · your free action remains, or end the action step";
  }
  if (opts.spendKind === "recruit") {
    return opts.spendReady
      ? "Recruit · confirm 3 cards of the same district"
      : `Recruit · select ${opts.spendCost} cards of the same district (${opts.selectedCount}/${opts.spendCost})`;
  }
  if (opts.spendKind === "construct") {
    return opts.spendReady
      ? `Construct${opts.via ? " (Architecture Inc.)" : ""} · choose a matching monument`
      : `Construct · select a monument's cost in cards of its district${opts.via ? " (Shavvinne cards are wild)" : ""} (${opts.selectedCount}/${opts.spendCost})`;
  }
  if (opts.canEndAction) return `${election}Action · no legal main action`;
  if (opts.playDistrict) return `${election}Action · play into the highlighted district`;
  return opts.spends.length > 0
    ? `${election}Action · play a card, or choose ${opts.spends.join(" / ")}`
    : `${election}Action · play a card`;
}

function statusLine(state: GameState): string {
  if (state.victory) return "Game over";
  if (state.phase === Phase.Setup && state.setup?.step === SetupStep.ChooseParty) {
    return "Setup · choose party";
  }
  if (state.phase === Phase.Setup && state.setup?.step === SetupStep.ChooseStartingHand) {
    return "Setup · starting cards";
  }
  if (state.phase === Phase.DecreeChoice) return "Election · winner activates decrees";
  const prefix = state.election.active ? "Election · " : "";
  if (state.phase === Phase.Action) return `${prefix}Action · your turn`;
  if (state.phase === Phase.Politics) return `${prefix}Politics`;
  if (state.phase === Phase.Income) return `${prefix}Income · take a market card`;
  return state.phase;
}

function gateHint(state: GameState, events: GameEvent[], names: PlayerNames): string {
  if (state.phase === Phase.DecreeChoice && state.pendingDecrees) {
    return `${playerLabel(state.pendingDecrees.player, names)} won the election and activates ${state.pendingDecrees.remaining === 1 ? "a decree" : `${state.pendingDecrees.remaining} decrees`}.`;
  }
  if (state.phase === Phase.Setup && state.setup?.step === SetupStep.ChooseParty) {
    return "Choose one of the two parties dealt to you. The lower party number goes first and keeps 3 of its 4 starting cards.";
  }
  if (state.phase === Phase.Setup && state.setup?.step === SetupStep.ChooseStartingHand) {
    return `Parties revealed. ${playerLabel(state.activePlayer, names)} has the lower party number, goes first, and keeps 3 of 4 starting cards. ${playerLabel(otherPlayer(state.activePlayer), names)} has all 4.`;
  }

  const bits: string[] = [];
  for (const event of events) {
    if (event.type === "civilPlayed") bits.push(`Played ${getCard(event.cardId).name}.`);
    if (event.type === "alliancePlayed") bits.push(`Played alliance ${getCard(event.cardId).name}.`);
    if (event.type === "conspiracyPlayed") bits.push(`Played conspiracy ${getCard(event.cardId).name}.`);
    if (event.type === "partisansRecruited") bits.push("Recruited a partisan.");
    if (event.type === "monumentConstructed") bits.push(`Constructed ${getCard(event.cardId).name}.`);
    if (event.type === "monumentFunded") {
      bits.push(`Funded ${getCard(event.monumentCardId).name} with ${getCard(event.cardId).name} (it costs ${event.cost} now).`);
    }
    if (event.type === "senateInfluenced") {
      bits.push(`Seated ${getCard(event.seatedCardId).name} in the Senate.`);
    }
    if (event.type === "policyProposed") bits.push("Proposed a policy.");
    if (event.type === "policyChanged") bits.push(`Set ${DISTRICT_NAME[event.district]} to ${policyName(event.policyId)}.`);
    if (event.type === "alliancesOverLimit") {
      bits.push(`${playerLabel(event.player, names)} discarded ${event.cardIds.map((id) => getCard(id).name).join(", ")} (alliance limit in ${DISTRICT_NAME[event.district]} is now ${event.limit}).`);
    }
    if (event.type === "marketTaken") bits.push(`Took ${getCard(event.cardId).name} from the market.`);
    if (event.type === "cardDrawn") bits.push("Drew from the deck.");
    if (event.type === "electionSetAside") bits.push("A general election was revealed.");
    if (event.type === "electionStarted") bits.push("An election phase has begun: the market is 8 and won't refill.");
    if (event.type === "electionWon") bits.push(`${playerLabel(event.player, names)} won the election.`);
    if (event.type === "decreeActivated") bits.push(`${getCard(event.decreeId).name} is now active.`);
  }
  bits.push("Your turn is over. Pass the device.");
  return bits.join(" ");
}

function printedDistrictOrNull(cardId: string): DistrictId | null {
  const def = getCard(cardId);
  return "district" in def ? def.district : null;
}
