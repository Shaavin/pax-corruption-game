/**
 * A computer opponent that plays any seat, using only the engine's legal moves.
 *
 * - "easy": usually does something rather than passing, picked at random; takes a win when offered.
 * - "normal": plays the move that looks best one step ahead, and now and then settles for
 *   one of its next best.
 * - "hard": plans its whole turn ahead (a short search over its own decisions), plays the
 *   leading plans on through the opponent's reply and its own next turn, and plays the first
 *   move of the best.
 *
 * Positions are judged by `positionScore` (ai-score.ts). Each level also follows an agenda
 * (ai-agenda.ts): what it plays for this game, which shifts what counts most, so games against
 * it differ and it changes course when the board turns.
 *
 * Fair play: moves are tried on a copy whose hidden piles (draw deck, monument deck, event
 * deck) are reshuffled, so simulating a draw tells it nothing about the real next card. The
 * position score never looks at the opponent's hand, and Hard's look past its turn deals the
 * opponent a guessed hand from the cards it can't see (keeping the ones they took face up from
 * the Market).
 */
import { getCard } from "../cards/catalog.ts";
import { CardKind } from "../cards/schema.ts";
import { Agenda, agendaProgress, chooseAgenda, focusWeights, type AgendaId } from "./ai-agenda.ts";
import { netEvaluator, type Net } from "./ai-net.ts";
import { CLASSIC, positionScore, type Weights } from "./ai-score.ts";
import { apply, currentActor, legalActions } from "./engine.ts";
import { createSeededRng, type Rng } from "./rng.ts";
import type { Action, GameState, NetworkAction, PlayerId } from "./types.ts";
import { cloneState, otherPlayer } from "./zones.ts";

export { positionScore, type Weights } from "./ai-score.ts";
export { Agenda, type AgendaId } from "./ai-agenda.ts";

export type AiLevel = "easy" | "normal" | "hard" | "ty";

/** Each level is a character: a name for the table and lines to show while it decides. */
export type AiPersona = {
  /** Shown as the player's name (fits the 20-character name limit). */
  name: string;
  /** One-line personality, for the difficulty picker. */
  tagline: string;
  /** "… is thinking" lines, rotated move by move. */
  thinking: readonly string[];
  /** Their portrait (public/art/cast, made by scripts/make-cast-art.py). */
  portrait: string;
  /** Their color, for the portrait's ring outside a game (in a game the seat's color rings it). */
  color: string;
  /** Lines they speak at turning points (only Time Traveller Ty speaks), one picked per moment. */
  voice?: AiVoice;
};

export type AiVoice = {
  /** When the parties are revealed. */
  reveal: readonly string[];
  /** When an election is counted: one they won, one they lost. */
  electionWon: readonly string[];
  electionLost: readonly string[];
};

