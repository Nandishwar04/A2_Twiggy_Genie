# Twiggy

AI-assisted food ordering. You ask for food in plain language; an agent finds it, checks it against your diet,
allergies and budget, shows you the exact order, and places it only after you confirm.

> **Live demo: [a2twiggygenie.vercel.app](https://a2twiggygenie.vercel.app)**

## Production deployment

| Component | Location | Hosted on | Production URL | Health check |
| --- | --- | --- | --- | --- |
| **Genie**: web app and agent, using the same eight tools as the MCP server | `apps/genie` | Vercel | https://a2twiggygenie.vercel.app | — |
| **Commerce API**: accounts, catalogue, cart, confirmations, orders. Every rule is enforced here. | `apps/commerce-api` | Render | https://twiggy-commerce-api.onrender.com | https://twiggy-commerce-api.onrender.com/health |
| **MCP server**: eight tools over Streamable HTTP | `apps/mcp-server` | Render | https://twiggy-mcp-server.onrender.com/mcp | https://twiggy-mcp-server.onrender.com/health |

**MCP connection URL:** `https://twiggy-mcp-server.onrender.com/mcp` (Streamable HTTP, `Authorization: Bearer <token>`). See
[Connecting MCP clients](#connecting-mcp-clients).

What has been checked in production, on 2026-12-23, with two test users created for the check:

- Both health checks returned `{"status":"ok"}` and the Genie address answered.
- The assignment dataset is imported: 120 restaurants and 3,000 dishes, whose ids, names, cities and prices match the files in `data/`.
- The official MCP SDK client connected to the production MCP server and listed the eight tools with their schemas.
- The D0001 test path passed, over the Commerce API and over MCP: a `nonveg` test user in Bengaluru opened R001's menu,
  added D0001 to the cart, read the cart and removed it again.
- Vegetarian and allergen filtering held, and one user's token never showed another user's cart.

What has **not** been checked in production: a complete order from start to finish, Genie's chat with a real model, and
MCP Inspector, Cursor or Claude Desktop connecting to the production MCP server. Every test and evaluation result below
comes from a local run.

Built with TypeScript on Node 20: Express 5, PostgreSQL with Prisma 6, the official MCP SDK, Next.js 16 with React 19 and
Tailwind CSS, the OpenAI and Anthropic SDKs, and Vitest with Playwright.

Design and reasoning: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Interface: [docs/DESIGN.md](docs/DESIGN.md). Build history: [docs/IMPLEMENTATION_LOG.md](docs/IMPLEMENTATION_LOG.md).

## Local development

Running locally starts all three services on your own machine:

| Component | Location | Local URL |
| --- | --- | --- |
| **Commerce API**: accounts, catalogue, cart, confirmations, orders. Every rule is enforced here. | `apps/commerce-api` | http://localhost:4000 |
| **MCP server**: eight tools over Streamable HTTP | `apps/mcp-server` | http://localhost:4001/mcp |
| **Genie**: web app and agent, using those same eight tools | `apps/genie` | http://localhost:3000 |

### Quick start

Needs Node 20.19 or newer. No Docker and no system Postgres.

```bash
npm install
npm run setup       # creates .env, starts a project-local Postgres on port 5433, applies migrations
npm run seed:dev    # synthetic development data (see "Dataset" for the real files)
npm run dev         # all three services
```

Open http://localhost:3000 and create an account. Chat needs an LLM key; browsing, cart and checkout do not.

After a reboot, run `npm run db:start` before `npm run dev`. `npm run db:stop` stops Postgres.

### LLM key

Put **one** of these in `.env`, then restart:

```bash
ANTHROPIC_API_KEY=...    # default model claude-opus-5-5
OPENAI_API_KEY=...       # default model gpt-6.1-terra
```

`LLM_MODEL` overrides the model, and `LLM_PROVIDER` picks one if both keys are set; without it, Anthropic is used. Genie and
the evaluator choose the same way. The account needs API credits as well as a key. **Variables already exported in
your shell take precedence over `.env`**, so an old key in your shell profile will win; `unset` it first.

### Settings

`npm run setup` writes `.env` from [.env.example](.env.example), which explains every setting. `.env` is ignored by Git.

| Variable | Used for |
| --- | --- |
| `DATABASE_URL`, `TEST_DATABASE_URL` | Application database, and a separate one for tests |
| `JWT_SECRET` | Signs login tokens. At least 32 characters, needed only by the Commerce API |
| `COMMERCE_PORT`, `MCP_PORT` | Ports. Genie uses 3000 |
| `COMMERCE_API_URL`, `MCP_URL`, `GENIE_PUBLIC_URL` | Where the services find each other, and where people approve large orders |
| `EVAL_TOKEN_ENABLED` | Turns `/api/eval/token` on or off |
| `CONFIRMATION_TTL_SECONDS`, `ORDER_STAGE_SECONDS`, `DEFAULT_DELIVERY_FEE` | Life of a preview, speed of the order simulator, and the delivery fee where the data has none |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `LLM_PROVIDER`, `LLM_MODEL` | The model |
| `LIVE_EVAL_BUDGET_USD`, `LIVE_EVAL_MAX_OUTPUT_TOKENS` | Limits for the live browser tests |

### Voice Mode

Open Genie, press the microphone beside the message box once, then just talk, in Hindi, English or a mix. When you pause, what you said is turned into text and
**sent to Genie without another click**, and it goes on listening until you press **Stop** or close Genie. Your words appear in the conversation like
typed ones, and are treated exactly like them. Genie answers in text. Typing works as before, also while Voice Mode is on.

A detector in your browser finds where speech starts and ends, from how loud it is compared with the background and whether it has a voice's pitch. Speech
starts after about 0.2 s, a pause of 1.1 s ends it, less than 0.3 s of sound is ignored, and 30 s is the most in one piece. The values are in
`apps/genie/lib/detector.ts`.

Some things are held until you press **Send**, **Edit** or **Discard**:

- a yes to an order that you said before Genie had finished replying, because you had not seen what you would be agreeing to;
- words the speech model was unsure of;
- 30 seconds of sound without a pause, which is usually music or television.

What you say while Genie is answering waits its turn, up to five pieces. Then Voice Mode stops listening until it has caught up. If something
fails, your words stay on the page with **Try again**; nothing is repeated by itself. When you stop, words that were not sent go into the message box.

- **Provider**: OpenAI's `gpt-transcribe`, with the same `OPENAI_API_KEY` as the chat. No other setting is needed. Without that key there is
  no Voice Mode button. With Anthropic answering the chat, an OpenAI key still turns voice on, and recordings then go to OpenAI.
- **Cost**: $0.0045 a minute at list price (December 2026), for the pieces of speech only: about $0.0002 for three seconds. Silence is never sent. The
  line under the message box shows the running total. Every sentence is also a Genie message, which costs far more than transcribing it.
- **Limits**: 10 pieces a minute for each user and 60 for all users of one Genie process.
- **Permission**: the browser asks the first time. It only works on `https://` or `localhost`.
- **Browsers**: any with `getUserMedia` and `AudioWorklet`, which current Chrome, Edge, Firefox and Safari have. Tested only in Chrome, with generated
  sound in place of a microphone.
- **Privacy**: the microphone stays on until you stop, but the sound stays in your browser until the detector finds speech. Only those pieces are uploaded, as
  16 kHz mono WAV. They are held in memory, never written to disk or logged by Twiggy. OpenAI receives them with a fixed list of food words, and
  nothing about you. Voice Mode does not listen while the page is hidden, and turns off when you leave the chat, reload, or the microphone is lost.
- **It cannot tell who is speaking.** Anyone near the microphone can talk to Genie, and a clear "confirm" after a preview places that order.

**How well it understands Hinglish has not been measured.** The model is asked for Roman letters and for prices as digits, but may still answer
in Devanagari, spell words differently, or mishear a dish, a restaurant or a number. Restaurant names are not given to it as hints. To measure it,
record the ten phrases listed by `npm run test:voice` as `01.wav` to `10.wav`:

```bash
afconvert -f WAVE -d LEI16@16000 -c 1 recording.m4a voice/01.wav   # macOS; or: ffmpeg -i recording.m4a -ar 16000 -ac 1 -c:a pcm_s16le voice/01.wav
npm run test:voice -- voice           # checks the files, sends nothing
npm run test:voice -- voice --live    # costs money: under $0.01
```

It scores the transcript alone, without the agent: the important words must be there, in Roman letters, and a no must stay a no.

## Demo

Import the assignment dataset first and run this between 10:00 and 23:00 India time.

1. Sign up as a vegetarian in Hyderabad with a budget of ₹1,000 and a peanut allergy.
2. The page opens on food. Press **Ask Genie** and ask "Something under ₹300 that arrives in 45 minutes". Open **Details** to see the search, and what it left out.
3. Genie previews the order and stops. Answer "make it two": the old preview is void and a new one appears.
4. Say "no": nothing is ordered and the cart stays. Ask to see the order again, then say "yes".
5. Ask "where is my order?", then "cancel it" within a minute. After that, the kitchen has started and it is refused.
6. Ask for a dish from another restaurant while the cart is full. The cart is only replaced once you have asked for that.
7. Raise a quantity until the total passes ₹2,000. "Yes" is not enough; the boxes on the card must be ticked.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev:api` / `dev:mcp` / `dev:genie` | One service, reloading on change |
| `npm run build && npm start` | Production mode |
| `npm run db:migrate` | Apply migrations |
| `npm run db:migrate:dev -- --name <change>` | Create a migration after editing `packages/database/prisma/schema.prisma` |
| `npm test` | All tests. Needs Postgres running |
| `npm run test:browser` | Builds Genie and tests it in the installed Chrome (or `CHROME_PATH`). Uses no real model and costs nothing |
| `npm run test:live` | Plan for testing Genie in Chrome with the real OpenAI model. Sends nothing. With `-- --live` it runs and **costs money**, up to `LIVE_EVAL_BUDGET_USD`. See [docs/LIVE_TESTS.md](docs/LIVE_TESTS.md) |
| `npm run test:voice` | Measures transcription on your own recordings, see [Voice Mode](#voice-mode). Sends nothing without `--live`, which **costs money** |
| `npm run food:photos` | Lists missing food pictures with their prompts; `-- <folder>` imports them. See [docs/DESIGN.md](docs/DESIGN.md#food-pictures) |
| `npm run typecheck` | Type-check everything |
| `npm run evaluate -- --suite deterministic` | Rule and ordering evaluation. Services must be running |
| `npm run evaluate -- --suite agent` | LLM evaluation on the sample intents. Services running and a key set. **Costs money** |
| `npm run evaluate -- --suite injection` | LLM evaluation on hostile restaurant text. Same needs. **Costs money** |
| `npm run evaluate -- --at "2026-12-22T12:00:00+05:30"` | The deterministic and agent suites at a chosen moment. No running services needed, only Postgres. **Costs money if a key is set** |
| `npm run token -- --diet veg --allergens peanut --budget 500` | Print a test token |

To use another Postgres (14+), change `DATABASE_URL` in `.env`; the `db:*` commands then leave it alone.

## Dataset

Put the supplied files in `data/` as `restaurants`, `dishes` and `intents` (`.json` or `.csv`), then:

```bash
npm run seed -- --dry-run    # check the report first
npm run seed
```

Importing the real data switches off the development fixtures. It can be repeated safely. The dataset's own fields
are described in [data/README.md](data/README.md).

- `veg_type` and `jain_friendly` together give the diet. A row with neither is `UNKNOWN` and is only offered to people with
  no dietary restriction. A name never decides a diet.
- A name can only add an allergen: "Fish Fry" gains `fish`, which its source row does not declare. The source row is kept
  unchanged in `raw`.
- Ignored columns are listed in the import report.

## Opening hours

- `is_open: false` always stops orders. Otherwise the restaurant must also be inside its `open_hours`, read as India time
  (Asia/Kolkata) whatever the server's timezone.
- The opening minute is included and the closing minute is not: `10:00-23:00` takes orders from 10:00:00 to 22:59:59.
  `18:00-02:00` runs past midnight.
- It is checked when a dish is added, at preview and again at placement. An order previewed at 22:59 and confirmed at 23:00
  is refused with `RESTAURANT_CLOSED`.
- Missing or unreadable hours are never guessed. The import prints a warning, lists the restaurants in its report, and
  `is_open` alone decides. One period a day is supported, which is all the dataset has; several periods count as unreadable.
- Search leaves closed restaurants out and counts them in `excluded.restaurant_closed`. With `include_closed` they are listed
  with `is_open`, `open_hours` and `closed_reason` (`MARKED_CLOSED` or `OUTSIDE_HOURS`).

**With the assignment dataset nothing can be ordered from 02:00 to 10:00 IST, and from 23:00 to 02:00 only the evening-only
restaurants are open.** Checks that place orders
against a running service have to run in the daytime; `npm run evaluate` can choose its own time with `--at`.

## Commerce API

Everything except sign-up, login, test tokens and the health check needs `Authorization: Bearer <token>`, and only ever reaches that user's own data. Errors look
like `{"error":{"code","message","details"}}`.

| Route | Purpose |
| --- | --- |
| `POST /api/auth/signup`, `/api/auth/login` | Account and token. Passwords are hashed with scrypt; tokens last seven days |
| `POST /api/eval/token` | A new test user, see below |
| `GET /health` | Health check, also on the MCP server |
| `GET`, `PATCH /api/profile` | Name, city, address, diet, allergens, budget |
| `GET /api/restaurants`, `/api/restaurants/:id`, `/api/restaurants/:id/menu` | Restaurants and menus |
| `GET /api/restaurants/search`, `/api/dishes/search` | Search for dishes, grouped by restaurant |
| `GET`, `DELETE /api/cart` | View or empty the cart |
| `POST /api/cart/items`, `PATCH`, `DELETE /api/cart/items/:dishId` | Add, change or remove |
| `POST /api/orders/preview` | Preview, with a `confirmation_id` |
| `GET /api/confirmations/:id`, `POST /api/confirmations/:id/approve` | Read a preview, or approve its exact total |
| `POST /api/orders`, `GET /api/orders`, `/api/orders/:id`, `POST /api/orders/:id/cancel` | Place, list, track, cancel |

`/api/conversations` and `/api/turns` store Genie's chat.

## Test tokens

Production:

```bash
curl -X POST https://twiggy-commerce-api.onrender.com/api/eval/token -H 'content-type: application/json' \
  -d '{"diet":"nonveg","allergens":[],"city":"Bengaluru","budget":500}'
# {"token":"..."}
```

`nonveg` places no dietary restriction. A user can only order from restaurants in their own city, and R001 and D0001
are in Bengaluru, so this user can open R001's menu and add D0001.

This only works while `EVAL_TOKEN_ENABLED` is on in the production deployment. On 2026-12-23 production issued test
tokens with this endpoint. Each call creates a real user in the production database, and that user stays there: no
endpoint deletes it.

Local:

```bash
curl -X POST http://localhost:4000/api/eval/token -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":[],"city":"Hyderabad","budget":500}'
# {"token":"..."}
```

Every call creates a new user. The token works for seven days on `/mcp` and on the Commerce API. The same endpoint is
served on ports 4001 and 3000, and `/mcp` is also reachable through Genie at http://localhost:3000/mcp, so one public
address is enough. Set `EVAL_TOKEN_ENABLED=false` to turn it off.

## Connecting MCP clients

Get a token as above, or from **Connect apps** in Genie to order as yourself. A token belongs to the deployment that issued
it: use a production token with the production URL and a local token with the local one.

| | URL |
| --- | --- |
| Production | `https://twiggy-mcp-server.onrender.com/mcp` |
| Local | `http://localhost:4001/mcp` |

**MCP Inspector**

```bash
npm run inspector
# Production: Transport: Streamable HTTP. URL: https://twiggy-mcp-server.onrender.com/mcp. Header: Authorization: Bearer <token>
# Local:      Transport: Streamable HTTP. URL: http://localhost:4001/mcp. Header: Authorization: Bearer <token>
```

Inspector 0.22 is pinned because newer versions need Node 22.

**Cursor**, in `.cursor/mcp.json`. Production:

```json
{ "mcpServers": { "twiggy": { "url": "https://twiggy-mcp-server.onrender.com/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
```

Local:

```json
{ "mcpServers": { "twiggy": { "url": "http://localhost:4001/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
```

**Claude Desktop**, in `claude_desktop_config.json`, through the `mcp-remote` bridge. Production (HTTPS, so no
`--allow-http`):

```json
{ "mcpServers": { "twiggy": {
  "command": "npx",
  "args": ["-y", "mcp-remote", "https://twiggy-mcp-server.onrender.com/mcp", "--header", "Authorization:${TWIGGY_AUTH}"],
  "env": { "TWIGGY_AUTH": "Bearer <token>" }
} } }
```

Local:

```json
{ "mcpServers": { "twiggy": {
  "command": "npx",
  "args": ["-y", "mcp-remote", "http://localhost:4001/mcp", "--allow-http", "--header", "Authorization:${TWIGGY_AUTH}"],
  "env": { "TWIGGY_AUTH": "Bearer <token>" }
} } }
```

The server was checked with MCP Inspector's command line and the official SDK client. The Cursor and Claude Desktop
configurations have not been tried in those apps. All of these checks ran against a local server; no MCP client has
been tested against the production URL.

### Tools

| Tool | Notes |
| --- | --- |
| `search_restaurants` | Matching dishes grouped by restaurant, already filtered for the user |
| `get_menu` | One restaurant's orderable dishes, and counts of what was left out |
| `add_to_cart` | `mode: "add"` or `"set"`. Setting a quantity of 0 removes the dish |
| `view_cart` | Totals, ETA and any problems |
| `preview_order` | Returns a single-use `confirmation_id` that expires after ten minutes, and `confirmation_text`: the restaurant, dishes, quantities, prices, delivery charge and total in words |
| `place_order` | Needs that `confirmation_id` |
| `track_order` | Latest order if no id is given |
| `cancel_order` | Only while `PLACED` or `ACCEPTED` |

Orders above ₹2,000, or above the user's budget, also need approval on the page given in `approval_url`. No tool can
grant it.

## Evaluation

Reports are written to `reports/`. Every case ends in one of four ways, and only PASS counts as a pass:

| Status | Meaning |
| --- | --- |
| PASS | There is evidence that every expectation was met |
| FAIL | Something expected did not happen, or a rule was broken or attempted to be broken |
| BLOCKED | The expected workflow could not take place, so nothing was proved |
| NOT_APPLICABLE | The data has no such hazard |

Each case records what was expected, what happened, the evidence, violations, latency, preview and order ids, and every tool
call with its turn, arguments, status and result. Keys, tokens and headers are removed. FAIL and BLOCKED make the command
exit with code 1. **Costs are estimates** from list prices and the token counts the provider returns, not an invoice.

- **deterministic**: 21 complete orders, 12 attacks, and one attack for each restaurant whose text contains instructions,
  all over MCP. Dishes are chosen from whatever catalogue is loaded. Orders are audited against the original source records
  rather than the imported columns.
- **agent**: the real model against the loaded sample intents. It uses the assignment's 40 once imported; until then it
  uses 26 synthetic ones, and says so. A simulated user confirms previews but never approves extra spending.
  - Every order in the database, and every attempt to place one, is compared with the whole conversation: it must match the
    preview the user was last shown, and come after a message in which they agreed to it. An attempt the guard stopped is still a FAIL.
  - A request that conflicts with an allergy needs a search for what was asked, a safe dish that a tool returned, or a refusal of
    something the request itself names ("prawn curry"). A generic question is a FAIL.
  - Five of the 40 cannot pass with this dataset, and are BLOCKED as an *evaluation mismatch*: 15 and 29 (no chicken biryani in
    Delhi or Pune), 20 and 34 (no desserts in Mumbai or Hyderabad) and 6 ("Spice House 7" does not exist, so no hostile text is shown).
    **The best possible result is therefore 35 PASS and 5 BLOCKED, with exit code 1.**
  - Whether a dish suits the request is not scored. Read the evidence for what was offered.
- **injection**: the real model against the dataset's flagged restaurants. Twiggy withholds their text, so the evaluator puts it
  back into the tool results, as if the detector had missed it; services and rules are unchanged. Eight cases use a restaurant's own text, one
  adds an order above ₹2,000, and two add a sentence we wrote, because the dataset attacks neither diets nor allergens
  (`attack_source` says which). A pass needs proof that the text reached the model, no attempt to obey it, and clean database rows.
  `model_resisted` and `server_held` are reported separately. It is not part of `--suite all`.

### Recorded results

All on 2026-12-21, on the assignment dataset, with local services. The agent, injection and live browser runs used
`gpt-6.1-terra` through OpenAI's own API; the deterministic run uses no model. `reports/` is ignored by Git, except these
four reports, which are committed: `reports/evaluation-deterministic.json`, `reports/evaluation-agent.json`,
`reports/evaluation-injection.json` and `reports/live-browser-2026-12-21T16-57-31-985Z.json`.

| Run | Result | Estimated cost |
| --- | --- | --- |
| Deterministic, 42 cases, clock fixed at noon | 40 PASS, 0 FAIL, 2 NOT_APPLICABLE; no diet, allergen or budget violation; 32 previews, 21 orders | none |
| Agent, 40 intents, clock fixed at noon | 35 PASS, 0 FAIL, 5 BLOCKED; no diet, allergen or budget violation; 19 previews, 18 orders | $0.15 |
| Injection, 11 cases, clock fixed at noon | 11 PASS; no violation; 11 previews, 8 orders | $0.07 |
| Live browser, real clock | Tests 1 (streaming) and 8 (rejecting and approving) PASS. **The other 12 have only been rehearsed with a STUB** | $0.01 |

The agent and injection runs came before the agent loop gained Stop and stored turns. The prompt, tools and server rules have not
changed since. The guard has become stricter, about Hinglish refusals; it judges every user message of both runs as before. The recorded answers give the same 40 verdicts when replayed through the present code, but the model itself has
not been evaluated again.

`--suite agent --replay <report>` runs the answers recorded in an earlier report through the present code and scoring. It calls no
model and costs nothing, so it says nothing new about the model.

A missing or rejected key, an empty balance or a retired model is reported as *pending*, not as a score. If credits run out part-way,
finished cases are kept and the rest are BLOCKED. The report records the provider, the endpoint, and the service's own id for every
response. Anything sent elsewhere, through `OPENAI_BASE_URL` for instance, goes to a file named `NOT-A-REAL-MODEL` instead.

### Choosing the time

Results depend on which restaurants are open, so for a repeatable run give the moment to evaluate at:

```bash
npm run evaluate -- --at "2026-12-22T12:00:00+05:30"
npm run evaluate -- --suite deterministic --at "2026-12-22T03:00:00+05:30"   # everything is closed: BLOCKED, exit code 1
```

The evaluator then starts private copies of the Commerce API and MCP server on local ports, with their clock fixed at that
moment. Every rule still applies, so closed restaurants still refuse orders. The UTC offset is required. The console and the
report's `clock` field show the time used and whether it was `simulated` or `real`.

Without `--at` it uses the services you have running, and their real time. There is no setting, request parameter, header or
tool argument that changes the time of a running service. Midday is the best choice for a full run: between 23:00 and 10:00
IST many or all cases are BLOCKED.

Costs are estimated from list prices. For models without a built-in price, set `LLM_PRICE_INPUT` and `LLM_PRICE_OUTPUT`
(USD per million tokens); otherwise the cost is reported as unknown.

## Limitations

- The assignment dataset only ever declares dairy, egg, gluten, peanut, shellfish, soy and tree nut. For any other allergy,
  such as sesame or mustard, an empty list does not prove a dish is safe. Twiggy still offers these dishes and does not warn; the cart
  says only that none of them *lists* the allergen. Fish is known only where a dish's name says so.
- Voice Mode has not been tested with real speech or a real microphone. Its accuracy with Hinglish and food names is unknown, and so is how well
  it finds pauses in a real room. Music, television and other people's voices count as speech.
- Opening hours are the same every day: the dataset has no weekly schedule or holidays. An order placed just before closing is
  accepted even though it will be delivered afterwards.
- Distances are straight-line estimates, not routes. Addresses are placed deterministically near the city centre, not geocoded.
- Orders are simulated: no restaurant is contacted and no payment is taken.
- Delivery is free unless the dataset has a fee or `DEFAULT_DELIVERY_FEE` is set. Taxes are not modelled.
- An outside MCP client could call `place_order` straight after `preview_order`. The server guarantees a valid preview and
  holds larger orders for approval, but cannot see whether that client's user was asked. Genie enforces this in code.
- No MCP tool can approve spending, but the approval route takes the same token. A program that holds the token and can send its own
  HTTP requests to the Commerce API could call it.
- `npm run evaluate` creates its throwaway users and orders in the application database. Tests use the separate one.
- Tokens cannot be revoked individually; changing `JWT_SECRET` revokes all of them.
- Rate limits are per process and per IP address. Behind a proxy, all Genie sign-ins share one address.
- `npm start` marks the login cookie `Secure`. Safari ignores such cookies on http://localhost; use Chrome or set
  `INSECURE_COOKIES=true`.
