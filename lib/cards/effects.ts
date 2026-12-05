/** Registered ability ids. Handlers live in `lib/game/abilities` later. */
export const EffectId = {
  DistrictWipe: "district-wipe",
  CivilPlusTwoBlockConspiracy: "civil-plus-two-block-conspiracy",
  DrawToHandLimitEndActionSkipIncome: "draw-to-hand-limit-end-action-skip-income",
  DistrictGovernor: "district-governor",
  SwapCivilAfterPlay: "swap-civil-after-play",
  TreatMarketCivilAsHand: "treat-market-civil-as-hand",
  InfluenceSenateThenDraw: "influence-senate-then-draw",
  ReplaceAllianceUnmatched: "replace-alliance-unmatched",
  CountsAsTwoAlliances: "counts-as-two-alliances",
  ConstructMonumentShavvinneWild: "construct-monument-shavvinne-wild",
  RecruitPartisansFree: "recruit-partisans-free",
  AlwaysHigherInfluenceDiscardCivilAfterElection:
    "always-higher-influence-discard-civil-after-election",
  WinIfOpponentAlliance: "win-if-opponent-alliance",
  ProposePolicyFree: "propose-policy-free",
  DrawFromOwnSupportPile: "draw-from-own-support-pile",
  ConspiracyKeepsYourCivil: "conspiracy-keeps-your-civil",
  InspectTopFiveMoveOneToTop: "inspect-top-five-move-one-to-top",
  PlusTwoHandLimitDrawAtFour: "plus-two-hand-limit-draw-at-four",
  PlanetNextBank: "planet-next-bank",
  SpaceAgencyRerouteDiscards: "space-agency-reroute-discards",
  /** Hospitaller Chapel (base game, 2026-12-04): always win Civil; Cultural with 2+ more monuments. */
  AlwaysCivilCulturalLead: "always-civil-cultural-lead",
  /** Roman Basilica (Legacy & Diplomacy, 2026-12-04): when built, Political off, legacy victories inactive. */
  DisablePoliticalResetLegacy: "disable-political-reset-legacy",
  OpponentNeedsMoreCivilToWin: "opponent-needs-more-civil-to-win",
  AllianceLimitTwoDrawOnAlliance: "alliance-limit-two-draw-on-alliance",
  SymbolPerActiveDecree: "symbol-per-active-decree",
  CurrencyBallots: "currency-ballots",
  PopulistForum: "populist-forum",
  EconomicReform: "economic-reform",
  MarketRegulation: "market-regulation",
  MartialLaw: "martial-law",
  Secularism: "secularism",
  UnitedFront: "united-front",
  ConsultativeOffice: "consultative-office",
} as const;

export type EffectId = (typeof EffectId)[keyof typeof EffectId];
export const EFFECT_IDS = Object.values(EffectId);
