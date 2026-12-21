import { AppError } from "@twiggy/shared";
import { commerce, handler, readJson, requireToken } from "@/lib/server";
import { runningTurns } from "@/lib/running";

/** Asks a turn to stop. What had already happened is reported by the turn itself, at the end of its stream. */
export const POST = handler(async (req) => {
  const { turn_id } = await readJson(req);
  if (typeof turn_id !== "string") throw new AppError("VALIDATION_ERROR", "turn_id is required");
  // The Commerce API checks that the turn belongs to this user, so nobody can stop someone else's.
  const r = await commerce<object>("POST", `/api/turns/${encodeURIComponent(turn_id)}/stop`, await requireToken());
  runningTurns.get(turn_id)?.();
  return Response.json(r);
});
