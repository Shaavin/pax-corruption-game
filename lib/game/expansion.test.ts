/** Legacy & Diplomacy: setup, the event Market, buying, every event effect, victories, election rows. */
import { getCard } from "../cards/catalog.ts";
import { EVENTS, getEvent, WORLD_POWERS, type EventCard } from "../cards/expansion.ts";
import { CardKind, DecreeId, District, MonumentId, PartyId, PolicyId, type DistrictId } from "../cards/schema.ts";
import { simulate } from "./diagnostics.ts";
import { eventCost, liveEventCost, marketRows, openElectionIfNeeded, removeFromMarket, replenishMarket, resetMarketAfterElection, snapshotMarket } from "./draw.ts";
import { apply, currentActor, legalActions } from "./engine.ts";
import { handLimit } from "./abilities.ts";
import { buyEventActions } from "./events.ts";
import { networkDistricts, syncNetworks } from "./network.ts";
import { freeActions } from "./free-actions.ts";
import { playerDistrictInfluence } from "./influence.ts";
import { canRecruitIn, recruitBlockReason } from "./main.ts";
import { newReplay, replayRecord, stepReplay, toRecord, type Replay } from "./record.ts";
import { convincedSenators, proposalDistricts } from "./senate.ts";
import { activeDecrees, inactiveDecrees } from "./decrees.ts";
import { createSeededRng } from "./rng.ts";
import { Phase, VictoryKind, type Action, type CardInstance, type GameEvent, type GameState, type PlayerId } from "./types.ts";
import { declarableVictories, militaryLead, privateSymbols, sharedSymbols } from "./victory.ts";
import { isEventCard, supportCount, supportZeroedBy, victoryActive } from "./world.ts";
import { assert, expectIllegal, report } from "./test-helpers.ts";

const rng = createSeededRng(99);
const chooser = createSeededRng(4242);

function start(seed: number, foreignInfluence = false): Replay {
  let replay = newReplay(seed, { expansion: true, foreignInfluence });
  while (replay.state.phase === Phase.Setup) {
    replay = stepReplay(replay, legalActions(replay.state, currentActor(replay.state))[0]!);
  }
  return replay;
}

const event = (name: string): EventCard => EVENTS.find((entry) => entry.name === name)!;
const inst = (def: EventCard): CardInstance => ({ instanceId: `ev-${def.id}`, cardId: def.id, faceUp: true });

/** Put an event into effect directly (bypassing the Market), owned by `owner`. */
function inEffect(state: GameState, name: string, owner: PlayerId | null = 0): void {
  state.expansion!.commonArea.push({ card: inst(event(name)), owner });
}

function card(state: GameState, predicate: (id: string) => boolean): CardInstance {
  const index = state.deck.findIndex((entry) => predicate(entry.cardId));
  return state.deck.splice(index, 1)[0]!;
}
const civilOf = (district: DistrictId, value?: number) => (id: string) => {
  const def = getCard(id);
  return def.kind === CardKind.Civil && def.district === district && (value === undefined || def.influence === value);
};

// --- Setup --------------------------------------------------------------------------------
{
  const { state } = start(1);
  const x = state.expansion!;
  assert(x.eventDeck.length === 28, `Event deck 28, got ${x.eventDeck.length}`);
  assert(x.box.length === 12, `12 events removed at setup, got ${x.box.length}`);
  assert(x.eventDeck.filter((c) => getEvent(c.cardId).legacy).length === 8, "All 8 legacy events are in the deck");
  for (const power of WORLD_POWERS) {
    const removed = x.box.filter((c) => getEvent(c.cardId).power === power);
    assert(removed.length === 3 && removed.every((c) => !getEvent(c.cardId).legacy), `3 regular ${power} events removed`);
  }
  assert(x.activeVictories.length === 0, "Expansion victories start inactive");
  assert(state.market.length === 5 && !state.market.some(isEventCard), "Market starts with 5 non-event cards");
  const fi = start(1, true).state.expansion!;
  assert(fi.commonArea.length === 3 && fi.commonArea.every((p) => p.owner === null), "Foreign Influence: 3 events in play, no owner");
  assert(fi.eventDeck.length === 28, "Foreign Influence: the event deck is still 20 regular + 8 legacy");
  // The 3 come from the 12 removed events (Ian, 2026-11-15); the other 9 stay in the box.
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const setup = start(seed, true).state.expansion!;
    const plain = start(seed, false).state.expansion!;
    const startedIds = setup.commonArea.map((p) => p.card.cardId);
    assert(setup.box.length === 9, `Foreign Influence: 9 removed events stay in the box (seed ${seed})`);
    assert(startedIds.every((id) => !getEvent(id).legacy), "Foreign Influence: never a legacy event");
    const removedIds = new Set([...startedIds, ...setup.box.map((c) => c.cardId)]);
    for (const power of WORLD_POWERS) {
      assert([...removedIds].filter((id) => getEvent(id).power === power).length === 3, `3 ${power} events removed (seed ${seed})`);
    }
    assert(!setup.eventDeck.some((c) => startedIds.includes(c.cardId)), "Foreign Influence: starting events aren't in the deck");
    assert(
      plain.eventDeck.map((c) => c.cardId).join() === setup.eventDeck.map((c) => c.cardId).join(),
      "Foreign Influence doesn't change the event deck",
    );
  }
  // Base games are untouched.
  assert(newReplay(1).state.expansion === null, "Base game has no expansion state");
}