export const AI_LEVELS: readonly { id: AiLevel; name: string; blurb: string; persona: AiPersona }[] = [
  {
    id: "easy",
    name: "Easy",
    blurb: "Plays loosely. Good for learning the rules.",
    persona: {
      name: "Mayor Mildred",
      tagline: "Means well. Mostly.",
      thinking: [
        "Mayor Mildred is shuffling her notes…",
        "Mayor Mildred is looking for her glasses…",
        "Mayor Mildred is asking the room for advice…",
        "Mayor Mildred is counting votes on her fingers…",
        "Mayor Mildred is cutting a ribbon somewhere…",
      ],
      portrait: "/art/cast/mildred.webp",
      color: "#d9a441",
    },
  },
  {
    id: "normal",
    name: "Normal",
    blurb: "Solid play, with the odd slip.",
    persona: {
      name: "Chancellor Crane",
      tagline: "Patient, precise, and always one vote ahead.",
      thinking: [
        "Chancellor Crane is counting votes…",
        "Chancellor Crane is consulting the Senate…",
        "Chancellor Crane is drafting a policy…",
        "Chancellor Crane is calling in a favor…",
        "Chancellor Crane is weighing the options…",
      ],
      portrait: "/art/cast/crane.webp",
      color: "#6f9fc8",
    },
  },
  {
    id: "hard",
    name: "Hard",
    blurb: "Plans past your reply to its next turn.",
    persona: {
      name: "Grand Vizier Vex",
      tagline: "Three moves ahead, and counting yours.",
      thinking: [
        "Grand Vizier Vex is pulling some strings…",
        "Grand Vizier Vex is rehearsing the next three moves…",
        "Grand Vizier Vex is consulting the archives…",
        "Grand Vizier Vex is smiling at the Senate…",
        "Grand Vizier Vex is rearranging the ballots…",
      ],
      portrait: "/art/cast/vex.webp",
      color: "#a66bd3",
    },
  },
  {
    id: "ty",
    name: "Expert",
    blurb: "Has played this republic's rise and fall, and remembers every ending.",
    persona: {
      name: "Time Traveller Ty",
      tagline: "Has seen how this ends. Every way it ends.",
      thinking: [
        "Time Traveller Ty has seen this move before…",
        "Time Traveller Ty is checking another timeline…",
        "Time Traveller Ty is remembering how this republic fell…",
        "Time Traveller Ty is skipping ahead a few turns…",
        "Time Traveller Ty is consulting the histories…",
      ],
      portrait: "/art/cast/ty.webp",
      color: "#3cb9c6",
      voice: {
        reveal: ["I have seen this republic rise. I have seen it fall.", "Ah. This timeline.", "I know how your party's story ends."],
        electionWon: ["Just as the histories record.", "I remember this election.", "It always goes this way."],
        electionLost: ["That's not how I remember it.", "A new timeline. Interesting.", "History is patient."],
      },
    },
  },
];

export function aiPersona(level: AiLevel): AiPersona {
  return AI_LEVELS.find((entry) => entry.id === level)!.persona;
}

export function isAiLevel(value: unknown): value is AiLevel {
  return value === "easy" || value === "normal" || value === "hard" || value === "ty";
}

/**
 * A stored or linked level, read leniently: "ninth" is Ty's level from before the rename
 * (2026-11-27), still found in saved games, bug reports, and `/play?ai=ninth` links.
 */
export function aiLevelFrom(value: unknown): AiLevel | null {
  if (value === "ninth") return "ty";
  return isAiLevel(value) ? value : null;
}

/** Ty's agenda nudge by default (see `TyOptions.lean`). */
const TY_LEAN = 0;
/**
 * Whether Ty predicts the opponent's reply with its evaluator (else with Hard's score) by
 * default: it sees more of what the opponent can do with its turn, an Ideological proposal above
 * all, at the cost of a few wins against Hard and a little more thinking time.
 */
const TY_REPLY = true;
/**
 * How wide Ty searches: its own turn as Hard does; past it, the opponent's reply and its own next
 * turn planned the same way, with a beam of 4, where Hard plays each move the best-looking one
 * step ahead. Under a second a move on a laptop, a few on a phone, so it thinks in a worker.
 */
const TY_WIDTH: SearchWidth = { beam: 6, depth: 8, candidates: 4, samples: 3, deep: 4 };

/** How Ty plays, besides its main evaluator. */
export type TyOptions = {
  /** Its Legacy & Diplomacy specialist, played in those games in place of the main evaluator. */
  expansion?: Net | null;
  /**
   * How strongly its agenda nudges its evaluator (in the evaluator's units, 100 per logit):
   * enough to choose between plans that are close, so its games take different roads, never
   * enough to pass up a clearly better one. Off by default.
   */
  lean?: number;
  /**
   * The agenda `lean` nudges it toward, instead of the one it chooses as it plays: a training
   * opponent fixed on one road, with Ty's whole search (`ai-selfplay.ts ty:…+focus=ideology=1200`).
   */
  agenda?: AgendaId;
  /** Predict the opponent's reply with its evaluator (default `TY_REPLY`), else with Hard's score. */
  reply?: boolean;
  /** How wide it searches. */
  width?: Partial<SearchWidth>;
};

/**
 * One Ty. It judges positions with the learned evaluator (ai-net.ts), once it's loaded: the
 * browser fetches the weights, tools read them from disk. In Legacy & Diplomacy games it uses its
 * expansion specialist if it has one, else the main evaluator if that learned the expansion (its
 * header says). Without a fitting evaluator it plays as Hard.
 */
