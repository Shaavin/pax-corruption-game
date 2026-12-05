import { EffectId } from "./effects.ts";
import {
  CardKind,
  DecreeId,
  District,
  EffectType,
  MonumentId,
  PartyId,
  PolicyId,
  PolicySide,
  Symbol,
  TriggerWhen,
  type DecreeCard,
  type Edition,
  type MonumentCard,
  type PartyCard,
  type PolicyCard,
} from "./schema.ts";

/**
 * Every party. Order 1 has two versions (Joe, 2026-12-04): the Renaissance Party in a base game
 * and the Trinity Party with Legacy & Diplomacy, so each kind of game deals from eight
 * (`partiesFor`), in this order.
 */
export const PARTIES: PartyCard[] = [
  {
    id: PartyId.Renaissance,
    kind: CardKind.Party,
    name: "Renaissance Party",
    order: 1,
    symbol: Symbol.Crown,
    startingCards: [
      { name: "Architecture Inc.", district: District.Shavvinne },
      { name: "Divine Inquisitors", district: District.Shavvinne },
      { name: "Roman Church", district: District.Shavvinne },
      { name: "Fundamentalists", district: District.Smarbbit },
    ],
    guaranteedMonumentId: MonumentId.HospitallerChapel,
    edition: "base",
    art: "/cards/parties/party-renaissance.png",
  },
  {
    id: PartyId.Trinity,
    kind: CardKind.Party,
    name: "Trinity Party",
    order: 1,
    symbol: Symbol.Crown,
    startingCards: [
      { name: "Architecture Inc.", district: District.Shavvinne },
      { name: "Divine Inquisitors", district: District.Shavvinne },
      { name: "Roman Church", district: District.Shavvinne },
      { name: "Fundamentalists", district: District.Smarbbit },
    ],
    guaranteedMonumentId: MonumentId.RomanBasilica,
    edition: "expansion",
    art: "/cards/parties/party-1-v2.png",
  },
  {
    id: PartyId.Conservative,
    kind: CardKind.Party,
    name: "Conservative Party",
    order: 2,
    symbol: Symbol.Crown,
    startingCards: [
      { name: "Capitol Inc.", district: District.Smarbbit },
      { name: "Project Habitat", district: District.Smarbbit },
      { name: "Conservatives", district: District.Smarbbit },
      { name: "Estate Moguls", district: District.Horsard },
    ],
    guaranteedMonumentId: MonumentId.SmartDoctrine,
    art: "/cards/parties/party-2.png",
  },
  {
    id: PartyId.Progressive,
    kind: CardKind.Party,
    name: "Progressive Party",
    order: 3,
    symbol: Symbol.Atom,
    startingCards: [
      { name: "District Governor", district: District.Dragonara },
      { name: "Urban Aristocrats", district: District.Dragonara },
      { name: "Grand Justices", district: District.Dragonara },
      { name: "Royal Academy", district: District.Shavvinne },
    ],
    guaranteedMonumentId: MonumentId.IntelNetwork,
    art: "/cards/parties/party-3.png",
  },
  {
    id: PartyId.Innovative,
    kind: CardKind.Party,
    name: "Innovative Party",
    order: 4,
    symbol: Symbol.Atom,
    startingCards: [
      { name: "Financial Bankers", district: District.Horsard },
      { name: "Foreign Inc.", district: District.Horsard },
      { name: "Professors", district: District.Dragonara },
      { name: "Regulators", district: District.Horsard },
    ],
    guaranteedMonumentId: MonumentId.SpaceAgency,
    art: "/cards/parties/party-4-v2.png",
  },
  {
    id: PartyId.Liberal,
    kind: CardKind.Party,
    name: "Liberal Party",
    order: 5,
    symbol: Symbol.Chart,
    startingCards: [
      { name: "Rebel Inc.", district: District.Shavvinne },
      { name: "Film Industry", district: District.Horsard },
      { name: "Liberalists", district: District.Smarbbit },
      { name: "Influencers", district: District.Horsard },
    ],
    guaranteedMonumentId: MonumentId.PlanetNext,
    art: "/cards/parties/party-5.png",
  },
  {
    id: PartyId.Global,
    kind: CardKind.Party,
    name: "Global Party",
    order: 6,
    symbol: Symbol.Scales,
    startingCards: [
      { name: "People's Press", district: District.Smarbbit },
      { name: "Export Giants", district: District.Horsard },
      { name: "Robot Factories", district: District.Dragonara },
      { name: "Export Bureau", district: District.Dragonara },
    ],
    guaranteedMonumentId: MonumentId.DragonGate,
    art: "/cards/parties/party-6.png",
  },
  {
    id: PartyId.Socialist,
    kind: CardKind.Party,
    name: "Socialist Party",
    order: 7,
    symbol: Symbol.Scales,
    startingCards: [
      { name: "State Enterprise", district: District.Dragonara },
      { name: "Communists", district: District.Smarbbit },
      { name: "Socialists", district: District.Smarbbit },
      { name: "Local Politicians", district: District.Shavvinne },
    ],
    guaranteedMonumentId: MonumentId.ModelSociety,
    art: "/cards/parties/party-7.png",
  },
  {
    id: PartyId.Republican,
    kind: CardKind.Party,
    name: "Republican Party",
    order: 8,
    symbol: Symbol.Chart,
    startingCards: [
      { name: "Century Inc.", district: District.Horsard },
      { name: "Civic Council", district: District.Dragonara },
      { name: "Monarch Family", district: District.Shavvinne },
      { name: "Patrons of Art", district: District.Shavvinne },
    ],
    guaranteedMonumentId: MonumentId.CivilService,
    art: "/cards/parties/party-8.png",
  },
];