// --- Victories inactive / activated ---------------------------------------------------------
{
  const { state } = start(2);
  state.players[0].partisans = 5;
  state.players[1].partisans = 0;
  assert(!declarableVictories(state, 0).some((v) => v.kind === VictoryKind.Military), "Military is inactive until activated");
  state.expansion!.activeVictories.push("military");
  assert(declarableVictories(state, 0).some((v) => v.kind === VictoryKind.Military), "Activated Military can be declared");
  inEffect(state, "Morph Wizards");
  inEffect(state, "Neighborhoods");
  assert(militaryLead(state) === 5, `Military +1 events stack (3 + 2), got ${militaryLead(state)}`);
  state.players[0].partisans = 4;
  assert(!declarableVictories(state, 0).some((v) => v.kind === VictoryKind.Military), "Lead of 4 < 5 needed");

  state.expansion!.activeVictories.push("cultural", "diplomatic");
  state.players[0].monuments = [{ instanceId: "m1", cardId: MonumentId.DragonGate, faceUp: true }, { instanceId: "m2", cardId: MonumentId.IntelNetwork, faceUp: true }];
  state.players[1].monuments = [];
  assert(declarableVictories(state, 0).some((v) => v.kind === VictoryKind.Cultural), "Cultural: 2+ more monuments");
  state.expansion!.relations[0] = { north: 2, south: 1, east: 1, west: 0 };
  state.expansion!.relations[1] = { north: 1, south: 0, east: 0, west: 0 };
  assert(declarableVictories(state, 0).some((v) => v.kind === VictoryKind.Diplomatic), "Diplomatic: higher with 3 of 4");
  state.expansion!.relations[1].east = 1;
  assert(!declarableVictories(state, 0).some((v) => v.kind === VictoryKind.Diplomatic), "A tie doesn't count as higher");
  // Civil and Political are always active.
  assert(newReplay(3).state.expansion === null, "sanity");
}

// --- West, South, North effects --------------------------------------------------------------
{
  const { state } = start(4);
  const horsard = state.players[0].support[District.Horsard];
  horsard.push(card(state, civilOf(District.Horsard)), card(state, civilOf(District.Horsard)));
  state.players[0].tableau[District.Horsard].push(card(state, civilOf(District.Horsard)));
  const before = playerDistrictInfluence(state, 0, District.Horsard).total;
  assert(supportCount(state, 0, District.Horsard) === 2 && canRecruitIn(state, 0, District.Horsard), "Support 2 before");
  inEffect(state, "Agents in Power"); // West: Horsard support remains at zero
  assert(supportCount(state, 0, District.Horsard) === 0, "West: support counts as 0");
  assert(!canRecruitIn(state, 0, District.Horsard), "West: no Recruit precondition with zeroed support");
  assert(playerDistrictInfluence(state, 0, District.Horsard).total === before - 2, "West: influence loses the support");
  // The player sees cards in the pile, so the block reason must name the event, not "needs a card".
  assert(supportZeroedBy(state, District.Horsard) === "Agents in Power", "West: the zeroing event is named");
  assert(supportZeroedBy(state, District.Dragonara) === null, "West: other districts are not zeroed");
  const savedHand = state.players[0].hand;
  state.players[0].hand = [card(state, civilOf(District.Horsard)), card(state, civilOf(District.Horsard)), card(state, civilOf(District.Horsard))];
  const reason = recruitBlockReason(state, 0);
  assert(reason !== null && reason.includes("Agents in Power") && reason.includes("Horsard"), `West: recruit reason names the event, got ${reason}`);
  state.players[0].hand = savedHand;
  state.expansion!.commonArea = [];
  inEffect(state, "Migrant Voters"); // South: Horsard influence reduced to support
  assert(playerDistrictInfluence(state, 0, District.Horsard).total === 2, "South: influence equals support");

  // South drops Populist Forum's doubling too: strictly the support count (Joe, 2026-11-15).
  state.expansion!.commonArea = [];
  state.policy[District.Dragonara] = PolicyId.DragonaraB; // Populist Forum
  state.players[0].support[District.Dragonara].push(card(state, civilOf(District.Dragonara)), card(state, civilOf(District.Dragonara)));
  const doubled = playerDistrictInfluence(state, 0, District.Dragonara).support;
  assert(doubled === 2 * supportCount(state, 0, District.Dragonara), "Populist Forum doubles support influence");
  inEffect(state, "Digital Electors"); // South: Dragonara influence reduced to support
  assert(
    playerDistrictInfluence(state, 0, District.Dragonara).total === supportCount(state, 0, District.Dragonara),
    "South: Populist Forum's doubling drops out",
  );
  state.policy[District.Dragonara] = null;

  // South (Joe, 2026-11-26): "Dragonara cards now convince all Dragonara Senators": any revealed
  // Dragonara card convinces every Dragonara Senator, conspiracies included; nothing without one.
  state.expansion!.commonArea = [];
  const byName = (name: string) => card(state, (id) => getCard(id).name === name);
  state.senate = [byName("Tinkers"), byName("Broken Chains"), ...state.senate.slice(2)];
  // A Dragonara civil below Tinkers' 5.
  const low = card(state, (id) => {
    const def = getCard(id);
    return def.kind === CardKind.Civil && def.district === District.Dragonara && def.influence < 5;
  });
  assert(getCard(low.cardId).name !== "Tinkers" && "district" in getCard(low.cardId), "A low Dragonara civil to reveal");
  assert(!convincedSenators(state, [low.cardId]).includes(0), "Without South, a lower civil doesn't convince");
  inEffect(state, "Thunder Bail-out");
  assert(!convincedSenators(state, []).some((index) => index < 2), "South: still nothing convinced without a reveal");
  const convinced = convincedSenators(state, [low.cardId]);
  assert(convinced.includes(0), "South: a low Dragonara card convinces a higher Dragonara civil Senator");
  assert(convinced.includes(1), "South: …and the Dragonara conspiracy Senator too");
  const unrelated = card(state, civilOf(District.Horsard));
  assert(!proposalDistricts(state, [unrelated.cardId]).has(District.Dragonara), "South opens Dragonara only through a Dragonara reveal");
  assert(proposalDistricts(state, [low.cardId]).has(District.Dragonara), "…which it does");

  // North: decree flips while in effect, activation flips the printed side.
  state.expansion!.commonArea = [];
  assert(!activeDecrees(state).includes(DecreeId.Academia), "Academia starts inactive");
  inEffect(state, "Science Guild");
  assert(activeDecrees(state).includes(DecreeId.Academia), "North: Academia shows active while flipped");
  assert(!inactiveDecrees(state).includes(DecreeId.Academia), "…so it can't be activated");
  state.expansion!.commonArea = [];
  assert(!activeDecrees(state).includes(DecreeId.Academia), "Flips back when the event leaves");
}

