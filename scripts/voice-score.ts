/** Scores transcripts alone, before any agent sees them: an agent that guesses the meaning does not make a wrong transcript right. */
export interface Utterance { said: string; /** Every one must be heard. Each lists the ways to write one important thing. */ must: string[] }

const NOT = "nahi|nahin|nahee|nai";
export const UTTERANCES: Utterance[] = [
  { said: "Mujhe ek vegetarian restaurant dikhao.", must: ["vegetarian", "restaurant"] },
  { said: "Teen hundred rupees ke andar best option batao.", must: ["300|teen hundred|three hundred|teen sau", "andar", "best option"] },
  { said: "Ek paneer biryani add kar do.", must: ["ek|1|one", "paneer", "biryani|biriyani", "add"] },
  { said: "Quantity two kar do.", must: ["quantity", "two|2"] },
  { said: "Cart dikhao.", must: ["cart"] },
  { said: "Is restaurant ka full menu dikhao.", must: ["restaurant", "full menu"] },
  { said: "Nahi, order place mat karna.", must: [NOT, "order", "mat"] },
  { said: "Haan, confirm kar do.", must: ["haan|haa|ha|han", "confirm"] },
  { said: "Mera latest order track karo.", must: ["latest", "order", "track"] },
  { said: "Order cancel kar do.", must: ["order", "cancel"] },
];

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const has = (text: string, words: string) => words.split("|").some((w) => ` ${text} `.includes(` ${w} `));
const negated = (text: string) => has(text, `${NOT}|mat`);

/** Words added, dropped or changed, as in the usual word error rate. */
function edits(a: string[], b: string[]): number {
  let row = [0, ...b.map((_, i) => i + 1)];
  a.forEach((x, i) => {
    const next = [i + 1];
    b.forEach((y, j) => next.push(Math.min(next[j]! + 1, row[j + 1]! + 1, row[j]! + (x === y ? 0 : 1))));
    row = next;
  });
  return row.at(-1)!;
}

export function scoreTranscript(u: Utterance, heard: string) {
  const text = plain(heard); const said = plain(u.said).split(" ");
  const missing = u.must.filter((m) => !has(text, m));
  const roman = !/(?!\p{Script=Latin})\p{L}/u.test(heard);
  // A no that turns into a yes, or the other way round, is worse than any spelling.
  const flipped = negated(text) !== negated(plain(u.said));
  return { pass: !missing.length && roman && !flipped, missing, roman, flipped, wordErrorRate: edits(said, text ? text.split(" ") : []) / said.length };
}
