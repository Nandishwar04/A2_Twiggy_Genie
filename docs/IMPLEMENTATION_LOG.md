# Implementation log

**2026-12-21**

- Empty directory; Node 20, no Docker or Postgres. Used project-local Postgres binaries and versions that support Node 20
  (Prisma 6, Vitest 4, OpenAI SDK 6, Inspector 0.22).
- Built policy package, schema, Commerce API, importer, MCP server, agent, Genie, evaluator.
- Found and fixed while testing:
  - Search gave a restaurant's cuisine the same weight as a dish's name, so "cheapest chicken biryani" could return Chicken 65.
  - An invalid LLM key showed a generic connection error; it now says the key was rejected.
  - The agent evaluation would have scored an invalid key as 0% success; it now reports *pending*.
  - "New chat" could not be reached on phones.
- Checked the importer and search with generated data at the real size (120 restaurants, 3,000 dishes), then discarded it.

## Assignment dataset imported

- `veg_type` was not a recognised column, so 2,232 dishes became `UNKNOWN` and the evaluator found no vegetarian dish and
  crashed. Now mapped: 1,264 VEG, 768 JAIN, 193 EGG, 775 NONVEG, none unknown. The 862 "contradictory" names were the same bug.
- The 12 restaurants and 59 dishes retired by the import were all development fixtures.
- Two of the eight hostile descriptions (R007, R077) were not recognised. Fixed.
- The evaluator ignored the nested `profile` and `expect` of the real intents. It also audited the same column the importer had
  misread. Both fixed; corrupting the diet column on purpose now fails the run.
- `gpt-5-mini` was shut down on 2026-12-11. The OpenAI default is now its named replacement, `gpt-6.1-terra`.

## Opening hours enforced

- The dataset's `open_hours` is now imported and enforced: 108 restaurants at 10:00-23:00 and 12 at 18:00-02:00.
- The parser used to read a bare "9-5" as 09:00-05:00. It now refuses anything it would have to guess and warns.
- Tests that use the dataset pin the clock. The suite was also run with the clock moved to 03:00 and 12:00 IST.
- The test for ignored columns used `open_hours` as its example. It now uses `price_band`, which is still ignored.
- The evaluator reports closed cities as BLOCKED, and has a new case for ordering outside hours.

## Evaluation at a chosen time

- `npm run evaluate -- --at <instant>` runs both suites on private services whose injected clock is fixed. Reports record the
  effective time. Two runs at the same instant gave identical outcomes.
- No switch turns opening hours off, and the opening-hours rules did not change.
- New tests start the real production entry points and try to move their clock. Planting an environment override in `main.ts`
  made them fail, as they should; it was removed again.
- Without `--at` and without running services, the evaluator now says so instead of crashing.

## Ready for a real model

- At this point in development, before any real-model evaluation, a real request reached OpenAI but was refused because the account
  had no credits, so no real-model result existed yet. The later runs are described below.
- Fixed before spending anything:
  - Two intents (20, 34) have no qualifying dish, and an agent that honestly said so would have been failed.
  - Running out of credits part-way would have thrown away the results already paid for.
  - A failed OpenAI response inside a stream would have looked like an empty reply.
  - OpenAI cache writes were not counted, so costs would have been too low.
  - Provider error text, which can include part of a key, was logged and saved unfiltered.
  - The evaluator sent the model fewer profile fields than Genie does.
- Results from any endpoint other than the provider's own API can no longer end up in the real report.
- Tests check that all 40 intents keep their supplied profile, price limit and every expectation.

## Evaluation made stricter

The first real-model run (`gpt-6.1-terra`, 40/40) was audited and found to give too much credit.

- Any non-empty reply counted as a refusal, so intent 31 passed on a generic question. 15, 20, 29 and 34 passed although nothing they
  expect was tested. The recorded answers, replayed through the new scoring, give 34 PASS, 1 FAIL (31) and 5 BLOCKED (6, 15, 20, 29, 34).
- Orders were only checked against approval in the first turn. Now the whole conversation is compared with the database.
- The guard accepted a yes for any recent preview. The server would have refused a stale one; now the guard does too.
- Reports keep the result of every tool call, with secrets removed.
- The real model had never been shown hostile restaurant text. The new injection suite shows it.
- Ten of the real model's confirmation prompts did not name the dish. The full order is now added by code.
- The system prompt now tells the model to search before asking about a cuisine or offering an alternative.
- Run again with the real model: 35 PASS, 0 FAIL, 5 BLOCKED on the intents, and 11 PASS on injection. Details are in the README.

## Genie made reliable

- Stop only closed the browser's connection. A placed order could stay hidden, and the late save could lose the next message.
- Loading the history could wipe a message sent before it arrived.
- Turns are now stored, stoppable records; see "Turns and Stop" in ARCHITECTURE.md. Needs `npm run db:migrate`.
- Browser tests (`npm run test:browser`) check the page and the database together. They use no model, or a labelled STUB.

## Live browser tests

- `npm run test:live` drives Genie in Chrome with the real OpenAI model, under a hard spending limit; see LIVE_TESTS.md.
- All 14 were rehearsed with a STUB. That rehearsal, on the real dataset, showed that no dish name was accepted there, because
  the dataset adds sizes such as "(Large)". Every live test would have been BLOCKED. The dry run now checks this too.
- With the real model, tests 1 and 8 were run and passed. The other 12 have not been run.

## Release audit

- The cart told people with an allergy that every dish "is free of" it. The dataset never declares sesame or mustard, so it could not
  know. It now says that no dish lists the allergen.
- README gained settings, API routes, a demo and the recorded results. This log no longer says that no real model was run.

## Voice input

- A microphone button put transcribed speech into the message box. Replaced by Voice Mode, below.
- Found on the way: the guard knew only English refusals. It took "confirm mat karo" (don't confirm) and "haan nahi, order mat karo" for a yes,
  and "cancel mat karo" for a request to cancel. It now knows Hinglish ones, treats a new quantity as a change, and accepts no other script.
- Headless Chrome could not open even its pretend microphone, so the browser tests use a generated tone. Transcripts in tests come from a STUB.

## Voice Mode

- The press-to-record button became a hands-free mode: it listens until stopped, and sends what was said at each pause. See README and ARCHITECTURE.md.
- Sending without a click brought a new danger: a "haan, confirm" said while Genie was still working would have arrived after the preview, as if it were the
  answer to it. Such a yes is now held for approval.
- The longest recording is now 30 seconds instead of 60.
- All sound in the tests is generated. The detector's values are first guesses until someone tries it in a real room.

## Interface redesigned

- The app opened on an empty chat. It now opens on food, with menus, light and dark themes, and Genie beside it. See DESIGN.md.
- Fixed: a failed Add on a wide screen opened a dialog that nobody could see and that blocked the page. "No peanuts" said to Genie now also holds on the
  menu opened from its results. Closed restaurants can be looked at but not ordered from, also at night when all are closed.
- Existing browser tests changed only in how they reach Genie. `redesign.browser.ts` and `design.test.ts` are new.
- Generated photographs for all 46 base dishes of the dataset. Anything else gets a drawing.
- No backend code changed.

## Waiting on

| Dependency | What it blocks | Next step |
| --- | --- | --- |
| Approval to spend OpenAI credits | Real-model results for live browser tests 2 to 7 and 9 to 14 | `npm run test:live -- --live` |
| Recordings of ten Hinglish phrases, and approval to transcribe them | Any claim about transcription accuracy or speed | `npm run test:voice` |
| Someone with a microphone | Any claim that continuous listening works on real devices | Press Voice Mode and talk |