// --- West icons ---------------------------------------------------------------------------------
{
  const { state } = start(5);
  const party = state.players[0].partyId!;
  const partyMonumentDistrict = (getCard((getCard(party) as { guaranteedMonumentId: string }).guaranteedMonumentId) as { district: DistrictId }).district;
  const symbolsBefore = Object.values(privateSymbols(state, 0)).reduce((a, b) => a + b, 0);
  const west = EVENTS.find((e) => !e.legacy && e.effect.type === "disableIcons" && e.effect.district === partyMonumentDistrict)!;
  inEffect(state, west.name);
  const symbolsAfter = Object.values(privateSymbols(state, 0)).reduce((a, b) => a + b, 0);
  assert(symbolsAfter === symbolsBefore - 1, "West: the party symbol of that district's color stops counting");
  state.policy[District.Smarbbit] = PolicyId.SmarbbitA;
  const shared = Object.values(sharedSymbols(state)).reduce((a, b) => a + b, 0);
  inEffect(state, "Social Corporatism"); // Smarbbit icons
  assert(Object.values(sharedSymbols(state)).reduce((a, b) => a + b, 0) === shared - 1, "West: the district's policy symbol stops counting");
}

// --- The Market: event arrival, cost, last-2 removal, buying ------------------------------------
{
  let replay = start(6);
  // Play turns until an event shows up in the Market.
  for (let i = 0; i < 6 && !replay.state.market.some(isEventCard); i++) replay = plainTurn(replay);
  const state = replay.state;
  const ev = state.market.find(isEventCard);
  assert(ev, "An event enters the Market at the first income refill");
  assert(state.market.filter(isEventCard).length <= 2, "At most 2 events in the Market");
  const index = state.market.indexOf(ev!);
  const live = state.market.slice(index + 1).filter((c) => !isEventCard(c)).length;
  assert(eventCost(state, ev!.instanceId) === live, "Cost = non-event cards to its right");
}

// A later event in the row never adds to an earlier event's cost.
{
  const { state } = start(14);
  const first = inst(event("Railway Bonds"));
  const second = inst(event("Private Islands"));
  const mains = state.market.filter((c) => !isEventCard(c)).slice(0, 3);
  state.market = [mains[0]!, first, mains[1]!, second, mains[2]!];
  snapshotMarket(state);
  assert(eventCost(state, first.instanceId) === 2, `Earlier event: 2 main cards to its right, the later event not counted (got ${eventCost(state, first.instanceId)})`);
  assert(eventCost(state, second.instanceId) === 1, "Later event: 1 main card to its right");
}

// Buy for effect: relation, payment to support piles, draw a card.
{
  const { state } = start(7);
  const def = event("Migrant Voters");
  const evCard = inst(def);
  state.expansion!.eventDeck = state.expansion!.eventDeck.filter((c) => c.cardId !== def.id);
  state.market.splice(2, 0, evCard); // two non-event cards to its right
  snapshotMarket(state);
  const me = state.activePlayer;
  state.phase = Phase.Income;
  state.players[me].hand = state.players[me].hand.slice(0, 3);
  const pay = state.players[me].hand.slice(0, 3).map((c) => c.instanceId);
  assert(eventCost(state, evCard.instanceId) === 3, `Cost 3, got ${eventCost(state, evCard.instanceId)}`);
  expectIllegal(() => apply(state, { type: "buyEvent", player: me, instanceId: evCard.instanceId, payIds: pay.slice(0, 2), use: "effect" }, rng), "Underpaying");
  const supportBefore = Object.values(state.players[me].support).flat().length;
  const out = apply(state, { type: "buyEvent", player: me, instanceId: evCard.instanceId, payIds: pay, use: "effect" }, rng).state;
  const x = out.expansion!;
  assert(x.commonArea.some((p) => p.card.cardId === def.id && p.owner === me), "Bought event is in the common area");
  assert(x.relations[me].south === 1, "+1 South relation");
  const supportAfter = Object.values(out.players[me].support).flat().length;
  assert(supportAfter >= supportBefore + 3 || out.pending.length > 0, "Payment goes to support piles");
  assert(out.players[me].hand.length >= 1, "Effect purchase draws a card");
}

// Buy as civil: it lands in the buyer's lane as a civil card with its value; a conspiracy discard boxes it.
{
  const { state } = start(8);
  const def = event("World Factory") as Extract<EventCard, { legacy: false }>;
  const evCard = inst(def);
  state.expansion!.eventDeck = state.expansion!.eventDeck.filter((c) => c.cardId !== def.id);
  state.market.push(evCard);
  snapshotMarket(state);
  const me = state.activePlayer;
  state.phase = Phase.Income;
  state.players[me].hand = state.players[me].hand.slice(0, 2);
  const out = apply(state, { type: "buyEvent", player: me, instanceId: evCard.instanceId, payIds: [], use: "civil" }, rng).state;
  const lane = out.players[me].tableau[District.Dragonara];
  assert(lane.some((c) => c.cardId === def.id), "Civil side lands in its district");
  const civil = getCard(def.id);
  assert(civil.kind === CardKind.Civil && civil.influence === 11 && civil.name === "Kawasaki Energy", "Catalogued as its civil side");
  assert(playerDistrictInfluence(out, me, District.Dragonara).civil >= 11, "Counts its value as influence");
}

