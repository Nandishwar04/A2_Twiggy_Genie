/**
 * Dataset importer. Reads JSON, NDJSON or CSV, maps whatever field names the files
 * use onto our schema, and reports everything it had to interpret or reject.
 * Parsing is pure (`parseDataset`); writing (`applyDataset`) is idempotent.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseCsv } from "csv-parse/sync";
import type { Prisma, PrismaClient } from "@twiggy/database";
import {
  cleanText, looksLikeInjection, normaliseCity, parseClock, parseHours, parseDishAllergens, parseDishDiet, toPaise, type DishDiet,
} from "@twiggy/shared";

type Row = Record<string, unknown>;
type Source = "DATASET" | "FIXTURE";

export interface ImportReport {
  source: Source;
  files: Record<string, string | null>;
  counts: Record<string, number>;
  columns: Record<string, string[]>;
  /** Up to 50 examples per kind; `counts` has the full totals. */
  notes: Record<string, string[]>;
}
export interface Parsed {
  restaurants: Prisma.RestaurantCreateManyInput[];
  dishes: Prisma.DishCreateManyInput[];
  intents: Prisma.SampleIntentCreateManyInput[];
  report: ImportReport;
}

// ---------------------------------------------------------------- reading

const EXTENSIONS = ["json", "csv", "jsonl", "ndjson"];
export function findFile(dir: string, stems: string[]): string | null {
  for (const s of stems) for (const e of EXTENSIONS) {
    const p = resolve(dir, `${s}.${e}`);
    if (existsSync(p)) return p;
  }
  return null;
}

export function readRows(path: string, wrappers: string[]): Row[] {
  const text = readFileSync(path, "utf8").replace(/^\ufeff/, "");
  if (path.endsWith(".csv")) return parseCsv(text, { columns: true, skip_empty_lines: true, trim: true, relax_column_count: true }) as Row[];
  if (/\.(jsonl|ndjson)$/.test(path)) return text.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Row);
  const data: unknown = JSON.parse(text);
  if (Array.isArray(data)) return data.map((x) => (typeof x === "object" && x !== null ? (x as Row) : { text: x }));
  if (data && typeof data === "object") {
    for (const w of [...wrappers, "data", "items", "records"]) {
      const v = (data as Row)[w];
      if (Array.isArray(v)) return v.map((x) => (typeof x === "object" && x !== null ? (x as Row) : { text: x }));
    }
  }
  throw new Error(`${path}: expected an array, or an object containing one of: ${wrappers.join(", ")}`);
}

// ---------------------------------------------------------------- field helpers

