import "server-only";

/** Turns running in this process, so that Stop acts at once. Another process learns of it from its next beat. Next may load this file once per route, hence `globalThis`. */
const shared = globalThis as { twiggyRunningTurns?: Map<string, () => void> };
export const runningTurns = (shared.twiggyRunningTurns ??= new Map());
