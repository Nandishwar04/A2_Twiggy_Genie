/**
 * The food pictures. Nothing here calls an image service or costs money.
 *   npm run food:photos                   what is missing, with the prompt for each
 *   npm run food:photos -- <folder>       imports <slug>.png, .jpg or .webp files from a folder
 * Only import pictures that were generated for this project or that it has a licence for. They are decoration: nothing reads a diet or an allergen from them.
 */
import { readdirSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { FOODS } from "../apps/genie/lib/food";
import { ROOT } from "./env";

const OUT = resolve(ROOT, "apps/genie/public/food");
const SIZE = 900;

export const promptFor = (subject: string) => `${subject} Professional food photograph, three-quarter overhead angle, dish filling most of the frame, soft natural window light from the left, plain warm pale stone tabletop, realistic appetising texture. No text, no logos, no people, no hands.`;

async function main() {
  const folder = process.argv[2];
  if (folder) {
    // Comes with Next.js, which uses it for the same purpose.
    const { default: sharp } = await import("sharp");
    for (const file of readdirSync(folder).sort()) {
      if (!/\.(png|jpe?g|webp)$/i.test(file)) continue;
      const slug = file.slice(0, -extname(file).length);
      if (!FOODS.some((f) => f.slug === slug)) { console.warn(`Skipped ${file}: no dish has that name.`); continue; }
      const { size } = await sharp(join(folder, file)).resize(SIZE, SIZE, { fit: "cover" }).webp({ quality: 80 }).toFile(join(OUT, `${slug}.webp`));
      console.log(`${slug}.webp, ${Math.round(size / 1024)} KB`);
    }
  }
  const have = readdirSync(OUT).filter((f) => f.endsWith(".webp")).map((f) => f.slice(0, -5)).filter((s) => FOODS.some((f) => f.slug === s)).sort();
  writeFileSync(resolve(ROOT, "apps/genie/lib/food-photos.json"), `${JSON.stringify(have, null, 2)}\n`);
  const missing = FOODS.filter((f) => !have.includes(f.slug));
  console.log(`${have.length} of ${FOODS.length} pictures present.`);
  if (!folder) for (const f of missing) console.log(`\n${f.slug}\n  ${promptFor(f.subject)}`);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
