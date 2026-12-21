export class ActionError extends Error {
  constructor(readonly code: string, message: string, readonly details?: Record<string, unknown>) { super(message); }
}

export async function http<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    // A Blob is sent as it is, with its own type.
    const raw = body === undefined || body instanceof Blob;
    res = await fetch(path, { method, signal, headers: raw ? {} : { "content-type": "application/json" }, body: raw ? body : JSON.stringify(body) });
  } catch { throw new ActionError("NETWORK", "You appear to be offline. Try again."); }
  const data = await res.json().catch(() => ({ error: { code: "INTERNAL", message: "Something went wrong" } }));
  if (data.error) {
    if (data.error.code === "UNAUTHENTICATED") window.location.assign("/login");
    throw new ActionError(data.error.code, data.error.message, data.error.details);
  }
  return data as T;
}
export const tool = async <T,>(name: string, args: Record<string, unknown> = {}) => (await http<{ data: T }>("POST", "/api/tool", { name, args })).data;
export const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
export const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