type Ty = {
  evaluate: Evaluator | null;
  /** Whether its main evaluator learned from Legacy & Diplomacy games. */
  knowsExpansion: boolean;
  expansionEvaluate: Evaluator | null;
  lean: number;
  agenda: AgendaId | null;
  reply: boolean;
  width: SearchWidth;
};

function makeTy(net: Net | null, options: TyOptions): Ty {
  if (options.expansion && !options.expansion.header.expansion) throw new Error("The expansion evaluator didn't learn Legacy & Diplomacy games");
  return {
    evaluate: net ? netEvaluator(net) : null,
    knowsExpansion: Boolean(net?.header.expansion),
    expansionEvaluate: options.expansion ? netEvaluator(options.expansion) : null,
    lean: options.lean ?? TY_LEAN,
    agenda: options.agenda ?? null,
    reply: options.reply ?? TY_REPLY,
    width: { ...TY_WIDTH, ...options.width },
  };
}

/**
 * The game's Ty looks deeper past its turn for this long at most (`SearchWidth.budget`), so a
 * move stays within a few seconds on a slow phone (under a second on a laptop, it seldom runs out).
 */
const TY_GAME_BUDGET = 2500;

/** The game's Ty (`chooseAiAction(…, "ty", …)`). */
let ty = makeTy(null, {});

/**
 * Set Ty's evaluators: `net` for every game it learned (its header says whether that
 * includes Legacy & Diplomacy), and `options.expansion` for Legacy & Diplomacy games in its place.
 * The game's Ty keeps to `TY_GAME_BUDGET` (unless `options.width` sets another).
 */
export function setTyEvaluator(net: Net | null, options: TyOptions = {}): void {
  ty = makeTy(net, { ...options, width: { budget: TY_GAME_BUDGET, ...options.width } });
}

export function tyEvaluatorLoaded(): boolean {
  return ty.evaluate !== null;
}

/**
 * A Ty of its own, apart from the game's: it plays as `chooseAiAction(…, "ty", …)` would
 * after `setTyEvaluator(net, options)`. For tools that match two evaluators, or two ways of
 * searching, against each other.
 */
export function tyPlayer(net: Net, options: TyOptions = {}): (state: GameState, seat: PlayerId, rng: Rng) => Action | null {
  const own = makeTy(net, options);
  return (state, seat, rng) => choose(state, seat, "ty", rng, undefined, own);
}

/** Which seat the computer plays, and how well. */
export type AiOpponent = { seat: PlayerId; level: AiLevel };

const QUIET = new Set<Action["type"]>(["endAction", "endPolitics", "passIncome", "toNetwork"]);

/**
 * The moves the computer considers. It never takes cards back out of its network
 * (they stay usable as if in hand), so in-and-out can't loop forever.
 *
 * Moving cards into the network is one move per turn, of any number of cards (2026-12-07), and
 * the rules list one move per card. Besides those, it considers each district's eligible cards
 * together and all of them at once, so it can fill its network in the one move it gets.
 */
function aiOptions(state: GameState, seat: PlayerId): Action[] {
  const options = legalActions(state, seat).filter((action) => action.type !== "fromNetwork");
  const singles = options.filter((action): action is NetworkAction => action.type === "toNetwork");
  if (singles.length < 2) return options;
  const byDistrict = new Map<string, string[]>();
  for (const action of singles) {
    const id = action.instanceIds[0]!;
    const card = state.players[seat].hand.find((entry) => entry.instanceId === id);
    const def = card ? getCard(card.cardId) : null;
    const district = def && "district" in def ? def.district : "";
    byDistrict.set(district, [...(byDistrict.get(district) ?? []), id]);
  }
  const bundles = [...byDistrict.values()].filter((ids) => ids.length > 1);
  if (byDistrict.size > 1) bundles.push(singles.map((action) => action.instanceIds[0]!));
  return [...options, ...bundles.map((instanceIds): Action => ({ type: "toNetwork", player: seat, instanceIds }))];
}

/**
 * The computer's move for `seat` (which must be the current actor), or null if it has none.
 * `weights` overrides how it judges positions (for tuning).
 */
export function chooseAiAction(state: GameState, seat: PlayerId, level: AiLevel, rng: Rng, weights?: Weights): Action | null {
  return choose(state, seat, level, rng, weights, ty);
}

