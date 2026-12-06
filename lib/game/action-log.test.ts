import { buildActionLog } from "./action-log.ts";
import { apply, legalActions } from "./engine.ts";
import type { GameEvent } from "./types.ts";
import { assert, playToTurnOne, report } from "./test-helpers.ts";

// Play a few plain turns and collect every event.
{
  const { state: start, rng } = playToTurnOne(301);
  let state = start;
  const events: GameEvent[] = [];
  for (let turn = 0; turn < 6 && state.phase !== "gameOver"; turn++) {
    const actor = state.activePlayer;
    const main = legalActions(state, actor);
    const action = main.find((entry) => entry.type === "playCivil") ?? main[0]!;
    let result = apply(state, action, rng);
    events.push(...result.events);
    state = result.state;
    if (state.phase === "politics") {
      result = apply(state, { type: "endPolitics", player: actor }, rng);
      events.push(...result.events);
      state = result.state;
    }
    if (state.phase === "income") {
      result = apply(state, { type: "takeMarket", player: actor, instanceId: state.market[0]!.instanceId }, rng);
      events.push(...result.events);
      state = result.state;
    }
  }

  const log = buildActionLog(events, 0);
  assert(log.length > 0, "Turns produce log entries");
  assert(log.some((entry) => entry.kind === "play"), "Plays are logged");
  assert(log.some((entry) => entry.kind === "market"), "Market takes are logged");
  assert(
    log.every((entry) => ["main", "free", "politics", "market"].includes(entry.category)),
    "Every entry is a main action, free action, politics action, or Market move",
  );

  // Deck draws are hidden information: no entry may name a drawn card.
  const drawn = new Set(
    events.flatMap((event) => (event.type === "cardDrawn" ? [event.cardId] : [])),
  );
  const visible = new Set(
    events.flatMap((event) =>
      event.type === "civilPlayed" || event.type === "alliancePlayed" || event.type === "conspiracyPlayed"
        ? [event.cardId]
        : [],
    ),
  );
  for (const entry of log) {
    const cards = [entry.primary, ...entry.related].filter((card) => card !== null);
    for (const card of cards) {
      assert(
        !drawn.has(card.cardId) || visible.has(card.cardId),
        `Log entry "${entry.summary}" shows a card that was only drawn`,
      );
    }
  }
}