/** The eight parties dealt in a base game, or with Legacy & Diplomacy (same order and length). */
export function partiesFor(expansion: boolean): PartyCard[] {
  return PARTIES.filter((party) => editionMatches(party.edition, expansion));
}

/** The eight monuments of a base game, or of Legacy & Diplomacy (same order and length). */
export function monumentsFor(expansion: boolean): MonumentCard[] {
  return MONUMENTS.filter((monument) => editionMatches(monument.edition, expansion));
}

function editionMatches(edition: Edition | undefined, expansion: boolean): boolean {
  return edition === undefined || edition === (expansion ? "expansion" : "base");
}

/**
 * Every monument. Hospitaller Chapel (base game) and Roman Basilica (Legacy & Diplomacy) share a
 * place (Joe, 2026-12-04), so each kind of game builds from eight (`monumentsFor`), in this order.
 */
export const MONUMENTS: MonumentCard[] = [
  {
    id: MonumentId.IntelNetwork,
    kind: CardKind.Monument,
    name: "Intel Network",
    district: District.Dragonara,
    symbols: [Symbol.Atom],
    text: "As a free action, you may inspect the top 5 cards of the draw deck, then move one to top of the deck.",
    effects: [
      {
        type: EffectType.FreeAction,
        id: EffectId.InspectTopFiveMoveOneToTop,
      },
    ],
    art: "/cards/monuments/intel-network.png",
  },
  {
    id: MonumentId.DragonGate,
    kind: CardKind.Monument,
    name: "Dragon Gate",
    district: District.Dragonara,
    symbols: [Symbol.Scales],
    text: "You now have +2 hand limit. Draw a card at the end of income step if you have exactly 4 cards.",
    effects: [
      { type: EffectType.Static, id: EffectId.PlusTwoHandLimitDrawAtFour },
    ],
    art: "/cards/monuments/dragon-gate.png",
  },
  {
    id: MonumentId.PlanetNext,
    kind: CardKind.Monument,
    name: "Planet Next",
    district: District.Horsard,
    symbols: [Symbol.Chart],
    text: "You enable network in Horsard. Each card in your Horsard network provides +1 influence in Horsard.",
    effects: [{ type: EffectType.Static, id: EffectId.PlanetNextBank }],
    art: "/cards/monuments/planet-next-v2.png",
  },
  {
    id: MonumentId.SpaceAgency,
    kind: CardKind.Monument,
    name: "Space Academy",
    district: District.Horsard,
    symbols: [Symbol.Atom],
    text: "You may discard up to 1 of the cards to another support pile each time you discard.",
    effects: [
      { type: EffectType.Static, id: EffectId.SpaceAgencyRerouteDiscards },
    ],
    art: "/cards/monuments/space-agency-v2.png",
  },
  {
    id: MonumentId.HospitallerChapel,
    kind: CardKind.Monument,
    name: "Hospitaller Chapel",
    district: District.Shavvinne,
    symbols: [Symbol.Crown],
    text: "You always win Civil Victory. If you have 2+ monuments more than opponent, you may declare Cultural Victory.",
    effects: [{ type: EffectType.Static, id: EffectId.AlwaysCivilCulturalLead }],
    edition: "base",
    art: "/cards/monuments/hospitaller-chapel.png",
  },
  {
    id: MonumentId.RomanBasilica,
    kind: CardKind.Monument,
    name: "Roman Basilica",
    district: District.Shavvinne,
    symbols: [Symbol.Crown],
    text: "When built, disable Political Victory (can't be enabled by a Legacy Event) and flip all Legacy Victories to inactive.",
    effects: [{ type: EffectType.Triggered, id: EffectId.DisablePoliticalResetLegacy, when: TriggerWhen.Construct }],
    edition: "expansion",
    art: "/cards/monuments/roman-basilica-v3.png",
  },
  {
    id: MonumentId.CivilService,
    kind: CardKind.Monument,
    name: "Civil Service",
    district: District.Shavvinne,
    symbols: [Symbol.Chart],
    text: "Opponent cannot win a district where they don't have more civil cards.",
    effects: [
      { type: EffectType.Static, id: EffectId.OpponentNeedsMoreCivilToWin },
    ],
    art: "/cards/monuments/civil-service.png",
  },
  {
    id: MonumentId.ModelSociety,
    kind: CardKind.Monument,
    name: "Model Society",
    district: District.Smarbbit,
    symbols: [Symbol.Scales],
    text: "You can now have 2 alliances in a district. Draw a card when you play an alliance.",
    effects: [
      {
        type: EffectType.Triggered,
        id: EffectId.AllianceLimitTwoDrawOnAlliance,
        when: TriggerWhen.PlayAlliance,
      },
    ],
    art: "/cards/monuments/model-society.png",
  },
  {
    id: MonumentId.SmartDoctrine,
    kind: CardKind.Monument,
    name: "Smart Doctrine",
    district: District.Smarbbit,
    // No fixed symbol: one private copy per active decree's symbol (see victory.ts).
    symbols: [],
    text: "This monument provides a matching ideological symbol for each active decree currently.",
    effects: [{ type: EffectType.Static, id: EffectId.SymbolPerActiveDecree }],
    art: "/cards/monuments/smart-doctrine.png",
  },
];

