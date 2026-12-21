import { AppError } from "@twiggy/shared";
import { TwiggyMcp } from "@twiggy/agent";
import { MCP_URL, handler, readJson, requireToken } from "@/lib/server";

/** Buttons use the same MCP tools as the agent. place_order is not here: it needs /api/confirm. */
const DIRECT = new Set(["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "track_order", "cancel_order"]);

export const POST = handler(async (req) => {
  const { name, args } = await readJson(req);
  if (typeof name !== "string" || !DIRECT.has(name)) throw new AppError("VALIDATION_ERROR", "Unknown action");
  const token = await requireToken();
  const mcp = await TwiggyMcp.connect(MCP_URL, token);
  try {
    const r = await mcp.call(name, (args ?? {}) as Record<string, unknown>);
    return Response.json(r.ok ? { data: r.data } : { error: r.error });
  } finally { await mcp.close(); }
});
