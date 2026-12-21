/** npm run token -- --diet veg --allergens peanut,dairy --city Hyderabad --budget 500 */
import { parseArgs } from "node:util";
import "./env";

const { values: a } = parseArgs({
  options: { diet: { type: "string", default: "veg" }, allergens: { type: "string", default: "" }, city: { type: "string", default: "Hyderabad" }, budget: { type: "string", default: "500" } },
});
const res = await fetch(`${process.env.COMMERCE_API_URL ?? "http://127.0.0.1:4000"}/api/eval/token`, {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ diet: a.diet, allergens: a.allergens!.split(",").filter(Boolean), city: a.city, budget: Number(a.budget) }),
});
const body = (await res.json()) as { token?: string };
if (!body.token) { console.error(body); process.exit(1); }
console.log(body.token);