// Legacy: activate a victory; discard that power's events everywhere (into the box).
{
  const { state } = start(9);
  const me = state.activePlayer;
  inEffect(state, "Railway Bonds", 1);
  state.players[me].tableau[District.Horsard].push(inst(event("Private Islands")));
  const legacyDef = EVENTS.find((e) => e.legacy && e.power === "east")!;
  const legacyCard = inst(legacyDef);
  state.expansion!.eventDeck = state.expansion!.eventDeck.filter((c) => c.cardId !== legacyDef.id);
  state.market.push(legacyCard);
  snapshotMarket(state);
  state.phase = Phase.Income;
  state.players[me].hand = state.players[me].hand.slice(0, 2);
  const uses = buyEventActions(state, me).filter((a) => a.instanceId === legacyCard.instanceId).map((a) => a.use + (a.victory ?? ""));
  assert(uses.includes("legacyDiscard") && uses.includes("legacyActivatediplomatic"), "Legacy offers discard or activation");
  const activated = apply(state, { type: "buyEvent", player: me, instanceId: legacyCard.instanceId, payIds: [], use: "legacyActivate", victory: "diplomatic" }, rng).state;
  assert(activated.expansion!.activeVictories.includes("diplomatic"), "Legacy activates the chosen victory");
  assert(activated.expansion!.box.some((c) => c.cardId === legacyDef.id), "Legacy events leave the game once played");
  const discarded = apply(state, { type: "buyEvent", player: me, instanceId: legacyCard.instanceId, payIds: [], use: "legacyDiscard" }, rng).state;
  assert(!discarded.expansion!.commonArea.some((p) => getEvent(p.card.cardId).power === "east"), "East effects removed");
  assert(!discarded.players[me].tableau[District.Horsard].some(isEventCard), "East civil-side events removed from lanes");
  assert(discarded.expansion!.box.some((c) => c.cardId === event("Private Islands").id), "…into the box, not a support pile");
}

// Only events left at income (Ian, 2026-11-15): an affordable one must be bought; if none is,
// the player loses the Market take but still draws from the deck.
{
  const setUp = (seed: number, handSize: number) => {
    const { state } = start(seed);
    const me = state.activePlayer;
    const ev = inst(event("Magic Realms"));
    state.expansion!.eventDeck = state.expansion!.eventDeck.filter((c) => c.cardId !== ev.cardId);
    const mains = state.market.filter((c) => !isEventCard(c)).slice(0, 2);
    state.market = [ev, ...mains];
    snapshotMarket(state); // costs 2 for the whole turn
    state.market = [ev]; // both main cards left the Market during the turn (East take, State Enterprise)
    state.players[me].hand = state.players[me].hand.slice(0, handSize);
    state.phase = Phase.Politics;
    return { state, me, ev };
  };
  {
    const { state, me, ev } = setUp(18, 3);
    const out = apply(state, { type: "endPolitics", player: me }, rng).state;
    assert(out.phase === Phase.Income, "Only events, one affordable: income stops for the purchase");
    const options = legalActions(out, me).filter((a) => a.type !== "toNetwork" && a.type !== "fromNetwork");
    assert(options.length > 0 && options.every((a) => a.type === "buyEvent" && a.instanceId === ev.instanceId), "…and buying it is the only way on");
  }
  {
    const { state, me } = setUp(19, 1);
    const handBefore = state.players[me].hand.length;
    const out = apply(state, { type: "endPolitics", player: me }, rng).state;
    assert(out.activePlayer !== me, "Only events, none affordable: no Market take, the turn moves on");
    assert(out.players[me].hand.length === handBefore + 1, "…but the player still draws from the deck");
  }
}

// South with nothing revealed (2026-11-26): no longer passes. One Dragonara card, however low,
// convinces the whole Dragonara Senate; a second one would convince the same Senators.
{
  const { state } = start(20);
  const me = state.activePlayer;
  const byName = (name: string) => card(state, (id) => getCard(id).name === name);
  state.senate = ["Tinkers", "Dune Clans", "Gardeners", "Runes Tavern", "Broken Chains"].map(byName);
  assert(state.senate.every((c) => { const def = getCard(c.cardId); return "district" in def && def.district === District.Dragonara; }), "An all-Dragonara Senate");
  state.policy[District.Dragonara] = null;
  state.phase = Phase.Politics;
  const lowDragonara = (id: string) => {
    const def = getCard(id);
    return def.kind === CardKind.Civil && def.district === District.Dragonara && def.influence <= 4;
  };
  const low = { ...card(state, lowDragonara), faceUp: false };
  const other = { ...card(state, lowDragonara), faceUp: false };
  state.players[me].hand = [low, other];
  inEffect(state, "Thunder Bail-out");
  const noReveal = { type: "proposePolicy" as const, player: me, revealIds: [], discardId: null, district: District.Dragonara, policyId: PolicyId.DragonaraA };
  expectIllegal(() => apply(state, noReveal, rng), "South: a proposal still needs a revealed card");
  assert(!legalActions(state, me).some((a) => a.type === "proposePolicy" && a.revealIds.length === 0), "…and none without one is offered");
  expectIllegal(
    () => apply(state, { ...noReveal, revealIds: [low.instanceId, other.instanceId], discardId: low.instanceId }, rng),
    "Two Dragonara reveals convince the same Senators",
  );
  const out = apply(state, { ...noReveal, revealIds: [low.instanceId], discardId: low.instanceId }, rng).state;
  assert(out.policy[District.Dragonara] === PolicyId.DragonaraA, "One low Dragonara card passes the policy");
  assert(!out.players[me].hand.some((c) => c.instanceId === low.instanceId), "…and is discarded");
}

