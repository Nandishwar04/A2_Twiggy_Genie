const NEGATIVE = /\b(don'?t|do not|not|no|nope|wait|hold|stop|cancel|instead|change|remove|add|swap|replace|without|before|after|but|if|unless|later|make it|what|which|how|why)\b|\?/i;
/** The same in Hinglish, plus new quantities: "confirm mat karo" and "haan, 2 kar do" are not a yes to what was shown. */
const NEGATIVE_HINGLISH = /\b(nah?ii?n?|nhi|nai|mat|na|ruk(o|iye|na|ja|jao)?|baad|pehle|lekin|magar|par|agar|bina|badal\w*|badl\w*|hata\w*|aur|kya|kyu[n]?|kitn\w+|kaun\w*|kaise|quantity|plates?|two|three|four|five|teen|char|chaar|paanch|panch|[2-9])\b/i;
/** Nothing below can read other scripts, so "confirm मत करो" must not count as "confirm". */
const OTHER_SCRIPT = /(?!\p{Script=Latin})\p{L}/u;
const AFFIRMATIVE =
  /^(ok(ay)?|yes|yep|yeah|yup|sure|perfect|great|good|alright|haan?|please)?\s*(please|then)?\s*(i\s+)?(confirm(ed)?|approved?|go ahead|proceed|do it|place (it|the order|my order|this order|that order|order)|order it|book it|kar do|yes|yep|yeah|yup|haan|looks good|sounds good)\b/i;

/**
 * Deliberately strict. A false negative costs the user one more tap on the Confirm
 * button; a false positive would spend their money.
 */
export function isExplicitConfirmation(message: string): boolean {
  const text = message.replace(/[’]/g, "'").replace(/[,.!]+/g, " ").replace(/\s+/g, " ").trim();
  if (!text || text.split(" ").length > 14 || NEGATIVE.test(text) || NEGATIVE_HINGLISH.test(text) || OTHER_SCRIPT.test(text)) return false;
  return AFFIRMATIVE.test(text);
}

export function asksToCancel(message: string): boolean {
  const text = message.replace(/[’]/g, "'");
  if (/\b(don'?t|do not|never) cancel\b/i.test(text)) return false;
  if (/\bcancel\s+(order\s+)?((mat|nah?ii?n?|nhi|nai)\b|मत|नहीं|नही)|\b(mat|nah?ii?n?|nhi|nai)\s+cancel\b/i.test(text)) return false;
  return /\bcancel(l?ed|l?ing|lation)?\b|\bcall (it|the order) off\b|\bdon'?t want (it|the order|this|that)\b/i.test(text);
}

export interface GuardState {
  /**
   * The confirmation the user is currently being asked about: the last preview of an *earlier* turn,
   * so they have had a chance to read it. Empty once the cart changes. At most one entry.
   */
  presented: string[];
}

/**
 * Second line of defence, in code rather than in the prompt. The backend guarantees
 * that a preview happened; this guarantees that the person answered it. Returns a
 * reason to block, or null.
 */
export function guardToolCall(name: string, input: Record<string, unknown>, userMessage: string, state: GuardState): string | null {
  if (name === "place_order") {
    if (state.presented.at(-1) !== input.confirmation_id) {
      return "Blocked: this is not a preview the user has been shown and can still agree to. Call preview_order if the cart has changed, ask them to confirm, and end your turn.";
    }
    if (!isExplicitConfirmation(userMessage)) {
      return "Blocked: the user's last message is not a clear confirmation. Ask them to reply \"confirm\" or press the Confirm button.";
    }
  }
  if (name === "cancel_order" && !asksToCancel(userMessage)) {
    return "Blocked: the user's last message does not ask to cancel. Ask them first.";
  }
  return null;
}

