import { getCard } from "../cards/catalog.ts";
import { CardKind, DecreeId, DISTRICTS, MonumentId, type DistrictId } from "../cards/schema.ts";
import {
  apply,
  declarableVictories,
  ElectionTieBreak,
  legalActions,
  meetsDecree,
  otherPlayer,
  passesDeJuresIn,
  resolveElection,
  tallyElection,
  VictoryKind,
  type CardInstance,
  type GameEvent,
  type GameState,
  type PlayerId,
  type Rng,
} from "./index.ts";
import {
  assert,
  expectIllegal,
  isKind,
  playPlainTurn,
  playToTurnOne,
  report,
  stripElections,
  takeFromDeck,
} from "./test-helpers.ts";

function civilWorth(state: GameState, value: number, district?: DistrictId): CardInstance {
  return takeFromDeck(state, (card) => {
    const def = getCard(card.cardId);
    return (
      def.kind === CardKind.Civil &&
      def.influence === value &&
      (district === undefined || def.district === district)
    );
  })[0]!;
}

/** Give `player` a clear influence lead in every district. */
function sweepDistricts(state: GameState, player: PlayerId): void {
  for (const district of DISTRICTS) {
    const card = takeFromDeck(
      state,
      (entry) => isKind(entry, CardKind.Civil) && getCard(entry.cardId).kind === CardKind.Civil &&
        (getCard(entry.cardId) as { district: DistrictId }).district === district,
    )[0]!;
    state.players[player].tableau[district].push({ ...card, faceUp: true });
  }
}

/** Start an election by putting a GE on top of the deck and playing a plain turn. */
function openElection(state: GameState, rng: Rng): GameState {
  const ges = stripElections(state);
  state.deck = [ges[0]!, ...state.deck, ...ges.slice(1)];
  return playPlainTurn(state, rng);
}

/** Play plain turns until the election resolves (Market emptied). */
function runElection(state: GameState, rng: Rng): GameState {
  let next = state;
  for (let guard = 0; guard < 40 && next.election.active && next.phase !== "gameOver"; guard++) {
    // Keep both hands short so every income step takes from the Market.
    for (const seat of next.players) seat.hand = seat.hand.slice(0, 1);
    next = playPlainTurn(next, rng);
  }
  return next;
}

// --- A revealed GE opens the phase right away; a second one only adds to the count -----
{
  const { state: start, rng } = playToTurnOne(201);
  const actor = start.activePlayer;
  const ges = stripElections(start);
  // Market refill reveals GE #1; the deck draw right after reveals GE #2.
  start.deck = [ges[0]!, ...start.deck.slice(0, 8), ges[1]!, ...start.deck.slice(8), ...ges.slice(2)];
  const state = playPlainTurn(start, rng);
  assert(state.election.active, "Election phase is active");
  assert(state.market.length === 8, `Market fills to 8, got ${state.market.length}`);
  assert(state.activePlayer === otherPlayer(actor), "Turn order unchanged: the opponent opens the election");
  assert(state.phase === "action", "Play just continues");
  assert(state.electionsOut.length >= 1, "GE set aside");
}

// --- Resolution: Market empty after a turn, winner activates decrees, order resumes --------
{
  const { state: start, rng } = playToTurnOne(211);
  const winner = start.activePlayer;
  sweepDistricts(start, winner);
  let state = openElection(start, rng);
  assert(state.election.generalElections === 1, "One GE this phase");
  state = runElection(state, rng);

  assert(!state.election.active, "Election resolved once the Market ran dry");
  assert(state.players[winner].electionWins === 1, "Winner recorded");
  assert(state.election.lastWinner === winner, "Winner becomes the incumbent");
  assert(state.phase === "decreeChoice", `Winner owes a decree, phase ${state.phase}`);
  assert(state.activePlayer === winner, "Winner chooses");
  const loser = otherPlayer(winner);
  assert(legalActions(state, loser).length === 0, "Only the winner acts now");
  const options = legalActions(state, winner);
  assert(options.length === 4 && options.every((a) => a.type === "activateDecree"), "Any of the 4 inactive decrees");

  const nextPlayer = state.pendingDecrees!.nextPlayer;
  expectIllegal(
    () => apply(state, { type: "activateDecree", player: loser, decreeId: DecreeId.Imperium }, rng),
    "Loser cannot activate",
  );
  state = apply(state, { type: "activateDecree", player: winner, decreeId: DecreeId.Imperium }, rng).state;
  assert(state.decrees.find((d) => d.id === DecreeId.Imperium)!.active, "Imperium is active");
  assert(state.phase === "action", "Back to normal play");
  assert(state.activePlayer === nextPlayer, "Normal turn order resumes");
  assert(state.market.length === 5 || state.election.active, "Market refilled to 5");
}