// Events are played at once, so buying one needs no room in hand (Ian, 2026-11-16). At the
// limit, income stops only for an affordable event; the player may buy it or pass, but not
// take a Market card.
{
  const { state } = start(10);
  const def = event("Magic Realms");
  state.market.push(inst(def));
  snapshotMarket(state);
  const me = state.activePlayer;
  while (state.players[me].hand.length < handLimit(state, me)) state.players[me].hand.push(state.deck.shift()!);
  state.phase = Phase.Politics;
  const atIncome = apply(state, { type: "endPolitics", player: me }, rng).state;
  assert(atIncome.phase === Phase.Income && atIncome.activePlayer === me, "Full hand, affordable event: income stops for it");
  const options = legalActions(atIncome, me).filter((a) => a.type !== "toNetwork" && a.type !== "fromNetwork");
  assert(options.some((a) => a.type === "buyEvent"), "…an event can be bought at the hand limit");
  assert(options.some((a) => a.type === "passIncome"), "…or passed on");
  assert(!options.some((a) => a.type === "takeMarket"), "…but no Market card can be taken");
  const marketCard = atIncome.market.find((c) => !isEventCard(c))!;
  expectIllegal(() => apply(atIncome, { type: "takeMarket", player: me, instanceId: marketCard.instanceId }, rng), "Market take at the hand limit");
  const bought = apply(atIncome, options.find((a) => a.type === "buyEvent")!, rng).state;
  assert(bought.activePlayer !== me || bought.phase !== Phase.Income, "Buying at the limit finishes income");
  const passed = apply(atIncome, { type: "passIncome", player: me }, rng).state;
  assert(passed.activePlayer !== me, "Passing at the limit ends the turn");
  assert(passed.players[me].hand.length === handLimit(passed, me), "…with no draw (the hand is full)");

  // Under the limit nothing changes: no passing.
  const roomy = structuredClone(atIncome);
  roomy.players[me].hand.pop();
  assert(!legalActions(roomy, me).some((a) => a.type === "passIncome"), "With room in hand there's no pass");
  expectIllegal(() => apply(roomy, { type: "passIncome", player: me }, rng), "Passing with room in hand");

  // Full hand and nothing affordable: income skips straight past, as before.
  const broke = structuredClone(state);
  broke.market = broke.market.filter((c) => !isEventCard(c));
  const skipped = apply(broke, { type: "endPolitics", player: me }, rng).state;
  assert(skipped.activePlayer !== me, "Full hand, no event: income is skipped");
}

// --- East ---------------------------------------------------------------------------------------
{
  const { state } = start(11);
  const me = state.activePlayer;
  inEffect(state, "Private Islands", me); // Enable network in Horsard
  const horsardCard = card(state, civilOf(District.Horsard));
  state.players[me].hand.push(horsardCard);
  const toNetwork = legalActions(state, me).find((a) => a.type === "toNetwork" && a.instanceIds[0] === horsardCard.instanceId);
  assert(toNetwork, "East: Horsard cards can go into the network");
  const out = apply(state, toNetwork!, rng).state;
  assert(out.players[me].network.length === 1, "The network holds the card");
  assert(legalActions(out, me).some((a) => a.type === "playCivil" && a.instanceId === horsardCard.instanceId), "Revealed cards are usable as if in hand");
  // Not the opponent's: East is exclusive.
  const other = me === 0 ? 1 : 0;
  out.players[other].hand.push(card(out, civilOf(District.Horsard)));
  assert(!networkDistricts(out, other).includes(District.Horsard), "East's network is exclusive to its buyer");

  // Confirmed with Joe (2026-11-14): if the East event leaves play, revealed cards go straight
  // back to the hand, even past the hand limit. No discard; income draws wait until under it.
  const over = structuredClone(out);
  while (over.players[me].hand.length < handLimit(over, me)) over.players[me].hand.push(over.deck.shift()!);
  over.expansion!.commonArea = [];
  syncNetworks(over, []);
  assert(over.players[me].network.length === 0, "East gone: the network empties");
  assert(over.players[me].hand.some((c) => c.instanceId === horsardCard.instanceId), "…back into hand");
  assert(over.players[me].hand.length === handLimit(over, me) + 1, "…past the hand limit, with no discard");
  over.phase = Phase.Income;
  const marketCard = over.market.find((c) => !isEventCard(c))!;
  expectIllegal(() => apply(over, { type: "takeMarket", player: me, instanceId: marketCard.instanceId }, rng), "Income take while over the limit");

  const take = structuredClone(state);
  take.expansion!.commonArea = [];
  inEffect(take, "Railway Bonds", me);
  const target = card(take, civilOf(District.Horsard));
  take.market.push(target);
  take.players[me].hand = take.players[me].hand.slice(0, 3);
  const free = freeActions(take, me).find((a) => a.ability === "eastTake" && a.instanceId === target.instanceId);
  assert(free && free.ability === "eastTake" && free.instanceId === target.instanceId, "East: free action takes a Horsard Market card");
  const took = apply(take, free!, rng).state;
  assert(took.players[me].hand.some((c) => c.instanceId === target.instanceId), "…into hand");
  assert(!freeActions(took, me).some((a) => a.ability === "eastTake"), "Once per turn");

  // Main-action ruling (2026-11-14): an empty hand isn't stuck while East can take a playable card.
  const empty = structuredClone(take);
  empty.players[me].hand = [];
  const emptyLegal = legalActions(empty, me);
  assert(!emptyLegal.some((a) => a.type === "endAction"), "Main action reachable via East: no stuck draw");
  assert(emptyLegal.some((a) => a.type === "freeAction" && a.ability === "eastTake"), "…the East take is offered");
}

