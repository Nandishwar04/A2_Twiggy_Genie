import { commerce, handler, readJson, requireToken } from "@/lib/server";

export const PATCH = handler(async (req) => Response.json(await commerce("PATCH", "/api/profile", await requireToken(), await readJson(req))));
/** Gives the signed-in user their own token to paste into an external MCP client. */
export const POST = handler(async () => Response.json({ token: await requireToken() }));
