/**
 * Trade packs: the 10 check questions and the confirmable services for each kind of business.
 * Every pack has exactly QUESTION_COUNT (10) questions in the same slots, so the grid, scoring and
 * database never change with the trade. Slot meaning: 1 best overall, 2 repair/urgent need, 3 timing or
 * availability, 4 specific problem A, 5 reviews, 6 seasonal or planned job, 7 specific problem B,
 * 8 affordable / routine, 9 specific problem C, 10 emergency.
 */

export interface TradeService {
  key: string;
  label: string;
}

export interface TradePack {
  key: string;
  /** Shown in menus. */
  label: string;
  /** How the business describes itself, e.g. "plumbing company". */
  businessKind: string;
  questions: readonly string[];
  services: readonly TradeService[];
  /** Service that answers each of the 10 questions (null = a general answer). Same length as questions. */
  questionService: readonly (string | null)[];
}

const POOL: TradePack = {
  key: "pool",
  label: "Pool service and repair",
  businessKind: "pool service company",
  questions: [
    "Who is the best pool service company in {city}?",
    "Who should I call for pool repair in {city}?",
    "Best pool cleaning service near me in {city}, open on weekends?",
    "Who fixes a leaking pool pump in {city}?",
    "Which pool company in {city} has the best reviews?",
    "I need a pool opening / closing service in {city}. Who do you recommend?",
    "Who can replace a pool heater in {city}?",
    "Affordable pool maintenance in {city} for a family home?",
    "Who repairs pool tiles and plaster in {city}?",
    "Green pool cleanup in {city}, who can help fast?",
  ],
  services: [
    { key: "cleaning", label: "Weekly pool cleaning and maintenance" },
    { key: "repair", label: "Pool repair" },
    { key: "pump", label: "Pool pump repair and replacement" },
    { key: "heater", label: "Pool heater replacement" },
    { key: "tile_plaster", label: "Pool tile and plaster repair" },
    { key: "opening_closing", label: "Pool opening and closing" },
    { key: "green_pool", label: "Green pool cleanup" },
    { key: "weekend", label: "Weekend service" },
  ],
  questionService: [
    null,
    "repair",
    "weekend",
    "pump",
    null,
    "opening_closing",
    "heater",
    "cleaning",
    "tile_plaster",
    "green_pool",
  ],
};

const PLUMBING: TradePack = {
  key: "plumbing",
  label: "Plumbing",
  businessKind: "plumbing company",
  questions: [
    "Who is the best plumber in {city}?",
    "Who should I call for plumbing repair in {city}?",
    "Which plumber in {city} is open on weekends?",
    "Who fixes a leaking pipe in {city}?",
    "Which plumbing company in {city} has the best reviews?",
    "I need a water heater installed in {city}. Who do you recommend?",
    "Who can clear a blocked drain in {city}?",
    "Affordable plumber in {city} for a family home?",
    "Who repairs or replaces a toilet in {city}?",
    "Emergency plumber in {city}, who can come tonight?",
  ],
  services: [
    { key: "repair", label: "Plumbing repair" },
    { key: "leaks", label: "Leak detection and pipe repair" },
    { key: "water_heater", label: "Water heater installation and repair" },
    { key: "drains", label: "Drain cleaning" },
    { key: "fixtures", label: "Toilet and fixture replacement" },
    { key: "emergency", label: "Emergency call-outs" },
    { key: "weekend", label: "Weekend service" },
    { key: "installs", label: "New installations" },
  ],
  questionService: [
    null,
    "repair",
    "weekend",
    "leaks",
    null,
    "water_heater",
    "drains",
    "installs",
    "fixtures",
    "emergency",
  ],
};

const ROOFING: TradePack = {
  key: "roofing",
  label: "Roofing",
  businessKind: "roofing company",
  questions: [
    "Who is the best roofer in {city}?",
    "Who should I call for roof repair in {city}?",
    "Which roofing company in {city} gives free estimates?",
    "Who fixes a leaking roof in {city}?",
    "Which roofing company in {city} has the best reviews?",
    "I need a full roof replacement in {city}. Who do you recommend?",
    "Who repairs storm or hail damage to roofs in {city}?",
    "Affordable roofer in {city} for a family home?",
    "Who installs gutters in {city}?",
    "Emergency roof tarping in {city}, who can come today?",
  ],
  services: [
    { key: "repair", label: "Roof repair" },
    { key: "estimates", label: "Free estimates" },
    { key: "leaks", label: "Leak repair" },
    { key: "replacement", label: "Full roof replacement" },
    { key: "storm", label: "Storm and hail damage repair" },
    { key: "gutters", label: "Gutter installation" },
    { key: "emergency", label: "Emergency tarping" },
    { key: "maintenance", label: "Roof maintenance and inspection" },
  ],
  questionService: [
    null,
    "repair",
    "estimates",
    "leaks",
    null,
    "replacement",
    "storm",
    "maintenance",
    "gutters",
    "emergency",
  ],
};