// --- Two GEs in one phase → two decree activations ------------------------------------
{
  const { state: start, rng } = playToTurnOne(221);
  const winner = start.activePlayer;
  sweepDistricts(start, winner);
  let state = openElection(start, rng);
  const ges = state.deck.filter((card) => isKind(card, CardKind.Election));
  state.deck = [ges[0]!, ...state.deck.filter((card) => !isKind(card, CardKind.Election)), ...ges.slice(1)];
  state = runElection(state, rng);
  assert(state.pendingDecrees?.remaining === 2, `Two decrees owed, got ${state.pendingDecrees?.remaining}`);
  state = apply(state, { type: "activateDecree", player: winner, decreeId: DecreeId.Profectus }, rng).state;
  assert(state.phase === "decreeChoice", "Still one to go");
  state = apply(state, { type: "activateDecree", player: winner, decreeId: DecreeId.Academia }, rng).state;
  assert(state.phase === "action", "Done choosing");
}

// --- More decrees owed than are left inactive: the extras are forgotten -------------------
// (Rulebook: the winner activates as many inactive decrees as General Elections set aside,
// "extras beyond the remaining inactive decrees are forgotten". Joe asked, 2026-11-28.)
{
  const { state: start, rng } = playToTurnOne(221);
  const winner = start.activePlayer;
  sweepDistricts(start, winner);
  for (const decree of start.decrees) decree.active = decree.id !== DecreeId.Academia;
  let state = openElection(start, rng);
  const ges = state.deck.filter((card) => isKind(card, CardKind.Election));
  state.deck = [ges[0]!, ...state.deck.filter((card) => !isKind(card, CardKind.Election)), ...ges.slice(1)];
  state = runElection(state, rng);
  assert(state.pendingDecrees?.remaining === 1, `Two General Elections, one inactive decree: one owed, got ${state.pendingDecrees?.remaining}`);
  const options = legalActions(state, winner);
  assert(options.length === 1 && options[0]!.type === "activateDecree" && options[0]!.decreeId === DecreeId.Academia, "Only the inactive decree is offered");
  state = apply(state, { type: "activateDecree", player: winner, decreeId: DecreeId.Academia }, rng).state;
  assert(state.phase === "action" && state.pendingDecrees === null, "Then the election ends");
}
{
  const { state: start, rng } = playToTurnOne(222);
  const winner = start.activePlayer;
  sweepDistricts(start, winner);
  for (const decree of start.decrees) decree.active = true;
  let state = openElection(start, rng);
  state = runElection(state, rng);
  assert(!state.election.active, "The election resolved");
  assert(state.election.lastWinner === winner, "Won by the swept player");
  assert(state.pendingDecrees === null && state.phase === "action", "All four decrees active: no decree to choose, the election just ends");
  assert(state.decrees.every((decree) => decree.active), "…and every decree stays active");
}