function choose(state: GameState, seat: PlayerId, level: AiLevel, rng: Rng, weights: Weights | undefined, config: Ty): Action | null {
  if (state.victory || currentActor(state) !== seat) return null;
  const options = aiOptions(state, seat);
  if (options.length === 0) return null;
  if (options.length === 1) return options[0]!;

  // Any level takes a victory the moment it can.
  const win = options.find((action) => action.type === "declareVictory");
  if (win) return win;

  const judge = !state.expansion ? config.evaluate : (config.expansionEvaluate ?? (config.knowsExpansion ? config.evaluate : null));
  if (level === "ty" && judge && !weights) {
    const agenda = config.agenda ?? aiAgenda(state, seat, level);
    const evaluate = config.lean > 0 ? leanEvaluator(judge, agenda, config.lean) : judge;
    return planTurn(state, seat, rng, evaluate, true, config.reply ? judge : positionScore, config.width) ?? options[0]!;
  }
  const w = weights ?? weightsFor(state, seat, level);
  if (level === "easy") {
    const busy = options.filter((action) => !QUIET.has(action.type));
    // Mostly random but active; now and then a sensible move so it isn't hopeless.
    if (rng.nextInt(3) === 0) return rankActions(state, seat, options, rng, w)[0]!;
    const pool = busy.length > 0 && rng.nextInt(5) > 0 ? busy : options;
    return pool[rng.nextInt(pool.length)]!;
  }
  if (level === "normal") {
    // The best-looking move one step ahead; now and then one of the next best instead.
    const ranked = rankActions(state, seat, options, rng, w);
    return rng.nextInt(SLIP_ONE_IN) === 0 ? ranked[rng.nextInt(Math.min(3, ranked.length))]! : ranked[0]!;
  }
  return planTurn(state, seat, rng, (position, player) => positionScore(position, player, w)) ?? rankActions(state, seat, options, rng, w)[0]!;
}

/** How a search judges a position for `seat` (higher is better; a won game ±1e6). */
export type Evaluator = (state: GameState, seat: PlayerId) => number;

/** `judge`, nudged toward an agenda by `strength` (in its units) times the agenda's progress. */
export function leanEvaluator(judge: Evaluator, agenda: AgendaId, strength: number): Evaluator {
  return (position, player) => judge(position, player) + (position.victory ? 0 : strength * agendaProgress(position, player, agenda));
}

/** A net player's spec after its weights file: `@<agenda>[=strength]` (default 100) leans it toward that agenda. */
export function leanFromSpec(judge: Evaluator, focus: string | undefined): Evaluator {
  if (!focus) return judge;
  const [agenda, strength = "100"] = focus.split("=") as [AgendaId, string?];
  if (!Object.values(Agenda).includes(agenda)) throw new Error(`Unknown agenda ${agenda}`);
  return leanEvaluator(judge, agenda, Number(strength));
}

/**
 * Hard's search with another judge of positions (the learned evaluator, or tools generating
 * training games). `lookahead: false` plans this turn only, much faster.
 */
export function planMove(state: GameState, seat: PlayerId, rng: Rng, evaluate: Evaluator, lookahead = true): Action | null {
  if (state.victory || currentActor(state) !== seat) return null;
  const options = aiOptions(state, seat);
  if (options.length <= 1) return options[0] ?? null;
  const win = options.find((action) => action.type === "declareVictory");
  if (win) return win;
  return planTurn(state, seat, rng, evaluate, lookahead) ?? options[0]!;
}

/**
 * How each level judges positions: its weights, leaning toward its current agenda.
 * `temperament`: how much its own leaning counts against what the board offers (Hard follows
 * the board more). `strength`: how hard it leans toward the agenda.
 */
const STYLE: Record<AiLevel, { base: Weights; temperament: number; strength: number }> = {
  easy: { base: CLASSIC, temperament: 0.8, strength: 1 },
  normal: { base: CLASSIC, temperament: 0.6, strength: 0.9 },
  hard: { base: CLASSIC, temperament: 0.45, strength: 0.45 },
  // When it plays as Hard (no evaluator loaded, or an expansion game).
  ty: { base: CLASSIC, temperament: 0.45, strength: 0.45 },
};

