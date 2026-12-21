import { AppError } from "@twiggy/shared";
import { TwiggyMcp } from "@twiggy/agent";
import { MCP_URL, commerce, handler, readJson, requireToken } from "@/lib/server";

/**
 * The Confirm button. `acknowledge` lists the extra approvals the user ticked, which are
 * recorded against the exact total they saw. The order itself still goes through MCP.
 */
export const POST = handler(async (req) => {
  const { confirmation_id, acknowledge, total, place = true } = await readJson(req);
  if (typeof confirmation_id !== "string") throw new AppError("VALIDATION_ERROR", "confirmation_id is required");
  const token = await requireToken();
  if (Array.isArray(acknowledge) && acknowledge.length) {
    await commerce("POST", `/api/confirmations/${encodeURIComponent(confirmation_id)}/approve`, token, { acknowledge, total });
  }
  if (!place) return Response.json({ approved: true });
  const mcp = await TwiggyMcp.connect(MCP_URL, token);
  try {
    const r = await mcp.call("place_order", { confirmation_id });
    return Response.json(r.ok ? { data: r.data } : { error: r.error });
  } finally { await mcp.close(); }
});