// --- "Last 2 spots" on a full Market (Joe, 2026-11-15) ----------------------------------------
{
  // Even with 5 cards, the income refill checks the last 2 spots, collapses, and refills to 5.
  const { state } = start(16);
  const stale = inst(event("Railway Bonds"));
  state.expansion!.eventDeck = state.expansion!.eventDeck.filter((c) => c.cardId !== stale.cardId);
  const mains = state.market.filter((c) => !isEventCard(c)).slice(0, 4);
  state.market = [...mains, stale];
  snapshotMarket(state); // the event starts the turn in spot 5
  replenishMarket(state, []);
  const after: CardInstance[] = [...state.market];
  assert(state.expansion!.box.some((c) => c.cardId === stale.cardId), "Full Market: the spot-5 event still leaves");
  // The older cards slide right; the new event slides up against them, into the one open spot.
  assert(mains.every((card, index) => after[index + 1] === card), "…the rest slide right, in order");
  assert(isEventCard(after[0]!) && eventCost(state, after[0]!.instanceId) === 4, "…a new event fills spot 1 (costs 4)");
  assert(after.length === 5, `…and the Market refills to exactly 5, got ${after.length}`);

  // Nothing to remove and already 5: no sixth card, not even an event.
  const full = start(17).state;
  full.market = full.market.filter((c) => !isEventCard(c)).slice(0, 5);
  snapshotMarket(full);
  replenishMarket(full, []);
  assert(full.market.length === 5 && !full.market.some(isEventCard), "Never past 5 cards");
}

// --- Conveyor: cards enter on the left and drift right (Ian, 2026-11-16) -----------------------
{
  const { state } = start(21);
  const first = inst(event("Railway Bonds"));
  state.expansion!.eventDeck = state.expansion!.eventDeck.filter((c) => c.cardId !== first.cardId);
  const mains = state.market.filter((c) => !isEventCard(c)).slice(0, 4);
  state.market = [first, ...mains];
  snapshotMarket(state);
  assert(eventCost(state, first.instanceId) === 4, "A new event at spot 1 costs 4");
  // Two main cards are taken this turn; at the refill the rest slide right and new cards enter left.
  removeFromMarket(state, mains[2]!.instanceId);
  removeFromMarket(state, mains[3]!.instanceId);
  replenishMarket(state, []);
  const row: CardInstance[] = [...state.market];
  assert(row.length === 5, "Back to 5 cards");
  assert(row.indexOf(first) === 2, `The older event drifted right to spot 3 (index ${row.indexOf(first)})`);
  assert(liveEventCost(state, first.instanceId) === 2, "…and now costs 2 (2 main cards to its right)");
  // Joe, 2026-11-21: the new event goes in first, next to the older cards; main cards follow.
  assert(isEventCard(row[1]!) && row[1] !== first, "A newer event went in first, at spot 2");
  assert(!isEventCard(row[0]!), "…and a main card followed into spot 1");
}

// --- Income refill order: the event goes in first (Joe, 2026-11-21) ----------------------------
{
  // Joe's report (seed 2247414781): P1 took 3 Market cards in one turn, leaving Arms Dealers and
  // Divine Inquisitors in spots 4–5. The new event slides up against them (spot 3), and the
  // main-deck cards follow into spots 1–2, so the event costs 2, not 4.
  // The reported turn used two East free actions; since 2026-12-04 a turn has one, so the second
  // take (World Factory's) is done by hand to keep the same Market.
  let replay = replayRecord({
    version: 1,
    seed: 2247414781,
    mode: "tourney",
    expansion: true,
    foreignInfluence: true,
    actions: [
      { type: "chooseParty", player: 0, partyId: "party-1" },
      { type: "chooseParty", player: 1, partyId: "party-3" },
      { type: "chooseStartingHand", player: 0, instanceIds: ["shavvinne-a-2", "shavvinne-b-1", "smarbbit-b-14"] },
      { type: "freeAction", player: 0, source: "ev-event-east-ublozisky-cartels", ability: "eastTake", instanceId: "smarbbit-b-3" },
    ],
  });
  expectIllegal(
    () => apply(replay.state, { type: "freeAction", player: 0, source: "ev-event-east-world-factory", ability: "eastTake", instanceId: "dragonara-b-11" }, replay.rng),
    "One free action per turn: a second East take is not allowed",
  );
  replay.state.players[0].hand.push({ ...removeFromMarket(replay.state, "dragonara-b-11"), faceUp: true });
  for (const action of [
    { type: "playAlliance", player: 0, instanceId: "shavvinne-a-2" },
    {
      type: "proposePolicy",
      player: 0,
      revealIds: ["shavvinne-b-1", "smarbbit-b-3"],
      discardId: "smarbbit-b-3",
      district: District.Smarbbit,
      policyId: PolicyId.SmarbbitA,
    },
    { type: "takeMarket", player: 0, instanceId: "smarbbit-b-7" },
  ] satisfies Action[]) {
    replay = stepReplay(replay, action);
  }
  const reported = replay.state;
  const ids = reported.market.map((c) => c.instanceId);
  assert(
    ids.join() === "smarbbit-b-17,shavvinne-b-13,ev-event-south-clans-of-massacre,horsard-b-16,shavvinne-a-6",
    `Reported refill: main cards left of the event, the event next to the older cards (got ${ids.join()})`,
  );
  assert(eventCost(reported, "ev-event-south-clans-of-massacre") === 2, "…so the new event costs 2 for the next turn");

  // One event already there (it started the turn in spot 1): three main cards are taken, and the
  // new event still slides up against the older cards.
  const { state } = start(22);
  const older = inst(event("Railway Bonds"));
  state.expansion!.eventDeck = state.expansion!.eventDeck.filter((c) => c.cardId !== older.cardId);
  const [m0, ...taken] = state.market.filter((c) => !isEventCard(c)).slice(0, 4);
  state.market = [older, m0!, ...taken];
  snapshotMarket(state);
  for (const card of taken) removeFromMarket(state, card.instanceId);
  replenishMarket(state, []);
  const row: CardInstance[] = [...state.market];
  assert(row.length === 5 && row.filter(isEventCard).length === 2, "Two events, 5 cards");
  assert(row[3] === older && row[4] === m0, "The older cards keep spots 4–5");
  assert(isEventCard(row[2]!) && row[2] !== older, "The new event goes in first: spot 3, next to the older cards");
  assert(!isEventCard(row[0]!) && !isEventCard(row[1]!), "…and main cards follow into spots 1–2");
  assert(liveEventCost(state, row[2]!.instanceId) === 1, "…so it costs 1 (only the main card in spot 5)");
}