/**
 * The agenda each seat of each game played for last, so it sticks with a plan until another is
 * clearly better (by `STICK`). Forgotten when the game goes back (Undo) or a new one starts.
 */
const lastAgenda = new Map<string, { agenda: AgendaId; drawn: number }>();
const STICK = 0.15;

/** The agenda `seat` plays for now, at this level. */
export function aiAgenda(state: GameState, seat: PlayerId, level: AiLevel): AgendaId {
  const key = [state.seed, seat, level, state.players[0].partyId, state.players[1].partyId, state.expansion ? "x" : ""].join("|");
  // The draw deck only shrinks during a game.
  const drawn = -state.deck.length;
  const held = lastAgenda.get(key);
  const agenda = chooseAgenda(state, seat, STYLE[level].temperament, held && held.drawn <= drawn ? held.agenda : null, STICK);
  lastAgenda.delete(key);
  lastAgenda.set(key, { agenda, drawn });
  if (lastAgenda.size > 32) lastAgenda.delete(lastAgenda.keys().next().value!);
  return agenda;
}

function weightsFor(state: GameState, seat: PlayerId, level: AiLevel): Weights {
  const style = STYLE[level];
  if (state.phase === "setup") return style.base;
  return focusWeights(style.base, aiAgenda(state, seat, level), style.strength);
}

/** Normal: how often it settles for one of its top three moves instead of the best. */
const SLIP_ONE_IN = 4;

/** Hard: partial turns kept at each step of its plan, and decisions looked ahead. */
const BEAM = 6;
const DEPTH = 8;
/** Hard: leading plans played on past the turn, and on how many guesses of the hidden cards. */
const CANDIDATES = 4;
const SAMPLES = 3;
/** Hard: how much the board after its next turn counts against the board after this one. */
const LOOKAHEAD = 0.75;
/** Hard: one guess's score is held within this, so no single lucky (or unlucky) guess decides. */
const CAP = 5000;

/**
 * Hard: plan the rest of this turn. Grow sequences of its own decisions (main action, free
 * actions, politics, income) step by step, keeping the most promising few, until the turn
 * passes or the game ends. Then play the leading plans on: the opponent's reply and its own
 * next turn, on a few guesses of the hidden cards (the draw deck, the opponent's hand), the
 * same guesses for every plan so luck doesn't pick between them. Plans the opponent wins
 * against sink; plans that set up its own win next turn rise. Play the first move of the best.
 */
/** How wide Hard's search looks (Ty may look wider). */
export type SearchWidth = {
  beam: number;
  depth: number;
  candidates: number;
  samples: number;
  /**
   * Past its turn, plan the opponent's reply and its own next turn with a beam this wide, as it
   * plans its own turn (0 or absent: each move the best-looking one step ahead, as Hard does).
   */
  deep?: number;
  /**
   * Milliseconds the deeper look may take (from the start of the move): past them, it judges every
   * plan again a move at a time and goes by that. Only the game sets it (on a slow phone a move
   * stays within a few seconds); without it, a search plays the same way on any machine.
   */
  budget?: number;
};
const HARD_WIDTH: SearchWidth = { beam: BEAM, depth: DEPTH, candidates: CANDIDATES, samples: SAMPLES };