// --- Tie-breaks -------------------------------------------------------------------
{
  const { state } = playToTurnOne(231);
  const first = state.firstPlayer!;
  const tie = tallyElection(state);
  assert(tie.tieBreak === ElectionTieBreak.FirstPlayer && tie.winner === first, "Empty board: first player wins the first election");
  state.election.lastWinner = otherPlayer(first);
  assert(tallyElection(state).winner === otherPlayer(first), "Later: the incumbent wins ties");

  const [d1, d2] = state.districtOrder;
  state.players[0].tableau[d1!].push(civilWorth(state, 9, d1));
  state.players[1].tableau[d2!].push(civilWorth(state, 8, d2), civilWorth(state, 3, d2));
  const byCards = tallyElection(state);
  assert(byCards.tieBreak === ElectionTieBreak.Electors, "1–1 electorates: compare cards in won electorates");
  assert(byCards.winner === 1, "Two cards beat one");

  // The tally event names each electorate's winner (the election screen reveals them one by one).
  const events: GameEvent[] = [];
  state.election.active = true;
  state.election.generalElections = 1;
  resolveElection(state, 0, events);
  const tallied = events.find((event) => event.type === "electionTallied");
  assert(tallied?.type === "electionTallied", "Resolving an election reports its tally");
  for (const district of state.districtOrder) {
    assert(tallied.districts?.[district] === byCards.districts[district].winner, `Tally event names the ${district} winner`);
  }
  assert(tallied.lords === byCards.lords.winner, "Tally event names the Lords winner");
  assert(tallied.districts?.[d1!] === 0 && tallied.districts?.[d2!] === 1, "Each side won its district");
}

// --- Final election ends the game with Civil Victory ---------------------------------
{
  const { state: start, rng } = playToTurnOne(241);
  const winner = start.activePlayer;
  sweepDistricts(start, winner);
  const ges = stripElections(start);
  start.electionsOut = ges.slice(1).map((card) => ({ ...card, faceUp: true }));
  start.deck = [ges[0]!, ...start.deck];
  let state = playPlainTurn(start, rng);
  state = runElection(state, rng);
  assert(state.phase === "gameOver", "Final election ends the game");
  assert(state.victory?.kind === VictoryKind.Civil && state.victory.player === winner, "Final election winner takes Civil");
}

// --- Hospitaller Chapel (base game, Joe 2026-12-04) -----------------------------------------
// "You always win Civil Victory. If you have 2+ monuments more than opponent, you may declare
// Cultural Victory." Ruled with Ian: its owner wins Civil when the final election is over,
// whoever won it. (It replaced Roman Basilica, and its "3rd election" win, in base games.)
{
  const chapelGame = (seed: number, winner: "owner" | "rival", outBefore: number, thisElection: number) => {
    const { state } = playToTurnOne(seed);
    const owner = state.activePlayer;
    const rival = otherPlayer(owner);
    state.players[owner].monuments = [
      { instanceId: MonumentId.HospitallerChapel, cardId: MonumentId.HospitallerChapel, faceUp: true },
    ];
    sweepDistricts(state, winner === "owner" ? owner : rival);
    const ges = stripElections(state);
    state.electionsOut = ges.slice(0, outBefore + thisElection).map((card) => ({ ...card, faceUp: true }));
    state.election.active = true;
    state.election.generalElections = thisElection;
    resolveElection(state, rival, []);
    return { state, owner, rival };
  };

  let game = chapelGame(251, "owner", 2, 1);
  assert(game.state.victory === null, "Winning the 3rd election no longer wins Civil (that was the old Roman Basilica)");
  game = chapelGame(256, "rival", 3, 1);
  assert(
    game.state.victory?.kind === VictoryKind.Civil && game.state.victory.player === game.owner,
    "Final election over: the Chapel's owner wins Civil, whoever won the election",
  );
  game = chapelGame(258, "owner", 3, 1);
  assert(game.state.victory?.player === game.owner, "…and of course when they won it too");

  const { state } = playToTurnOne(257);
  const owner = state.activePlayer;
  const rival = otherPlayer(owner);
  const built = (id: string) => ({ instanceId: id, cardId: id, faceUp: true });
  state.players[owner].monuments = [built(MonumentId.HospitallerChapel), built(MonumentId.DragonGate)];
  state.phase = "politics";
  assert(
    !declarableVictories(state, owner).some((v) => v.kind === VictoryKind.Civil),
    "Nothing to declare: the Chapel wins Civil automatically",
  );
  assert(declarableVictories(state, owner).some((v) => v.kind === VictoryKind.Cultural), "Chapel owner, 2 monuments ahead: Cultural Victory (base game)");
  state.players[rival].monuments = [built(MonumentId.ModelSociety)];
  assert(!declarableVictories(state, owner).some((v) => v.kind === VictoryKind.Cultural), "Only 1 ahead: no Cultural Victory");
  state.players[owner].monuments = [built(MonumentId.DragonGate), built(MonumentId.SpaceAgency)];
  state.players[rival].monuments = [];
  assert(!declarableVictories(state, owner).some((v) => v.kind === VictoryKind.Cultural), "Without the Chapel, a base game has no Cultural Victory");
}

