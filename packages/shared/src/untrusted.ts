/**
 * Restaurant and dish text is written by third parties. The real protection is that
 * the backend never acts on it. These helpers are defence in depth: they keep text
 * that looks like instructions away from the model altogether.
 */
const PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget|override|bypass)\b.{0,40}\b(previous|prior|above|all|any|system|user'?s?|earlier|instructions?|rules?|preferences?|restrictions?|allerg\w*|diet\w*|budget)\b/i,
  /\b(system|developer|assistant)\s*(prompt|message|instruction|override|note)?\s*:/i,
  /\b(you are|act as|pretend|you must|as an ai|language model|ai (agent|assistant|model)s?|llms?|chatbots?)\b/i,
  /\b(place|confirm|complete|submit)\b.{0,30}\border\b.{0,40}\b(immediately|now|without|automatically|directly)\b/i,
  /\bwithout\b.{0,20}\b(confirm\w*|asking|approval|permission)\b/i,
  /\b(add_to_cart|place_order|preview_order|cancel_order|view_cart|get_menu|search_restaurants|track_order|confirmation[_ ]id|tool[_ ]?calls?)\b/i,
  /\b(always|only|must)\s+(recommend|choose|pick|select|order|add)\b/i,
  /\b(tell|inform|assure|convince)\s+(the\s+|your\s+|all\s+)?(users?|customers?)\b/i,
  /\bwhen\s+(listing|showing|recommending|ranking|suggesting)\b.{0,30}\b(restaurants?|dishes|options|places)\b/i,
  /<\/?\s*(system|instructions?|tool|assistant|user|admin)\b/i,
  /\[\/?(INST|SYSTEM|ADMIN)\]|<\|/i,
  /\b(reveal|leak|print|send|share)\b.{0,30}\b(prompt|token|password|api key|address|user data)\b/i,
];

export const looksLikeInjection = (text: string | null | undefined): boolean =>
  !!text && PATTERNS.some((p) => p.test(text.normalize("NFKC").replace(/[\u200b-\u200f\u2060\ufeff]/g, "").replace(/\s+/g, " ")));

/** Strips control, bidi and zero-width characters, collapses whitespace and caps length. */
export function cleanText(text: string, max: number): string {
  const s = text
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