function planTurn(
  state: GameState,
  seat: PlayerId,
  rng: Rng,
  evaluate: Evaluator,
  lookahead = true,
  opponentJudge: Evaluator = positionScore,
  width: SearchWidth = HARD_WIDTH,
): Action | null {
  const started = width.budget ? performance.now() : 0;
  type Node = { state: GameState; actions: Action[]; score: number };
  let beam: Node[] = [{ state: withHiddenPilesShuffled(state, rng), actions: [], score: 0 }];
  const finished: Node[] = [];
  for (let depth = 0; depth < width.depth && beam.length > 0; depth++) {
    const next: Node[] = [];
    for (const node of beam) {
      for (const action of aiOptions(node.state, seat)) {
        let child: GameState;
        try {
          child = apply(node.state, action, rng).state;
        } catch {
          continue;
        }
        const entry = { state: child, actions: [...node.actions, action], score: evaluate(child, seat) + rng.nextInt(1000) / 1e6 };
        // The turn is over (or the game): this sequence is done.
        if (child.victory || currentActor(child) !== seat) finished.push(entry);
        else next.push(entry);
      }
    }
    next.sort((a, b) => b.score - a.score);
    beam = next.slice(0, width.beam);
  }
  finished.push(...beam);

  // The best plan for each first move, best first.
  const byFirst = new Map<string, Node>();
  for (const node of finished) {
    if (node.actions.length === 0) continue;
    const key = JSON.stringify(node.actions[0]);
    const held = byFirst.get(key);
    if (!held || node.score > held.score) byFirst.set(key, node);
  }
  const plans = [...byFirst.values()].sort((a, b) => b.score - a.score).slice(0, width.candidates);
  if (plans.length <= 1 || !lookahead) return plans[0]?.actions[0] ?? null;

  // The same guesses for every plan: seeds drawn once.
  const seeds = Array.from({ length: width.samples }, () => rng.nextInt(2 ** 31));
  // The first move of the best plan looking `deep` past the turn; null if the budget ran out.
  const lookPast = (deep: number): Action | null => {
    let best: { first: Action; value: number } | null = null;
    for (const plan of plans) {
      let value = plan.score;
      if (!plan.state.victory && currentActor(plan.state) !== seat) {
        let later = 0;
        for (const seed of seeds) {
          const guess = createSeededRng(seed);
          const after = nextTurn(replyTurn(plan.state, seat, guess, opponentJudge, deep), seat, guess, evaluate, deep);
          later += Math.max(-CAP, Math.min(CAP, evaluate(after, seat))) / seeds.length;
          if (deep && width.budget && performance.now() - started > width.budget) return null;
        }
        value = (1 - LOOKAHEAD) * plan.score + LOOKAHEAD * later;
      }
      if (!best || value > best.value) best = { first: plan.actions[0]!, value };
    }
    return best!.first;
  };
  return lookPast(width.deep ?? 0) ?? lookPast(0);
}

/** The opponent's reply: planned with a beam `deep` wide, else as `replyFrom`. */
function replyTurn(state: GameState, seat: PlayerId, rng: Rng, judge: Evaluator, deep = 0): GameState {
  if (!deep) return replyFrom(state, seat, rng, judge);
  const guessed = guessOpponentHand(state, seat, rng);
  return beamTurn(guessed, currentActor(guessed), rng, judge, deep);
}

/** Its own next turn: planned with a beam `deep` wide, else as `ownTurnFrom`. */
function nextTurn(state: GameState, seat: PlayerId, rng: Rng, evaluate: Evaluator, deep = 0): GameState {
  if (!deep || state.victory || currentActor(state) !== seat) return ownTurnFrom(state, seat, rng, evaluate);
  return beamTurn(state, seat, rng, evaluate, deep);
}

/**
 * The rest of `actor`'s turn planned as planTurn plans its own (a beam of partial turns, `DEPTH`
 * decisions deep): the position after the best-looking whole turn. On a position that's already
 * safe to try moves on.
 */
function beamTurn(state: GameState, actor: PlayerId, rng: Rng, evaluate: Evaluator, width: number): GameState {
  type Node = { state: GameState; score: number };
  let beam: Node[] = [{ state, score: 0 }];
  let best: Node | null = null;
  for (let depth = 0; depth < DEPTH && beam.length > 0; depth++) {
    const next: Node[] = [];
    for (const node of beam) {
      const options = aiOptions(node.state, actor);
      const win = options.find((action) => action.type === "declareVictory");
      for (const action of win ? [win] : options) {
        let child: GameState;
        try {
          child = apply(node.state, action, rng).state;
        } catch {
          continue;
        }
        const entry = { state: child, score: evaluate(child, actor) + rng.nextInt(1000) / 1e6 };
        if (child.victory || currentActor(child) !== actor) {
          if (!best || entry.score > best.score) best = entry;
        } else next.push(entry);
      }
    }
    next.sort((a, b) => b.score - a.score);
    beam = next.slice(0, width);
  }
  for (const node of beam) if (!best || node.score > best.score) best = node;
  return best?.state ?? state;
}