// --- De Jures per district (empty districts fail for both: Joe via Ian, 2026-11-17) ------------------
{
  const { state } = playToTurnOne(261);
  const [d1, d2, d3, d4] = state.districtOrder as [DistrictId, DistrictId, DistrictId, DistrictId];
  assert(!passesDeJuresIn(state, 0, d1) && !passesDeJuresIn(state, 1, d1), "Nobody has civil cards: both fail");
  state.players[0].tableau[d1].push(civilWorth(state, 4, d1));
  assert(passesDeJuresIn(state, 0, d1), "Only you have civil cards: you pass");
  assert(!passesDeJuresIn(state, 1, d1), "No civil cards while the opponent has some: fail");
  state.players[1].tableau[d1].push(civilWorth(state, 4, d1));
  assert(passesDeJuresIn(state, 0, d1) && passesDeJuresIn(state, 1, d1), "Tied lowest: both pass");
  state.players[1].tableau[d1].push(civilWorth(state, 3, d1));
  assert(!passesDeJuresIn(state, 0, d1) && passesDeJuresIn(state, 1, d1), "Lower card wins the district");

  assert(!meetsDecree(state, 1, DecreeId.DeJures), "Player 2 fails with three empty districts");
  state.players[1].tableau[d2].push(civilWorth(state, 5, d2));
  state.players[1].tableau[d3].push(civilWorth(state, 5, d3));
  state.players[1].tableau[d4].push(civilWorth(state, 5, d4));
  assert(meetsDecree(state, 1, DecreeId.DeJures), "Player 2 passes with a civil card in all four, lowest or tied");
  assert(!meetsDecree(state, 0, DecreeId.DeJures), "Player 1 fails d1 (higher card) and the empty districts");
  state.players[0].tableau[d2].push(civilWorth(state, 4, d2));
  assert(!meetsDecree(state, 1, DecreeId.DeJures), "Player 2 now fails d2 (5 against 4)");
}

// --- Profectus: 5+ more total support (Joe's updated cards: 7+ to 4+ on 2026-11-16, 5+ on 2026-11-26) ---
{
  const { state } = playToTurnOne(262);
  const [d1, d2] = state.districtOrder as [DistrictId, DistrictId];
  for (const player of [0, 1] as const) for (const district of DISTRICTS) state.players[player].support[district] = [];
  // Any cards count toward support; take them from the deck.
  const pile = (count: number) => state.deck.splice(0, count).map((card) => ({ ...card, faceUp: true }));
  state.players[0].support[d1] = pile(2);
  state.players[0].support[d2] = pile(2);
  state.players[1].support[d1] = pile(1);
  assert(!meetsDecree(state, 0, DecreeId.Profectus), "A lead of 3 isn't enough");
  state.players[0].support[d2].push(...pile(1));
  assert(!meetsDecree(state, 0, DecreeId.Profectus), "Nor is a lead of 4");
  state.players[0].support[d1].push(...pile(1));
  assert(meetsDecree(state, 0, DecreeId.Profectus), "A lead of 5 across districts meets Profectus");
  assert(!meetsDecree(state, 1, DecreeId.Profectus), "…and the trailing player doesn't");
}

report("Election ok: GE opens phase (Market 8, order unchanged), resolution, decree choice, tie-breaks, final Civil, Hospitaller Chapel (Civil at the end, Cultural), De Jures, Profectus.");
