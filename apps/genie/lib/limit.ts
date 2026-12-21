import "server-only";

/** Recent transcriptions in this process, by user. Next may load this file once per route, hence `globalThis`. */
const shared = globalThis as { twiggyVoiceUse?: { user: string; at: number }[] };
const WINDOW_MS = 60_000;
const PER_USER = 10;
/** Accounts are free to create, so one person's limit does not limit the bill. */
const ALL_USERS = 60;

/** Counts one use, or returns false if there have been too many in the last minute. */
export function allowVoice(user: string, now = Date.now()): boolean {
  const recent = (shared.twiggyVoiceUse ?? []).filter((u) => now - u.at < WINDOW_MS);
  shared.twiggyVoiceUse = recent;
  if (recent.length >= ALL_USERS || recent.filter((u) => u.user === user).length >= PER_USER) return false;
  recent.push({ user, at: now });
  return true;
}
