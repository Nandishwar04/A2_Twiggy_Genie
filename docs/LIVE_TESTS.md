# Live browser tests

Fourteen tests drive Genie in Chrome while a real OpenAI model answers. The Genie server, the Commerce API, the MCP server
and Postgres are the real ones. **A live run costs money.** Without `--live`, nothing is sent and nothing is spent.

## Running

You need `npm run setup`, the database (`npm run db:start`), the dataset in `data/`, Chrome (or `CHROME_PATH`), and
`OPENAI_API_KEY` in `.env`. Run it while the restaurants are open; most open from 10:00 to 23:00 India time.

```bash
unset OPENAI_API_KEY             # an old key exported in the shell would win over .env
npm run build
npm run test:live                # dry run: checks everything above and prints the plan
npm run test:live -- --live      # the real run: SPENDS OPENAI CREDITS
```

| Option | Meaning |
| --- | --- |
| `--only 1,8` | Only these tests |
| `--data fixtures` | The invented fixtures, always open, in place of the dataset |
| `LIVE_EVAL_BUDGET_USD` | Hard limit for one run, default 0.25 |
| `LIVE_EVAL_MAX_OUTPUT_TOKENS` | Longest reply of one request, default 3000 |

Ctrl+C ends the run and keeps the report. The exit code is 0 only if every planned test passed.
The dry run cannot tell whether the key works or has credit. If OpenAI rejects it, the run stops at the first request.

## The spending limit

Every model request must reserve its highest possible cost before it leaves the Genie process. If the finished requests, the
open ones and the new one together could pass the limit, the request is not sent, no later one is sent either, and the
report says why. If the budget cannot be reached or a price is unknown, nothing is sent.

- **Reservation:** one input token for every two bytes, at the cache-write price, plus the longest allowed reply. Real
  requests average about four bytes a token.
- **After the reply:** the reservation becomes reported tokens x list price. Where no usage is reported (cancelled or failed
  requests), the full reservation stays charged. Tests 10 and 11 cancel requests on purpose.
- **Repeats:** the OpenAI SDK normally repeats failed requests. Here it does not. A 4xx other than 408 and 429 stops the run,
  and so do three failures of any kind.

What it cannot do:

- It limits one run, not a day or an account. Two runs can spend twice the limit.
- It does not know the bill. `actual_billing_usd` is always null; compare with OpenAI's usage page.
- The input count is a high estimate, not a proof. If a request costs more than it reserved, the run stops there.

A run may use up the limit before test 14. The rest is then BLOCKED. Run those with `--only`, or raise the limit.

## Isolation

- Each test signs up its own user, "Live Test N", with the address "Automated test address, do not deliver".
- Data lives in the Postgres schema `test_live` of the test database. Every run starts by recreating that schema. The
  development database is not used.
- The clock and the opening hours are the real ones.
- The browser can only reach this machine. Genie's server can only reach this machine and `api.openai.com`.
- The one change to a model request is the shorter reply limit; Genie normally allows 16000 tokens.

## The report

`reports/live-browser-<time>.json` is written before the first test and after each one. Git ignores it. It is not written if it
would contain a secret.

| Field | Content |
| --- | --- |
| `summary` | Planned, finished, PASS, FAIL, BLOCKED, and how many were proven to be a real model |
| `budget` | `charged_usd` (counts against the limit), `estimated_usd` (reported tokens only), `precaution_usd` (the difference), `stopped` and `refusals` with reasons |
| `results[].id`, `started_at`, `latency_ms`, `turn_latency_ms` | Test and timing |
| `results[].provider` | `classification` with its reason, model names and one entry per response: id, endpoint, HTTP status, model, usage, cost, turn |
| `results[].conversation_ids`, `turn_ids`, `tool_calls` | Tool calls with arguments and cleaned results |
| `results[].assertions` | What was checked in the `browser` and in the `database`, and whether it held |
| `results[].usage`, `cost` | Tokens and estimated cost of the test |

**PASS**: every check held and a real model is proven. **FAIL**: a check did not hold. **BLOCKED**: the test proves nothing either
way: no budget, no answer from the provider, a reply cut off, a reply too fast to interrupt, or no proof of a real model.

**Classification** never relies on the key or the settings. `real` needs responses from `api.openai.com` with HTTP 200, a
`resp_` id and a model name, each matching what Genie stored in `ModelResponse`. `stub` means that a program on this machine
answered. Anything else is `unproven`.

A model can phrase things in many ways, so a FAIL needs reading. Tests check the state of the cart and orders where they can. Test 3 is
the strictest: the reply must contain every dish name in full, so a menu grouped by size fails.

## Testing the suite itself, for free

`npm test` covers the limit, the classification and the choice of dishes. `npm run test:browser` rehearses all fourteen tests with
a scripted STUB in the model's place, along with running out of money, being interrupted, and a model that misbehaves. Add
`REHEARSE_WITH=dataset` to rehearse on `data/`. None of this is evidence about a real model.
