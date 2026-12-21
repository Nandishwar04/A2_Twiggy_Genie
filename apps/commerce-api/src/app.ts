import express, { type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { ZodError } from "zod";
import { AppError } from "@twiggy/shared";
import * as auth from "./auth";
import * as cart from "./cart";
import * as catalog from "./catalog";
import * as conv from "./conversations";
import * as orders from "./orders";
import * as turns from "./turns";
import type { Ctx } from "./context";

export function createApp(ctx: Ctx, opts: { rateLimits?: boolean } = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());

  const limit = (max: number) => rateLimit({
    windowMs: 60_000, limit: max, standardHeaders: true, legacyHeaders: false, skip: () => opts.rateLimits === false,
    handler: (_q, _s, next) => next(new AppError("RATE_LIMITED", "Too many requests, try again in a minute")),
  });
  const small = express.json({ limit: "32kb" });
  const guard = auth.requireAuth(ctx);

  app.get("/health", async (_q, s) => {
    await ctx.prisma.$queryRaw`SELECT 1`;
    s.json({ status: "ok", service: "commerce-api" });
  });

  app.post("/api/auth/signup", limit(60), small, async (q, s) => { s.status(201).json(await auth.signup(ctx, q.body)); });
  app.post("/api/auth/login", limit(60), small, async (q, s) => { s.json(await auth.login(ctx, q.body)); });
  app.post("/api/eval/token", limit(300), small, async (q, s) => {
    if (!ctx.config.evalTokenEnabled) throw new AppError("NOT_FOUND", "Not found");
    s.json(await auth.createEvalToken(ctx, q.body ?? {}));
  });

  const api = express.Router();
  api.use(guard);
  // Conversations and finished turns are the only large payloads.
  api.get("/conversations/latest", async (q, s) => { s.json({ conversation: await conv.latestConversation(ctx, q.user!.id) }); });
  api.post("/conversations", async (q, s) => { s.status(201).json(await conv.createConversation(ctx, q.user!.id)); });
  api.get("/conversations/:id", async (q, s) => { s.json(await conv.getConversation(ctx, q.user!.id, q.params.id)); });
  api.put("/conversations/:id", express.json({ limit: "8mb" }), async (q, s) => { s.json(await conv.saveConversation(ctx, q.user!.id, String(q.params.id), q.body)); });

  api.post("/turns/:id/finish", express.json({ limit: "8mb" }), async (q, s) => { s.json(await turns.finishTurn(ctx, q.user!.id, String(q.params.id), q.body)); });

  api.use(small);
  api.post("/turns", async (q, s) => { s.status(201).json(await turns.startTurn(ctx, q.user!.id, q.body)); });
  api.post("/turns/:id/beat", async (q, s) => { s.json(await turns.beat(ctx, q.user!.id, q.params.id)); });
  api.post("/turns/:id/stop", async (q, s) => { s.json(await turns.stopTurn(ctx, q.user!.id, q.params.id)); });

  api.get(["/auth/me", "/profile"], (q, s) => { s.json({ user: auth.userView(q.user!) }); });
  api.patch("/profile", async (q, s) => { s.json({ user: await auth.updateProfile(ctx, q.user!.id, q.body) }); });

  api.get("/restaurants", async (q, s) => { s.json(await catalog.listRestaurants(ctx, q.user!, q.query)); });
  api.get(["/restaurants/search", "/dishes/search"], async (q, s) => { s.json(await catalog.search(ctx, q.user!, q.query)); });
  api.get("/restaurants/:id", async (q, s) => { s.json(await catalog.getRestaurant(ctx, q.user!, q.params.id)); });
  api.get("/restaurants/:id/menu", async (q, s) => { s.json(await catalog.getMenu(ctx, q.user!, q.params.id, q.query)); });

  api.get("/cart", async (q, s) => { s.json(await cart.viewCart(ctx, q.user!)); });
  api.delete("/cart", async (q, s) => { s.json(await cart.clearCart(ctx, q.user!.id)); });
  api.post("/cart/items", async (q, s) => { s.json(await cart.addItem(ctx, q.user!.id, q.body)); });
  api.patch("/cart/items/:dishId", async (q, s) => { s.json(await cart.setQuantity(ctx, q.user!.id, q.params.dishId, q.body)); });
  api.delete("/cart/items/:dishId", async (q, s) => { s.json(await cart.removeItem(ctx, q.user!.id, q.params.dishId)); });

  api.post("/orders/preview", async (q, s) => { s.status(201).json(await orders.preview(ctx, q.user!.id, q.body)); });
  api.get("/confirmations/:id", async (q, s) => { s.json(await orders.getConfirmation(ctx, q.user!.id, q.params.id)); });
  api.post("/confirmations/:id/approve", async (q, s) => { s.json(await orders.approve(ctx, q.user!.id, q.params.id, q.body)); });
  api.post("/orders", async (q, s) => { s.status(201).json(await orders.placeOrder(ctx, q.user!.id, q.body)); });
  api.get("/orders", async (q, s) => { s.json(await orders.listOrders(ctx, q.user!)); });
  api.get("/orders/:id", async (q, s) => { s.json(await orders.getOrder(ctx, q.user!.id, q.params.id)); });
  api.post("/orders/:id/cancel", async (q, s) => { s.json(await orders.cancelOrder(ctx, q.user!.id, q.params.id)); });
  app.use("/api", api);

  app.use(() => { throw new AppError("NOT_FOUND", "Not found"); });
  app.use((err: unknown, _q: Request, s: Response, _next: NextFunction) => {
    let e: AppError;
    if (err instanceof AppError) e = err;
    else if (err instanceof ZodError) {
      e = new AppError("VALIDATION_ERROR", err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
    } else if (typeof (err as { status?: unknown })?.status === "number" && (err as { status: number }).status < 500) {
      e = new AppError("VALIDATION_ERROR", "Malformed request");
    } else {
      console.error(err);
      e = new AppError("INTERNAL", "Something went wrong");
    }
    s.status(e.status).json(e);
  });
  return app;
}