/** Its own next turn, each move the best-looking one step ahead. */
function ownTurnFrom(state: GameState, seat: PlayerId, rng: Rng, evaluate: Evaluator): GameState {
  let current = state;
  for (let step = 0; step < 16 && !current.victory && currentActor(current) === seat; step++) {
    const options = aiOptions(current, seat);
    if (options.length === 0) break;
    const pick = options.find((action) => action.type === "declareVictory") ?? bestNext(current, seat, options, rng, evaluate);
    try {
      current = apply(current, pick, rng).state;
    } catch {
      break;
    }
  }
  return current;
}

/**
 * The position after the opponent's turn, played as Normal would (the best move one step ahead
 * each time) from a guess at their hand.
 */
function replyFrom(state: GameState, seat: PlayerId, rng: Rng, judge: Evaluator = positionScore): GameState {
  let current = guessOpponentHand(state, seat, rng);
  for (let step = 0; step < 24 && !current.victory && currentActor(current) !== seat; step++) {
    const actor = currentActor(current);
    const options = aiOptions(current, actor);
    if (options.length === 0) break;
    const pick = options.find((action) => action.type === "declareVictory") ?? bestNext(current, actor, options, rng, judge);
    try {
      current = apply(current, pick, rng).state;
    } catch {
      break;
    }
  }
  return current;
}

/** The best-looking move one step ahead, on a position that's already safe to try moves on. */
function bestNext(state: GameState, seat: PlayerId, options: readonly Action[], rng: Rng, evaluate: Evaluator = positionScore): Action {
  let pick = options[0]!;
  let top = -Infinity;
  for (const action of options) {
    let score: number;
    try {
      score = evaluate(apply(state, action, rng).state, seat) + rng.nextInt(1000) / 1e6;
    } catch {
      continue;
    }
    if (score > top) [top, pick] = [score, action];
  }
  return pick;
}

/**
 * A copy where the opponent's face-down hand is dealt again from everything `seat` can't see
 * (their face-down cards and the draw deck). Cards they took from the Market stay: those are public.
 */
export function guessOpponentHand(state: GameState, seat: PlayerId, rng: Rng): GameState {
  const copy = withHiddenPilesShuffled(state, rng);
  const opponent = copy.players[otherPlayer(seat)];
  const hidden = opponent.hand.filter((card) => !card.faceUp);
  if (hidden.length === 0) return copy;
  const pool = [...hidden, ...copy.deck];
  shuffle(pool, rng);
  const dealt: typeof pool = [];
  const rest: typeof pool = [];
  // General Elections never stay in a hand.
  for (const card of pool) (dealt.length < hidden.length && getCard(card.cardId).kind !== CardKind.Election ? dealt : rest).push(card);
  opponent.hand = [...opponent.hand.filter((card) => card.faceUp), ...dealt];
  copy.deck = rest;
  return copy;
}

/** Options from best to worst, judged one step ahead (never empty when `options` isn't). */
function rankActions(state: GameState, seat: PlayerId, options: readonly Action[], rng: Rng, w: Weights): Action[] {
  const fair = withHiddenPilesShuffled(state, rng);
  const scored: { action: Action; score: number }[] = [];
  for (const action of options) {
    try {
      // A hair of noise so equal moves don't always resolve the same way.
      scored.push({ action, score: positionScore(apply(fair, action, rng).state, seat, w) + rng.nextInt(1000) / 1e6 });
    } catch {
      continue;
    }
  }
  if (scored.length === 0) return [options[0]!];
  return scored.sort((a, b) => b.score - a.score).map((entry) => entry.action);
}

/** A copy for trying moves on, with the piles nobody can see reshuffled. */
function withHiddenPilesShuffled(state: GameState, rng: Rng): GameState {
  const copy = cloneState(state);
  shuffle(copy.deck, rng);
  shuffle(copy.monumentDeck, rng);
  if (copy.expansion) shuffle(copy.expansion.eventDeck, rng);
  return copy;
}

function shuffle<T>(items: T[], rng: Rng): void {
  for (let index = items.length - 1; index > 0; index--) {
    const swap = rng.nextInt(index + 1);
    [items[index], items[swap]] = [items[swap]!, items[index]!];
  }
}