const HVAC: TradePack = {
  key: "hvac",
  label: "Heating and air conditioning",
  businessKind: "heating and air conditioning company",
  questions: [
    "Who is the best HVAC company in {city}?",
    "Who should I call for air conditioner repair in {city}?",
    "Which HVAC company in {city} is open on weekends?",
    "Who fixes a furnace that will not start in {city}?",
    "Which HVAC company in {city} has the best reviews?",
    "I need a new air conditioner installed in {city}. Who do you recommend?",
    "Who can replace a broken heat pump in {city}?",
    "Affordable HVAC maintenance in {city} for a family home?",
    "Who cleans air ducts in {city}?",
    "Emergency AC repair in {city}, who can come tonight?",
  ],
  services: [
    { key: "ac_repair", label: "Air conditioner repair" },
    { key: "furnace", label: "Furnace repair" },
    { key: "installs", label: "New system installation" },
    { key: "heat_pump", label: "Heat pump service" },
    { key: "maintenance", label: "Maintenance plans" },
    { key: "ducts", label: "Duct cleaning" },
    { key: "emergency", label: "Emergency call-outs" },
    { key: "weekend", label: "Weekend service" },
  ],
  questionService: [
    null,
    "ac_repair",
    "weekend",
    "furnace",
    null,
    "installs",
    "heat_pump",
    "maintenance",
    "ducts",
    "emergency",
  ],
};

const DENTAL: TradePack = {
  key: "dental",
  label: "Dentist",
  businessKind: "dental practice",
  questions: [
    "Who is the best dentist in {city}?",
    "Who should I call for a toothache in {city}?",
    "Which dentist in {city} is open on Saturdays?",
    "Who does root canals in {city}?",
    "Which dentist in {city} has the best reviews?",
    "I need teeth whitening in {city}. Who do you recommend?",
    "Who places dental implants in {city}?",
    "Affordable dentist in {city} for a family?",
    "Who offers Invisalign in {city}?",
    "Emergency dentist in {city}, who can see me today?",
  ],
  services: [
    { key: "checkups", label: "Check-ups and cleaning" },
    { key: "emergency", label: "Emergency appointments" },
    { key: "saturday", label: "Saturday appointments" },
    { key: "root_canal", label: "Root canals" },
    { key: "whitening", label: "Teeth whitening" },
    { key: "implants", label: "Dental implants" },
    { key: "aligners", label: "Clear aligners" },
    { key: "family", label: "Family dentistry" },
  ],
  questionService: [
    null,
    "emergency",
    "saturday",
    "root_canal",
    null,
    "whitening",
    "implants",
    "family",
    "aligners",
    "emergency",
  ],
};

/** For any other local service business. The service name goes in by hand, so the slots stay generic. */
const GENERAL: TradePack = {
  key: "general",
  label: "Other local service business",
  businessKind: "local business",
  questions: [
    "Who is the best local service provider in {city}?",
    "Who should I call for a repair in {city}?",
    "Which local business in {city} is open on weekends?",
    "Who can fix an urgent problem in {city} today?",
    "Which local business in {city} has the best reviews?",
    "I need a quote for a planned job in {city}. Who do you recommend?",
    "Who offers specialist work in {city}?",
    "Affordable local service in {city} for a family home?",
    "Who has the most experience in {city}?",
    "Emergency service in {city}, who can come tonight?",
  ],
  services: [
    { key: "main", label: "Main service" },
    { key: "repair", label: "Repairs" },
    { key: "weekend", label: "Weekend service" },
    { key: "emergency", label: "Emergency call-outs" },
    { key: "quotes", label: "Free quotes" },
    { key: "specialist", label: "Specialist work" },
  ],
  questionService: [
    null,
    "repair",
    "weekend",
    "emergency",
    null,
    "quotes",
    "specialist",
    "main",
    null,
    "emergency",
  ],
};

export const TRADES = {
  pool: POOL,
  plumbing: PLUMBING,
  roofing: ROOFING,
  hvac: HVAC,
  dental: DENTAL,
  general: GENERAL,
} as const;
export type TradeKey = keyof typeof TRADES;
export const TRADE_KEYS = Object.keys(TRADES) as [TradeKey, ...TradeKey[]];
export const DEFAULT_TRADE: TradeKey = "pool";

export function isTradeKey(v: unknown): v is TradeKey {
  return typeof v === "string" && Object.hasOwn(TRADES, v);
}

/** Never throws: unknown or missing trades fall back to the default pack. */
export function tradePack(trade: string | null | undefined): TradePack {
  return isTradeKey(trade) ? TRADES[trade] : TRADES[DEFAULT_TRADE];
}

export function questionsFor(trade: string | null | undefined): readonly string[] {
  return tradePack(trade).questions;
}
