import type { UserView } from "@twiggy/shared";
import { clearToken, commerce, handler, readJson, setToken } from "@/lib/server";

/** Signs in, or signs up when `signup` is true. The token stays in an httpOnly cookie. */
export const POST = handler(async (req) => {
  const { signup, ...body } = await readJson(req);
  const r = await commerce<{ token: string; user: UserView }>("POST", signup === true ? "/api/auth/signup" : "/api/auth/login", null, body);
  await setToken(r.token);
  return Response.json({ user: r.user });
});
export const DELETE = handler(async () => { await clearToken(); return Response.json({ ok: true }); });