// --- Market after an election (Ian, 2026-11-15) ---------------------------------------------
{
  // Leftover events leave the game; nothing stays; then the normal refill.
  const { state } = start(13);
  const leftovers = [inst(event("Railway Bonds")), inst(event("Private Islands"))];
  state.expansion!.eventDeck = state.expansion!.eventDeck.filter((c) => !leftovers.some((l) => l.cardId === c.cardId));
  state.market = [...leftovers];
  state.expansion!.rowBreak = 1;
  state.election.active = false;
  const events: GameEvent[] = [];
  resetMarketAfterElection(state, events);
  assert(state.market.length === 0 && state.expansion!.rowBreak === null, "After an election: the Market is wiped, one row");
  assert(leftovers.every((l) => state.expansion!.box.some((c) => c.cardId === l.cardId)), "…leftover events leave the game");
  replenishMarket(state, events, { afterElection: true });
  const refilled: CardInstance[] = [...state.market];
  assert(refilled.length === 5, "…then refills to 5 like any income");
  assert(refilled.filter(isEventCard).length === 1 && isEventCard(refilled[0]!), "…one new event, in the next (first) spot");
  assert(eventCost(state, refilled[0]!.instanceId) === 4, "…so it costs 4, not 0 (the event is first, not last)");

  // The real election end keeps that spot-1 refill, unlike the income refill (Joe, 2026-11-21).
  const ended = start(23).state;
  const leftover = inst(event("Railway Bonds"));
  ended.expansion!.eventDeck = ended.expansion!.eventDeck.filter((c) => c.cardId !== leftover.cardId);
  ended.deck = ended.deck.filter((c) => getCard(c.cardId).kind !== CardKind.Election);
  ended.market = [leftover];
  ended.election.active = false;
  ended.phase = Phase.DecreeChoice;
  const winner = ended.activePlayer;
  ended.pendingDecrees = { player: winner, remaining: 1, nextPlayer: (1 - winner) as PlayerId };
  const resumed = apply(ended, { type: "activateDecree", player: winner, decreeId: DecreeId.Imperium }, rng).state;
  assert(resumed.market.length === 5 && isEventCard(resumed.market[0]!), "Election end: the new event takes spot 1");
  assert(resumed.market[0]!.instanceId !== leftover.instanceId, "…a new one; the leftover left the game");
  assert(eventCost(resumed, resumed.market[0]!.instanceId) === 4, "…and costs 4 on the next turn");
}

// --- Election rows ------------------------------------------------------------------------------
{
  // Two events when an election opens (Ian, 2026-11-15): events in spots 2 and 3. The later one
  // (spot 2, further left) drops to spot 2 of row 2; nothing else moves; open spots fill in place.
  const { state } = start(15);
  const later = inst(event("Railway Bonds"));
  const earlier = inst(event("Private Islands"));
  const used = new Set([later.cardId, earlier.cardId]);
  state.expansion!.eventDeck = state.expansion!.eventDeck.filter((c) => !used.has(c.cardId));
  const [m0, m3, m4] = state.market.filter((c) => !isEventCard(c));
  state.market = [m0!, later, earlier, m3!, m4!];
  state.expansion!.rowBreak = null;
  state.election.active = true;
  state.election.needsOpening = true;
  openElectionIfNeeded(state, []);
  const [row1, row2] = marketRows(state);
  assert(row1!.length === 5 && row2!.length === 5, "Two full rows of 5");
  assert(row1![0] === m0 && row1![2] === earlier && row1![3] === m3 && row1![4] === m4, "Row 1: nothing moved, the earlier event stays in spot 3");
  assert(!isEventCard(row1![1]!), "Row 1: the gap in spot 2 filled from the main deck");
  assert(row2![1] === later, "Row 2: the later event dropped into spot 2");
  assert(row2!.filter(isEventCard).length === 1, "Row 2: every other spot is a main card");
}
{
  let replay = start(12);
  let opened = false;
  let ended = false;
  let resets = 0;
  for (let i = 0; i < 400 && !replay.state.victory; i++) {
    const before = replay.state.election.active;
    replay = randomStep(replay, i);
    const s = replay.state;
    if (!before && s.election.active && !s.election.needsOpening && s.expansion!.rowBreak !== null && !opened) {
      opened = true;
      const rows = marketRows(s);
      assert(rows.length === 2, "Election: two Market rows");
      assert(rows.flat().filter((c) => !isEventCard(c)).length <= 8, "Election: up to 8 main cards");
      for (const row of rows) assert(row.filter(isEventCard).length <= 1, "At most one event per row");
    }
    if (before && !s.election.active) ended = true;
    // Rows reset once the winner has activated decrees and the next turn starts.
    if (ended && s.phase === Phase.Action && !s.election.active) {
      ended = false;
      resets += 1;
      assert(s.expansion!.rowBreak === null, "Rows end with the election");
      assert(s.market.length <= 5, "Back to one row of 5");
      assert(s.market.filter(isEventCard).length <= 2, "1–2 events after the reset");
    }
  }
  assert(opened, "An election opened during the autoplay");
  assert(resets > 0 || replay.state.victory, "An election finished during the autoplay");
}