export const POLICIES: PolicyCard[] = [
  {
    id: PolicyId.DragonaraA,
    kind: CardKind.Policy,
    name: "Currency Ballots",
    district: District.Dragonara,
    side: PolicySide.A,
    symbol: Symbol.Atom,
    text: "When you play a card in Dragonara, immediately draw a card then discard a card from hand.",
    effects: [
      {
        type: EffectType.Triggered,
        id: EffectId.CurrencyBallots,
        when: TriggerWhen.PlayInDistrict,
      },
    ],
    art: "/cards/policies/dragonara-a-v3.png",
  },
  {
    id: PolicyId.DragonaraB,
    kind: CardKind.Policy,
    name: "Populist Forum",
    district: District.Dragonara,
    side: PolicySide.B,
    symbol: Symbol.Chart,
    text: "Each discard in Dragonara now provides 2 influence each.",
    effects: [{ type: EffectType.Static, id: EffectId.PopulistForum }],
    art: "/cards/policies/dragonara-b-v3.png",
  },
  {
    id: PolicyId.HorsardA,
    kind: CardKind.Policy,
    name: "Economic Reform",
    district: District.Horsard,
    side: PolicySide.A,
    symbol: Symbol.Chart,
    text: "Each played card in Horsard, even alliance, gains +3 influence.",
    effects: [{ type: EffectType.Static, id: EffectId.EconomicReform }],
    art: "/cards/policies/horsard-a-v2.png",
  },
  {
    id: PolicyId.HorsardB,
    kind: CardKind.Policy,
    name: "Market Regulation",
    district: District.Horsard,
    side: PolicySide.B,
    symbol: Symbol.Crown,
    text: "Civil cards of 8 or higher cannot be played in Horsard.",
    effects: [{ type: EffectType.Static, id: EffectId.MarketRegulation }],
    art: "/cards/policies/horsard-b-v2.png",
  },
  {
    id: PolicyId.ShavvinneA,
    kind: CardKind.Policy,
    name: "Martial Law",
    district: District.Shavvinne,
    side: PolicySide.A,
    symbol: Symbol.Crown,
    text: "Each player gets -1 alliance limit and can only use actions that discard up to 1 card in Shavvinne.",
    effects: [{ type: EffectType.Static, id: EffectId.MartialLaw }],
    art: "/cards/policies/shavvinne-a-v2.png",
  },
  {
    id: PolicyId.ShavvinneB,
    kind: CardKind.Policy,
    name: "Secularism",
    district: District.Shavvinne,
    side: PolicySide.B,
    symbol: Symbol.Scales,
    text: "Civil cards in Shavvinne of 5 or lower each counts influence twice.",
    effects: [{ type: EffectType.Static, id: EffectId.Secularism }],
    art: "/cards/policies/shavvinne-b-v2.png",
  },
  {
    id: PolicyId.SmarbbitA,
    kind: CardKind.Policy,
    name: "United Front",
    district: District.Smarbbit,
    side: PolicySide.A,
    symbol: Symbol.Scales,
    text: "Cards to be discarded in Smarbbit now go to opponent's pile instead.",
    effects: [{ type: EffectType.Static, id: EffectId.UnitedFront }],
    art: "/cards/policies/smarbbit-a-v2.png",
  },
  {
    id: PolicyId.SmarbbitB,
    kind: CardKind.Policy,
    name: "Consultative Office",
    district: District.Smarbbit,
    side: PolicySide.B,
    symbol: Symbol.Atom,
    text: "The network is enabled for both players in Smarbbit.",
    effects: [{ type: EffectType.Static, id: EffectId.ConsultativeOffice }],
    art: "/cards/policies/smarbbit-b-v2.png",
  },
];

