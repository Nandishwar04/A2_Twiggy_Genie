/**
 * npm run seed                 import the assignment dataset from data/
 * npm run seed -- --dry-run    parse and report without writing
 * npm run seed:dev             load the synthetic development fixtures
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { createPrisma } from "@twiggy/database";
import { ROOT } from "./env";
import { applyDataset, loadDirectory } from "./importer";

const { values: a } = parseArgs({
  options: { fixtures: { type: "boolean" }, "dry-run": { type: "boolean" }, dir: { type: "string" }, "default-city": { type: "string" } },
});
const dir = resolve(ROOT, a.dir ?? (a.fixtures ? "fixtures" : "data"));

try {
  const parsed = loadDirectory(dir, a.fixtures ? "FIXTURE" : "DATASET", a["default-city"]);
  const { report } = parsed;
  console.log(a.fixtures ? "SYNTHETIC development fixtures (not the assignment dataset)" : `Dataset from ${dir}`);
  console.table(report.counts);
  for (const [kind, items] of Object.entries(report.notes)) console.log(`${kind}: ${items.slice(0, 3).join(" | ")}${items.length > 3 ? " …" : ""}`);
  for (const [kind, what] of [["invalid_hours", "opening hours that could not be read"], ["restaurant_without_hours", "no opening hours"]] as const) {
    if (report.counts[kind]) console.warn(`Warning: ${report.counts[kind]} restaurants have ${what}. Only is_open decides whether they take orders.`);
  }
  if (report.notes.unmapped_column) console.warn(`Warning: these columns were not imported: ${report.notes.unmapped_column.join(", ")}. Check that none of them holds diet or allergen data.`);
  if ((report.counts.dish_without_diet ?? 0) > report.counts.dishes! / 10) console.warn("Warning: many dishes have no recognised diet. The diet column is probably not mapped.");
  if (!a.fixtures) {
    for (const [k, want] of Object.entries({ restaurants: 120, dishes: 3000, intents: 40 })) {
      if (report.counts[k] !== want) console.warn(`Note: expected ${want} ${k}, imported ${report.counts[k]}`);
    }
  }
  mkdirSync(resolve(ROOT, "reports"), { recursive: true });
  const out = resolve(ROOT, "reports", a.fixtures ? "import-fixtures.json" : "import-dataset.json");
  writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(`Full report: ${out}`);
  if (a["dry-run"]) console.log("Dry run: nothing written.");
  else {
    const prisma = createPrisma();
    console.log("Applied:", await applyDataset(prisma, parsed));
    await prisma.$disconnect();
  }
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