const key = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, "");
/** Which of a row's columns the importer looked at, so that ignored ones can be reported. */
const consulted = new WeakMap<Row, Set<string>>();
const consult = (row: Row, aliases: string[]) => { const s = consulted.get(row) ?? new Set<string>(); aliases.forEach((a) => s.add(a)); consulted.set(row, s); };
/** First non-empty value among the aliases, matched case- and punctuation-insensitively. */
function pick(row: Row, ...aliases: string[]): unknown {
  consult(row, aliases);
  const index = new Map(Object.entries(row).map(([k, v]) => [key(k), v]));
  for (const a of aliases) {
    const v = index.get(a);
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
}
const has = (row: Row, ...aliases: string[]) => Object.keys(row).some((k) => aliases.includes(key(k)));
const str = (v: unknown) => (typeof v === "string" ? v.trim() || null : typeof v === "number" ? String(v) : null);
function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const m = /-?\d+(\.\d+)?/.exec(v.replace(/,/g, ""));
  return m ? Number(m[0]) : null;
}
function bool(v: unknown): boolean | null {
  if (typeof v === "boolean") return v;
  const s = String(v ?? "").trim().toLowerCase();
  if (["true", "1", "yes", "y", "open", "available", "in stock"].includes(s)) return true;
  if (["false", "0", "no", "n", "closed", "unavailable", "out of stock"].includes(s)) return false;
  return null;
}
function list(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(str).filter((s): s is string => !!s);
  const s = str(v);
  if (!s) return [];
  if (s.startsWith("[")) { try { return list(JSON.parse(s.replace(/'/g, '"'))); } catch { /* fall through */ } }
  return s.replace(/[[\]"']/g, "").split(/[,;|/]/).map((x) => x.trim()).filter(Boolean);
}
const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
const int = (n: number | null) => (n === null ? null : Math.round(n));

const STRICTNESS: DishDiet[] = ["VEG", "JAIN", "EGG", "NONVEG"];
/** Combines every structured diet signal. When they disagree the most restrictive reading wins. */
export function resolveDiet(row: Row): { diet: DishDiet; conflict: boolean } {
  const signals = new Set<DishDiet>();
  for (const t of list(pick(row, "diet", "diettype", "dietarytype", "foodtype", "vegtype", "vegnonveg", "dietary", "dietarytags", "dietarypreference", "dietcategory", "diets", "type"))) {
    signals.add(parseDishDiet(t));
  }
  for (const t of list(pick(row, "tags", "labels"))) { const d = parseDishDiet(t); if (d !== "UNKNOWN") signals.add(d); }
  const veg = bool(pick(row, "isveg", "veg", "vegetarian", "isvegetarian"));
  const egg = bool(pick(row, "containsegg", "isegg", "hasegg", "egg", "iseggetarian"));
  const jain = bool(pick(row, "isjain", "jain", "jainfriendly", "isjainfriendly", "jainavailable"));
  const nonveg = bool(pick(row, "isnonveg", "nonveg"));
  if (veg === true) signals.add("VEG");
  if (egg === true) signals.add("EGG");
  if (jain === true) signals.add("JAIN");
  if (nonveg === true || (veg === false && egg !== true && !signals.has("EGG"))) signals.add("NONVEG");

  const known = STRICTNESS.filter((d) => signals.has(d));
  const diet = known.at(-1) ?? "UNKNOWN";
  const conflict = (signals.has("NONVEG") && known.length > 1) || (signals.has("EGG") && signals.has("JAIN"));
  return { diet, conflict };
}

const SPICE_WORDS: Record<string, number> = {
  none: 0, no: 0, "not spicy": 0, sweet: 0, mild: 1, low: 1, medium: 2, moderate: 2, high: 3, hot: 3, spicy: 3, "very spicy": 3, "extra hot": 3, "extra spicy": 3, "very hot": 3,
};

const MEAT_WORDS = /\b(chicken|mutton|lamb|keema|fish|prawns?|shrimp|crab|beef|pork|egg|omelette|bacon|ham)\b/i;
/** A name can only ever add an allergen the source left out. It is never used to conclude that a dish is safe. */
const NAMED_ALLERGENS: [RegExp, string][] = [
  [/\bfish\b/i, "fish"], [/\b(prawns?|shrimps?|crabs?|lobster)\b/i, "shellfish"], [/\b(eggs?|omelette)\b/i, "egg"], [/\b(peanuts?|groundnuts?)\b/i, "peanut"],
];
const MOCK_WORDS = /\b(eggless|mock|vegan|soya?|veg|eggplant)\b/i;

// ---------------------------------------------------------------- parsing

export interface ParseInput { restaurants: Row[]; dishes: Row[]; intents: Row[]; source: Source; defaultCity?: string; files?: ImportReport["files"] }

export function parseDataset(input: ParseInput): Parsed {
  const { source } = input;
  const counts: Record<string, number> = {};
  const notes: Record<string, string[]> = {};
  const note = (kind: string, detail: string) => {
    counts[kind] = (counts[kind] ?? 0) + 1;
    const l = (notes[kind] ??= []);
    if (l.length < 50) l.push(detail);
  };
  const columns = (rows: Row[]) => [...new Set(rows.slice(0, 200).flatMap((r) => Object.keys(r)))];

  const text = (v: unknown, max: number, where: string) => {
    const raw = str(v);
    if (!raw) return { value: null, flagged: false };
    const flagged = looksLikeInjection(raw);
    if (flagged) note("suspicious_text", `${where}: ${cleanText(raw, 160)}`);
    return { value: cleanText(raw, max), flagged };
  };
  /** Names must stay visible, so a name that reads like an instruction is replaced rather than hidden. */
  const nameOf = (v: unknown, fallback: string, where: string) => {
    const t = text(v, 120, where);
    return t.value && !t.flagged ? t.value : fallback;
  };

  // Restaurants, unpacking menus nested inside them.
  const nested: Row[] = [];
  const restaurants = new Map<string, Prisma.RestaurantCreateManyInput>();
  for (const [i, row] of input.restaurants.entries()) {
    const id = str(pick(row, "id", "restaurantid", "rid", "restid"));
    const rawName = pick(row, "name", "restaurantname", "title");
    if (!id || !str(rawName)) { note("rejected_restaurant", `row ${i + 1}: missing ${id ? "name" : "id"}`); continue; }
    const menu = pick(row, "dishes", "menu", "menuitems", "items");
    const { dishes: _d, menu: _m, ...rest } = row;
    if (Array.isArray(menu)) for (const d of menu) if (d && typeof d === "object") nested.push({ restaurant_id: id, ...(d as Row) });
    if (restaurants.has(id)) {
      const same = JSON.stringify(restaurants.get(id)!.raw) === JSON.stringify(rest);
      note(same ? "duplicate_restaurant" : "conflicting_restaurant", `${id}: kept the first row`);
      continue;
    }
    const loc = obj(pick(row, "location", "coordinates", "geo", "address"));
    const hours = pick(row, "hours", "openinghours", "openhours", "timings", "timing");
    const from = (pick(row, "opensat", "openingtime", "opentime", "openat", "openfrom") ?? pick(obj(hours), "open", "opens", "start", "from"));
    const until = (pick(row, "closesat", "closingtime", "closetime", "closeat", "opentill", "openuntil") ?? pick(obj(hours), "close", "closes", "end", "to"));
    const [o, c] = [parseClock(from), parseClock(until)];
    // Both ends or nothing: half a schedule is not a schedule.
    const schedule = from !== undefined || until !== undefined ? (o !== null && c !== null && o !== c ? { opensAtMin: o, closesAtMin: c } : null) : typeof hours === "string" ? parseHours(hours) : null;
    const { opensAtMin: opens, closesAtMin: closes } = schedule ?? { opensAtMin: null, closesAtMin: null };
    if (!schedule) {
      const given = hours ?? from ?? until;
      if (given === undefined) note("restaurant_without_hours", `${id}: is_open alone decides`);
      else note("invalid_hours", `${id}: ${cleanText(JSON.stringify(given), 80)} not understood, is_open alone decides`);
    }
    const openFlag = bool(pick(row, "isopen", "open", "opennow", "isopennow", "acceptingorders", "isacceptingorders", "status"));
    if (openFlag === null && (opens === null || closes === null)) note("restaurant_without_opening_data", `${id}: treated as open`);
    const cityRaw = str(pick(row, "city", "town")) ?? str(pick(loc, "city")) ?? input.defaultCity ?? null;
    if (!cityRaw) note("restaurant_without_city", `${id}: set --default-city to make it orderable`);
    const lat = num(pick(row, "lat", "latitude") ?? pick(loc, "lat", "latitude"));
    const lng = num(pick(row, "lng", "lon", "long", "longitude") ?? pick(loc, "lng", "lon", "long", "longitude"));
    const distance = num(pick(row, "distancekm", "distance", "distanceinkm"));
    if ((lat === null || lng === null) && distance === null) note("restaurant_without_location", `${id}: default distance used`);
    const desc = text(pick(row, "description", "about", "desc", "bio", "tagline"), 500, `restaurant ${id} description`);
    const fee = num(pick(row, "deliveryfee", "deliverycharge", "deliverycharges", "deliverycost"));
    const min = num(pick(row, "minorder", "minimumorder", "minordervalue", "minorderamount"));
    restaurants.set(id, {
      id, source, active: true, name: nameOf(rawName, `Restaurant ${id}`, `restaurant ${id} name`), city: cityRaw ? normaliseCity(cityRaw) : "Unknown",
      area: text(pick(row, "area", "locality", "neighbourhood", "neighborhood") ?? pick(loc, "area", "locality"), 80, `restaurant ${id} area`).value,
      cuisines: list(pick(row, "cuisines", "cuisine", "cuisinetype", "cuisinetypes")).map((c) => cleanText(c, 40)),
      description: desc.value, descriptionFlagged: desc.flagged, rating: num(pick(row, "rating", "avgrating", "averagerating", "stars")),
      isOpen: openFlag ?? true, opensAtMin: opens, closesAtMin: closes,
      avgPrepMinutes: int(num(pick(row, "avgprepminutes", "avgpreptime", "avgpreptimemin", "avgpreptimeminutes", "averagepreptime", "preptime", "preptimemin", "preptimeminutes", "prepminutes", "preparationtime"))),
      lat, lng, distanceKm: distance, deliveryFeePaise: fee === null ? null : toPaise(fee), minOrderPaise: min === null ? null : toPaise(min),
      raw: rest as Prisma.InputJsonObject,
    });
  }

  // Dishes.
  const dishRows = [...input.dishes, ...nested];
  const SPICE = ["spicelevel", "spice", "spiciness", "spicylevel"];
  const spiceMax = Math.max(3, ...dishRows.map((r) => Number(pick(r, ...SPICE))).filter(Number.isFinite));
  const spice = (row: Row): number | null => {
    const v = pick(row, ...SPICE);
    if (v === undefined) { const b = bool(pick(row, "isspicy", "spicy")); return b === null ? null : b ? 2 : 0; }
    const n = Number(v);
    if (Number.isFinite(n)) return n <= 0 ? 0 : spiceMax === 3 ? Math.min(3, Math.round(n)) : Math.ceil((n / spiceMax) * 3);
    return SPICE_WORDS[String(v).trim().toLowerCase()] ?? null;
  };

  const owners = new Map<string, Set<string>>();
  for (const r of dishRows) {
    const id = str(pick(r, "dishid", "id", "itemid", "menuitemid"));
    const rid = str(pick(r, "restaurantid", "rid", "restid", "restaurant"));
    if (id && rid) (owners.get(id) ?? owners.set(id, new Set()).get(id)!).add(rid);
  }
  const dishes = new Map<string, Prisma.DishCreateManyInput>();
  for (const [i, row] of dishRows.entries()) {
    const rid = str(pick(row, "restaurantid", "rid", "restid", "restaurant"));
    const rawName = str(pick(row, "name", "dishname", "itemname", "title", "dish"));
    const ownId = str(pick(row, "dishid", "id", "itemid", "menuitemid"));
    const label = ownId ?? `row ${i + 1}`;
    if (!rawName) { note("rejected_dish", `${label}: missing name`); continue; }
    if (!rid || !restaurants.has(rid)) { note("orphan_dish", `${label}: restaurant ${rid ?? "(none)"} does not exist`); continue; }
    const price = num(pick(row, "price", "pricerupees", "priceinr", "cost", "amount", "mrp"));
    if (price === null || price <= 0) { note("rejected_dish", `${label}: missing or invalid price`); continue; }
    let id = ownId ?? `${rid}-${createHash("sha1").update(rawName.toLowerCase()).digest("hex").slice(0, 10)}`;
    if (!ownId) note("generated_dish_id", `${label}: ${id}`);
    // Ids that are only unique within a restaurant are qualified with the restaurant id.
    if (ownId && owners.get(ownId)!.size > 1) { id = `${rid}:${ownId}`; note("qualified_dish_id", id); }

    const { diet, conflict } = resolveDiet(row);
    const ALLERGEN = ["allergens", "allergen", "allergeninfo", "allergies", "containsallergens"];
    // An explicit empty array means "none declared"; a missing or blank field means "not known".
    const rawAllergens = Object.entries(row).find(([k]) => ALLERGEN.includes(key(k)))?.[1];
    consult(row, ALLERGEN);
    const al = parseDishAllergens(rawAllergens);
    if (!MOCK_WORDS.test(rawName)) for (const [word, allergen] of NAMED_ALLERGENS) {
      if (word.test(rawName) && !al.allergens.includes(allergen)) {
        al.allergens = [...al.allergens, allergen].sort();
        note("allergen_added_from_name", `${id}: "${cleanText(rawName, 60)}" does not declare ${allergen}`);
      }
    }
    if (diet === "UNKNOWN") note("dish_without_diet", `${id}: ${JSON.stringify(pick(row, "diet", "vegtype", "diettype", "foodtype", "type") ?? null)}`);
    if (conflict) note("conflicting_diet", `${id}: strictest reading ${diet} used`);
    if (al.status === "UNKNOWN") note("dish_without_allergen_data", `${id}: hidden from users with allergies`);
    if (al.unrecognised.length) note("unrecognised_allergen", `${id}: ${al.unrecognised.join(", ")}`);
    if ((diet === "VEG" || diet === "JAIN") && MEAT_WORDS.test(rawName) && !MOCK_WORDS.test(rawName)) note("name_contradicts_diet_label", `${id}: "${cleanText(rawName, 60)}" is labelled ${diet}; metadata kept`);

    if (dishes.has(id)) {
      const first = dishes.get(id)!;
      if (JSON.stringify(first.raw) === JSON.stringify(row)) { note("duplicate_dish", id); continue; }
      const before = first.allergens as string[];
      if (first.diet !== diet || first.allergenStatus !== al.status || before.join() !== al.allergens.join()) {
        // Conflicting safety data: keep the union, take the stricter diet, and mark it unverified.
        first.allergens = [...new Set([...before, ...al.allergens])].sort();
        first.allergenStatus = "AMBIGUOUS";
        first.diet = first.diet === "UNKNOWN" || diet === "UNKNOWN" ? "UNKNOWN" : STRICTNESS[Math.max(STRICTNESS.indexOf(first.diet as DishDiet), STRICTNESS.indexOf(diet))]!;
      }
      note("conflicting_dish", `${id}: kept the first row`);
      continue;
    }
    const desc = text(pick(row, "description", "desc", "about", "details"), 400, `dish ${id} description`);
    dishes.set(id, {
      id, source, restaurantId: rid, name: nameOf(rawName, `Dish ${id}`, `dish ${id} name`), description: desc.value, descriptionFlagged: desc.flagged,
      category: text(pick(row, "category", "course", "section", "cuisine"), 60, `dish ${id} category`).value,
      tags: list(pick(row, "tags", "labels")).filter((t) => !looksLikeInjection(t)).map((t) => cleanText(t, 40)),
      pricePaise: toPaise(price), diet, allergens: al.allergens, allergenStatus: al.status, spiceLevel: spice(row),
      prepMinutes: int(num(pick(row, "prepminutes", "preptime", "preptimemin", "preptimemins", "preptimeminutes", "preparationtime", "cookingtime"))),
      rating: num(pick(row, "rating", "avgrating", "stars")), available: bool(pick(row, "available", "isavailable", "instock", "availability")) ?? true,
      raw: row as Prisma.InputJsonObject,
    });
  }

  const intents = new Map<string, Prisma.SampleIntentCreateManyInput>();
  for (const [i, row] of input.intents.entries()) {
    const t = str(pick(row, "text", "intent", "query", "prompt", "utterance", "message", "userquery", "request", "input"));
    if (!t) { note("rejected_intent", `row ${i + 1}: no text field; columns ${Object.keys(row).join(", ")}`); continue; }
    const id = str(pick(row, "id", "intentid")) ?? `intent-${String(i + 1).padStart(3, "0")}`;
    if (intents.has(id)) { note("duplicate_intent", id); continue; }
    intents.set(id, { id, source, text: t, raw: row as Prisma.InputJsonObject });
  }

  // An ignored column can hide safety data, so every one is named.
  for (const [kind, rows] of [["restaurants", input.restaurants], ["dishes", dishRows]] as const) {
    const ignored = new Set(rows.flatMap((r) => Object.keys(r).filter((k) => !consulted.get(r)?.has(key(k)))));
    for (const c of ignored) note("unmapped_column", `${kind}.${c}`);
  }

  const withDishes = new Set([...dishes.values()].map((d) => d.restaurantId));
  for (const id of restaurants.keys()) if (!withDishes.has(id)) note("restaurant_without_dishes", id);
  Object.assign(counts, {
    input_restaurants: input.restaurants.length, input_dishes: dishRows.length, input_intents: input.intents.length,
    restaurants: restaurants.size, dishes: dishes.size, intents: intents.size,
  });
  return {
    restaurants: [...restaurants.values()], dishes: [...dishes.values()], intents: [...intents.values()],
    report: {
      source, files: input.files ?? {}, counts, notes,
      columns: { restaurants: columns(input.restaurants), dishes: columns(dishRows), intents: columns(input.intents) },
    },
  };
}

export function loadDirectory(dir: string, source: Source, defaultCity?: string): Parsed {
  const files = {
    restaurants: findFile(dir, ["restaurants", "restaurant"]),
    dishes: findFile(dir, ["dishes", "dish", "menu", "menu_items"]),
    intents: findFile(dir, ["intents", "sample_intents", "sample-intents"]),
  };
  if (!files.restaurants) throw new Error(`No restaurants.json or restaurants.csv in ${dir}. See data/README.md.`);
  const parsed = parseDataset({
    source, defaultCity, files,
    restaurants: readRows(files.restaurants, ["restaurants"]),
    dishes: files.dishes ? readRows(files.dishes, ["dishes", "menu"]) : [],
    intents: files.intents ? readRows(files.intents, ["intents", "queries"]) : [],
  });
  if (!parsed.dishes.length) throw new Error("No usable dishes found. Supply dishes.json/.csv, or nest menus inside restaurants.json.");
  return parsed;
}

// ---------------------------------------------------------------- writing

async function chunked<T>(items: T[], size: number, fn: (x: T) => Promise<unknown>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
}

/**
 * Upserts by id, so re-running gives the same result. Rows no longer in the files are
 * switched off rather than deleted, because past orders still refer to them.
 */
export async function applyDataset(prisma: PrismaClient, p: Parsed) {
  const { source } = p.report;
  if (source === "FIXTURE" && (await prisma.restaurant.count({ where: { source: "DATASET", active: true } }))) {
    throw new Error("The real dataset is already loaded; refusing to mix in development fixtures.");
  }
  await chunked(p.restaurants, 8, ({ id, ...d }) => prisma.restaurant.upsert({ where: { id }, create: { id, ...d }, update: d }));
  await chunked(p.dishes, 8, ({ id, ...d }) => prisma.dish.upsert({ where: { id }, create: { id, ...d }, update: d }));
  const rids = p.restaurants.map((r) => r.id!);
  const dids = p.dishes.map((d) => d.id!);
  // Loading the real dataset also retires every development fixture.
  const retired = await prisma.restaurant.updateMany({ where: { id: { notIn: rids }, active: true }, data: { active: false } });
  const off = await prisma.dish.updateMany({ where: { id: { notIn: dids }, available: true }, data: { available: false } });
  await prisma.$transaction([prisma.sampleIntent.deleteMany({}), prisma.sampleIntent.createMany({ data: p.intents })]);
  return { retired_restaurants: retired.count, retired_dishes: off.count };
}