// Consequences become details of the move they followed, never entries of their own.
{
  const events: GameEvent[] = [
    // Setup is not listed.
    { type: "partiesRevealed", parties: { 0: "p1", 1: "p2" } } as unknown as GameEvent,
    // Recruit: its cost is discarded before the recruit itself.
    { type: "cardDiscarded", player: 0, instanceId: "a", cardId: "A", district: "horsard", pileOwner: 0 },
    { type: "cardDiscarded", player: 0, instanceId: "b", cardId: "B", district: "horsard", pileOwner: 0 },
    { type: "cardDiscarded", player: 0, instanceId: "c", cardId: "C", district: "horsard", pileOwner: 0 },
    { type: "partisansRecruited", player: 0, count: 1 },
    // Influence Senate: the pushed-out Senator is discarded just before the seat.
    { type: "politicsStarted", player: 0 },
    { type: "cardDiscarded", player: 0, instanceId: "s", cardId: "S", district: "smarbbit", pileOwner: 0 },
    { type: "senateInfluenced", player: 0, seatedCardId: "N", removedCardId: "S" },
    // Buy an event: the cost, the relation, and the election that follows are its details.
    { type: "incomeStarted", player: 0 },
    { type: "eventBought", player: 0, cardId: "E", use: "effect", cost: 1 },
    { type: "cardDiscarded", player: 0, instanceId: "p", cardId: "P", district: "dragonara", pileOwner: 0 },
    { type: "relationGained", player: 0, power: "north", relation: 2 },
    { type: "cardDrawn", player: 0, cardId: "SECRET" },
    { type: "electionSetAside", cardId: "G" },
    { type: "electionStarted", player: 0 },
    { type: "electionWon", player: 1, wins: 1 },
    { type: "decreeActivated", player: 1, decreeId: "D" } as unknown as GameEvent,
    { type: "turnEnded", nextPlayer: 1 },
    // Rebel Inc.: a free action whose recruit is its effect, not a main action.
    { type: "freeActionUsed", player: 1, sourceCardId: "R", ability: "rebelInc" },
    { type: "cardDiscarded", player: 1, instanceId: "x", cardId: "X", district: "shavvinne", pileOwner: 1 },
    { type: "cardDiscarded", player: 1, instanceId: "y", cardId: "Y", district: "shavvinne", pileOwner: 1 },
    { type: "cardDiscarded", player: 1, instanceId: "z", cardId: "Z", district: "shavvinne", pileOwner: 1 },
    { type: "partisansRecruited", player: 1, count: 2 },
    // East take: the Market card it takes is part of the free action.
    { type: "freeActionUsed", player: 1, sourceCardId: "T", ability: "eastTake" },
    { type: "marketTaken", player: 1, instanceId: "m", cardId: "M" },
    // Then a real main action, and a Martial Law trim that names its own discards.
    { type: "civilPlayed", player: 1, instanceId: "c1", cardId: "C1", district: "dragonara" },
    { type: "alliancesOverLimit", player: 0, district: "shavvinne", limit: 1, cardIds: ["L"] },
    { type: "cardDiscarded", player: 0, instanceId: "l", cardId: "L", district: "shavvinne", pileOwner: 0 },
    // Capitol Inc.: a proposal as a free action.
    { type: "freeActionUsed", player: 1, sourceCardId: "K", ability: "capitolInc" },
    { type: "policyProposed", player: 1, revealedCardIds: ["R1", "R2"], votes: 3, totalVotes: 5 },
    { type: "cardDiscarded", player: 1, instanceId: "r1", cardId: "R1", district: "horsard", pileOwner: 1 },
    { type: "policyChanged", district: "horsard", policyId: null, player: 1 },
  ];
  const log = buildActionLog(events, 0);
  const shape = log.map((entry) => `${entry.category}:${entry.kind}`);
  const expected = ["main:recruit", "politics:senate", "market:event", "free:ability", "free:ability", "main:play", "free:ability"];
  assert(JSON.stringify(shape) === JSON.stringify(expected), `Log groups moves: got ${shape.join(", ")}`);
  const [recruit, senate, bought, rebel, east, play, capitol] = log;
  assert(recruit!.related.map((card) => card.cardId).join() === "A,B,C", "A recruit's cost is its spent cards");
  assert(recruit!.details.length === 0, "A recruit has nothing extra to say");
  assert(senate!.details.length === 0 && senate!.related[0]?.cardId === "S", "The unseated Senator belongs to the seat");
  assert(bought!.related.map((card) => card.cardId).join() === "P", "An event's payment is its paid cards");
  assert(bought!.details.some((line) => line.includes("relation") && line.includes("now 2")), "The relation is a detail");
  assert(bought!.details.some((line) => line.includes("won the election")), "The election is a detail");
  assert(bought!.details.some((line) => line.includes("decree")), "The decree is a detail");
  assert(!JSON.stringify(log).includes("SECRET"), "Deck draws stay hidden");
  assert(rebel!.related.length === 3 && rebel!.details.some((line) => line.includes("recruited")), "Rebel Inc.'s recruit is its effect");
  assert(east!.details.some((line) => line.includes("took M")), "East take's Market card is its effect");
  assert(play!.details.some((line) => line.includes("alliance limit")), "Martial Law's trim is a detail");
  assert(!play!.details.some((line) => line.includes("discarded L.")), "The trim's discards aren't repeated");
  assert(capitol!.details.some((line) => line.includes("set Horsard to neutral with 3 of 5")), "Capitol Inc.'s proposal is its effect");
  assert(capitol!.related.map((card) => card.cardId).join() === "R1,R2", "Capitol Inc. shows the revealed cards");
}

report("Action log ok: plays and market takes logged; deck draws stay hidden.");