export const DECREES: DecreeCard[] = [
  {
    id: DecreeId.Imperium,
    kind: CardKind.Decree,
    name: "Imperium",
    inactiveName: "Unruly Clans",
    symbol: Symbol.Crown,
    text: "Have more partisans than opponent does.",
    art: "/cards/decrees/imperium.png",
    inactiveArt: "/cards/decrees/unruly-clans.png",
  },
  {
    id: DecreeId.Profectus,
    kind: CardKind.Decree,
    name: "Profectus",
    inactiveName: "Turmoil Land",
    symbol: Symbol.Chart,
    text: "Have 5+ more total support than opponent does.",
    art: "/cards/decrees/profectus-v3.png",
    inactiveArt: "/cards/decrees/turmoil-land-v3.png",
  },
  {
    id: DecreeId.Academia,
    kind: CardKind.Decree,
    name: "Academia",
    inactiveName: "Emigration",
    symbol: Symbol.Atom,
    text: "Have 20+ more influence than opponent in a district.",
    art: "/cards/decrees/academia.png",
    inactiveArt: "/cards/decrees/emigration.png",
  },
  {
    id: DecreeId.DeJures,
    kind: CardKind.Decree,
    name: "De Jures",
    inactiveName: "Class Schism",
    symbol: Symbol.Scales,
    text: "Have the lowest (or tie for lowest) civil card in all 4 districts.",
    art: "/cards/decrees/de-jures.png",
    inactiveArt: "/cards/decrees/class-schism.png",
  },
];