// --- Full games: replay determinism and engine invariants ----------------------------------------
for (const seed of [21, 22, 23, 24, 25]) {
  let replay = start(seed, seed % 2 === 0);
  for (let i = 0; i < 600 && !replay.state.victory; i++) replay = randomStep(replay, i);
  const sim = simulate(toRecord(replay));
  assert(sim.failure === null, `Seed ${seed}: replay failed: ${sim.failure?.message}`);
  assert(sim.issues.length === 0, `Seed ${seed}: invariants: ${JSON.stringify(sim.issues[0])}`);
  const rebuilt = replayRecord(toRecord(replay));
  assert(JSON.stringify(rebuilt.state) === JSON.stringify(replay.state), `Seed ${seed}: deterministic replay`);
  const bought = replay.steps.filter((step) => step.action.type === "buyEvent").length;
  assert(bought > 0, `Seed ${seed}: the autoplay bought at least one event`);
}

function plainTurn(replay: Replay): Replay {
  const me = replay.state.activePlayer;
  let next = replay;
  for (let guard = 0; guard < 20 && next.state.activePlayer === me && !next.state.victory; guard++) {
    const options = legalActions(next.state, currentActor(next.state));
    const pick =
      options.find((a) => a.type === "playCivil") ??
      options.find((a) => a.type === "endAction") ??
      options.find((a) => a.type === "endPolitics") ??
      options.find((a) => a.type === "takeMarket") ??
      options[0]!;
    next = stepReplay(next, pick);
  }
  return next;
}

function randomStep(replay: Replay, i: number): Replay {
  const options = legalActions(replay.state, currentActor(replay.state));
  const buys = options.filter((a) => a.type === "buyEvent");
  if (buys.length > 0 && chooser.nextInt(2) === 0) return stepReplay(replay, buys[chooser.nextInt(buys.length)]!);
  const busy = options.filter((a) => a.type !== "endAction" && a.type !== "endPolitics");
  const pool = busy.length > 0 && chooser.nextInt(4) > 0 ? busy : options;
  void i;
  return stepReplay(replay, pool[chooser.nextInt(pool.length)]!);
}

// --- Order 1 and its monument by game (Joe, 2026-12-04) ------------------------------------
{
  for (const expansion of [false, true]) {
    const wanted = expansion ? [PartyId.Trinity, MonumentId.RomanBasilica] : [PartyId.Renaissance, MonumentId.HospitallerChapel];
    const other = expansion ? [PartyId.Renaissance, MonumentId.HospitallerChapel] : [PartyId.Trinity, MonumentId.RomanBasilica];
    for (let seed = 1; seed <= 40; seed++) {
      let replay = newReplay(seed, { expansion });
      const dealt = [...replay.state.setup!.dealtParties[0], ...replay.state.setup!.dealtParties[1]];
      while (replay.state.phase === Phase.Setup) {
        replay = stepReplay(replay, legalActions(replay.state, currentActor(replay.state))[0]!);
      }
      const seen = new Set<string>([
        ...dealt,
        ...replay.state.unusedParties,
        ...[...replay.state.availableMonuments, ...replay.state.monumentDeck].map((card) => card.cardId),
      ]);
      assert(wanted.every((id) => seen.has(id)), `${expansion ? "Expansion" : "Base"} game ${seed}: has ${wanted.join(" and ")}`);
      assert(!other.some((id) => seen.has(id)), `${expansion ? "Expansion" : "Base"} game ${seed}: never ${other.join(" or ")}`);
    }
  }
}

// --- Roman Basilica (Legacy & Diplomacy, Joe 2026-12-04) ------------------------------------
// "When built, disable Political Victory (can't be enabled by a Legacy Event) and flip all Legacy
// Victories to inactive." Later legacy events can activate them again (Ian, 2026-12-04).
{
  const { state, rng } = start(61);
  const me = state.activePlayer;
  state.expansion!.activeVictories = [VictoryKind.Military, VictoryKind.Cultural];
  const basilica: CardInstance = { instanceId: MonumentId.RomanBasilica, cardId: MonumentId.RomanBasilica, faceUp: true };
  state.availableMonuments = [basilica];
  state.monumentDeck = state.monumentDeck.filter((card) => card.cardId !== MonumentId.RomanBasilica);
  const shavvinne = state.deck.filter((card) => {
    const def = getCard(card.cardId);
    return def.kind === CardKind.Civil && def.district === District.Shavvinne;
  }).slice(0, 5);
  state.deck = state.deck.filter((card) => !shavvinne.includes(card));
  state.players[me].hand = shavvinne.map((card) => ({ ...card, faceUp: false }));
  state.policy[District.Shavvinne] = null;
  assert(victoryActive(state, VictoryKind.Political), "Political Victory is active before the Basilica");
  const { state: next, events } = apply(
    state,
    { type: "construct", player: me, instanceIds: shavvinne.map((card) => card.instanceId), monumentInstanceId: MonumentId.RomanBasilica },
    rng,
  );
  assert(next.players[me].monuments.some((card) => card.cardId === MonumentId.RomanBasilica), "The Basilica is built");
  assert(next.expansion!.activeVictories.length === 0, "…every legacy victory flips back to inactive");
  assert(!victoryActive(next, VictoryKind.Political), "…and Political Victory is off");
  assert(
    events.some((event) => event.type === "basilicaBuilt" && event.flipped.join() === "military,cultural"),
    "…with a basilicaBuilt event naming what flipped",
  );
  next.expansion!.activeVictories.push(VictoryKind.Military);
  assert(victoryActive(next, VictoryKind.Military), "A later legacy event can activate a legacy victory again");
}

report("Expansion ok: setup, victories, West/South/North/East effects, Market events and costs, buying (effect, civil, legacy), election rows, Roman Basilica and the order-1 party by game, full games.");
