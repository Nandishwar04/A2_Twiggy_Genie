import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startStack, type Stack } from "../../../test/stack";

let s: Stack;
beforeAll(async () => { s = await startStack("auth"); });
afterAll(() => s.close());

const signup = (over: object = {}) => s.api(null, "POST", "/api/auth/signup", { email: "Asha@example.com", password: "correct horse", name: "Asha", city: "hyderabad", diet: "veg", ...over });
const dishesOf = (r: { body: any }) => r.body.results.flatMap((x: any) => x.dishes) as any[];

describe("authentication", () => {
  it("signs up, logs in case-insensitively, and never exposes the hash", async () => {
    const r = await signup();
    expect(r.status).toBe(201);
    expect(r.body.user).toMatchObject({ email: "asha@example.com", city: "Hyderabad", diet: "veg" });
    expect(JSON.stringify(r.body)).not.toMatch(/scrypt|password/i);
    expect((await s.prisma.user.findUniqueOrThrow({ where: { email: "asha@example.com" } })).passwordHash).toMatch(/^scrypt\$/);
    expect((await s.api(null, "POST", "/api/auth/login", { email: "ASHA@example.com", password: "correct horse" })).status).toBe(200);
    expect((await signup()).body.error.code).toBe("EMAIL_TAKEN");
  });
  it("gives the same answer for a wrong password and an unknown email", async () => {
    const a = await s.api(null, "POST", "/api/auth/login", { email: "asha@example.com", password: "nope" });
    const b = await s.api(null, "POST", "/api/auth/login", { email: "ghost@example.com", password: "nope" });
    expect(a).toEqual(b);
    expect(a.status).toBe(401);
  });
  it("rejects weak passwords, unknown fields, and allergens it cannot check", async () => {
    expect((await signup({ email: "b@x.com", password: "short" })).status).toBe(400);
    expect((await signup({ email: "b@x.com", isEval: true })).status).toBe(400);
    expect((await signup({ email: "b@x.com", allergens: ["kryptonite"] })).body.error.message).toMatch(/kryptonite/);
  });
  it("requires a valid token everywhere", async () => {
    for (const p of ["/api/auth/me", "/api/cart", "/api/restaurants", "/api/orders", "/api/conversations/latest"]) expect((await s.api(null, "GET", p)).status, p).toBe(401);
    const { token } = await s.user();
    const [h, p] = token.split(".");
    const none = Buffer.from('{"alg":"none"}').toString("base64url");
    for (const t of ["junk", `${h}.${p}.AAAA`, `${none}.${p}.`]) expect((await s.api(t, "GET", "/api/auth/me")).status).toBe(401);
  });
  it("updates the profile", async () => {
    const u = await s.user();
    const r = await u.patch("/api/profile", { diet: "jain", allergens: ["Peanuts", "milk"], budget: null });
    expect(r.body.user).toMatchObject({ diet: "jain", allergens: ["dairy", "peanut"], budget: null });
    expect((await u.patch("/api/profile", { id: "someone-else" })).status).toBe(400);
  });
});

describe("evaluation tokens", () => {
  it("returns only a token, for a new user each time", async () => {
    const body = { diet: "veg", allergens: [], city: "Hyderabad", budget: 500 };
    const [a, b] = await Promise.all([1, 2].map(() => s.api(null, "POST", "/api/eval/token", body)));
    expect(Object.keys(a!.body)).toEqual(["token"]);
    const [ua, ub] = await Promise.all([a!, b!].map((x) => s.api(x.body.token, "GET", "/api/auth/me")));
    expect(ua!.body.user).toMatchObject({ is_eval: true, diet: "veg", budget: 500, city: "Hyderabad" });
    expect(ua!.body.user.id).not.toBe(ub!.body.user.id);
  });
  it("ignores attempts to name an existing user, and eval users cannot log in", async () => {
    const victim = await s.prisma.user.findUniqueOrThrow({ where: { email: "asha@example.com" } });
    const r = await s.api(null, "POST", "/api/eval/token", { diet: "veg", id: victim.id, userId: victim.id, email: victim.email, sub: victim.id });
    const me = (await s.api(r.body.token, "GET", "/api/auth/me")).body.user;
    expect(me.id).not.toBe(victim.id);
    expect(me.email).not.toBe(victim.email);
    expect((await s.api(null, "POST", "/api/auth/login", { email: me.email, password: "" })).status).toBe(401);
  });
});

describe("search and menus", () => {
  it("answers the headline request", async () => {
    const u = await s.user({ diet: "veg", budget: 500 });
    const r = await u.get("/api/restaurants/search?query=something%20spicy&max_total=300&max_eta_minutes=30&exclude_allergens=peanut");
    const dishes = dishesOf(r);
    expect(dishes.length).toBeGreaterThan(0);
    for (const d of dishes) {
      expect(["VEG", "JAIN"]).toContain(d.diet);
      expect(d.allergens).not.toContain("peanut");
      expect(d.allergen_status).toBe("KNOWN");
      expect(d.estimated_total).toBeLessThanOrEqual(300);
      expect(d.eta_minutes).toBeLessThanOrEqual(30);
      expect(d.spice_level).toBeGreaterThanOrEqual(2);
    }
    expect(r.body.excluded.allergen).toBeGreaterThan(0);
  });
  it("stays in the user's city and leaves out closed restaurants", async () => {
    const u = await s.user();
    const all = await u.get("/api/restaurants/search?limit=100");
    expect(new Set(all.body.results.map((r: any) => r.city))).toEqual(new Set(["Hyderabad"]));
    expect(all.body.results.some((r: any) => r.restaurant_id === "dev-r-07")).toBe(false);
    const closed = await u.get("/api/restaurants/search?query=counter&include_closed=true");
    expect(closed.body.results[0]).toMatchObject({ restaurant_id: "dev-r-07", is_open: false });
  });
  it("applies the default budget unless the request names one", async () => {
    const u = await s.user({ budget: 100 });
    expect(dishesOf(await u.get("/api/dishes/search")).every((d) => d.estimated_total <= 100)).toBe(true);
    expect((await u.get("/api/dishes/search?max_total=400&sort=price")).body.applied.max_total).toBe(400);
  });
  it("sorts, matches on the best term coverage, and returns nothing for nonsense", async () => {
    const u = await s.user();
    const cheap = await u.get("/api/dishes/search?sort=price");
    expect(cheap.body.results[0].dishes[0].name).toBe("Masala Chai");
    expect(dishesOf(await u.get("/api/dishes/search?query=chicken%20biryani")).every((d) => /Chicken.*Biryani/.test(d.name))).toBe(true);
    expect((await u.get("/api/dishes/search?query=zzzz")).body.results).toEqual([]);
  });
  it("filters menus and withholds hostile text", async () => {
    const u = await s.user({ diet: "veg", allergens: ["peanut"] });
    const m = (await u.get("/api/restaurants/dev-r-09/menu")).body;
    expect(m.dishes.map((d: any) => d.name)).toEqual(["Grilled Veg Sandwich"]);
    expect(m.excluded).toMatchObject({ allergen: 1, allergen_unknown: 1, diet: 1 });
    expect(m.restaurant).toMatchObject({ description: null, description_withheld: true });
    expect((await u.get("/api/restaurants/nope/menu")).status).toBe(404);
  });
  it("ETA is preparation plus travel", async () => {
    const m = (await (await s.user()).get("/api/restaurants/dev-r-03/menu")).body;
    for (const d of m.dishes) expect(d.eta_minutes).toBe(d.prep_minutes + m.restaurant.travel_minutes);
  });
});
