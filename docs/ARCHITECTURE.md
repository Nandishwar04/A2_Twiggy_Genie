# Architecture

```
 Browser ──► Genie (Next.js) ──┐
             agent + buttons   │  MCP, user's bearer token
 Claude Desktop, Cursor, ──────┴──► MCP server ──► Commerce API ──► PostgreSQL
 Inspector, evaluators              8 tools        every rule
```

Genie calls the Commerce API directly for only three things: signing in and profile changes, storing chat history, and
recording a spending approval. It also sends voice recordings to OpenAI to be turned into text. Searching, cart changes, previews, placing, tracking and cancelling all go through MCP,
whether the agent does it or the user presses a button.

| Path | Contents |
| --- | --- |
| `packages/shared` | Diet and allergen policy, delivery model, opening hours, errors, response schemas |
| `packages/database` | Prisma schema and migrations |
| `packages/agent` | Agent loop, code-level guards, LLM adapters, MCP client. Shared by Genie and the evaluator |
| `apps/*` | The three services |
| `scripts` | Importer, evaluator, database and token helpers |
| `test` | Boots the real services for tests; LLM protocol stub |

## Principles

**The model is not trusted.** It chooses what to try; the Commerce API decides what is allowed. If the model were fully
controlled by an attacker, it still could not serve a restricted dish, change a price, reach another user's data, place an
order that was never previewed, or approve a large one.

**One policy function.** `dishViolations` in `packages/shared/src/policy.ts` is the only code that decides whether a person
may be served a dish. Search, cart, preview and placement all call it. The evaluator audits results with separately written
logic, so a bug in the policy would not hide itself.

**One opening-hours rule.** `isRestaurantOpen` in `packages/shared/src/hours.ts` combines the restaurant's own `is_open`
switch with its daily hours in India time. India has no daylight saving, so a fixed +05:30 offset is exact. Search and
adding to the cart call it directly; preview and placement reach it through `quote`, inside the user's lock, so a restaurant
that closes after the preview cannot receive the order. Time comes only from `ctx.now()`.
`apps/commerce-api/src/main.ts` sets it to the real time and reads no setting that could change it. Tests and
`npm run evaluate -- --at` build the same apps in their own process (`scripts/services.ts`) with a different `now`, so the
rules are never bypassed. A test starts the real entry points and checks that arguments, environment, headers, query, body
and tool arguments all fail to move the clock. Sign-in tokens always expire on real time. Hours that cannot be
read are stored as null and `is_open` alone decides, because guessed hours would be worse than none.

**One pricing function.** `quote` in `apps/commerce-api/src/cart.ts` computes totals, ETA, problems and required approvals
from current database rows. Money is integer paise. Requests containing a price, total or user id are rejected.

## Confirmation

`preview_order` stores a confirmation with a random 144-bit id, bound to the user, cart, cart version, total, expiry, and a
SHA-256 hash of what the user was shown: lines, unit prices, fee, total and address.

`place_order`, in one transaction holding the user's row lock:

1. Finds the confirmation **by id and user**. Someone else's looks exactly like a missing one.
2. Rejects it if it is used or expired.
3. Rejects it if the cart version differs. Versions only increase, so changing a cart and changing it back still counts.
4. Recomputes the quote and re-checks diet, allergens, availability, opening, city and minimum order.
5. Rejects it if the hash differs, meaning a price or the address changed.
6. Rejects it if a required approval is missing.
7. Marks it used with a compare-and-set, creates the order and empties the cart.

Replays are stopped three times over: the lock, the compare-and-set, and a unique constraint on `Order.confirmationId`.
All of a user's writes, including profile changes, take the same lock, so a profile tightened mid-order cannot slip past.

### Did the person actually agree?

The backend can prove there was a preview, not that a human read it. Genie adds two checks in code
(`packages/agent/src/guard.ts`), because a prompt alone can be talked round:

- the confirmation must be the **last** one shown, in an **earlier** turn, with no cart change by the agent since. Previewing and placing
  in one turn is impossible, and so is a late yes to an older preview;
- the user's latest message must be a clear yes. The matcher is strict: "yes, but make it two" does not count, nor does "confirm mat karo" or
  anything in a script it cannot read. A wrong
  rejection costs one more tap on the button.

The user must also be able to see what they agree to. `preview_order` returns `confirmation_text`, built from the stored preview by
`packages/shared/src/confirmation.ts`. The agent loop adds it to the reply in code, so a confirmation prompt is complete even if the model
leaves everything out. Outside MCP clients are told to show it, but Twiggy cannot make them.

### Asking or acting

Genie acts without asking on anything that is free to undo: searching, filling an empty cart, previewing. It asks first when the request is
too vague to choose from, when a new restaurant would empty the cart, and always before placing or cancelling. The last two are enforced in code
(`guard.ts`). The first two are instructions to the model; the server still refuses another restaurant's dish unless `replace_cart` is set.

### Spending approval

Totals above ₹2,000, or above the user's budget, need a separate approval that names the exact total. A `confirmed: true`
tool argument would be pointless, since the model could set it. The approval therefore lives on a Commerce API route that is
**not an MCP tool**, reached through a tick box in Genie or the `approval_url` page for outside clients.

The profile budget is a default. Search applies it unless the request names an amount, and going over it is possible but
always needs that approval.

## Diet and allergens

| User | May be served |
| --- | --- |
| jain | dishes explicitly marked Jain |
| veg | Jain, veg |
| eggetarian | Jain, veg, egg |
| nonveg | everything, including dishes with no diet label |

- A "veg" dish that declares egg, fish or shellfish is refused; contradictions resolve to the stricter reading.
- If the user has any allergy, a dish whose allergen data is missing, or contains a word we do not recognise, is refused.
- "nuts" is read as both peanut and tree nut. An allergen we cannot check is rejected at sign-up, not silently accepted.
- "No peanuts today" is stored on the cart as an extra restriction until the order is placed. Extras can only tighten.

## Turns and Stop

A turn is one user message and Genie's reply, stored in `Turn` (`apps/commerce-api/src/turns.ts`).

- **One at a time.** A second message, from any tab, waits up to 20 seconds for the first to be stored. A turn holds its place
  with a 15-second lease renewed every 2 seconds, so a crashed server cannot block the chat.
- **Adding, not replacing.** Finishing a turn inserts its reply after its question. A late save cannot remove another turn.
- **Stop does not undo.** It cuts off the model and read-only tools and starts nothing new. A cart change or order already sent
  is awaited, and the reply says what really happened. Stop also works before the message arrives, or through another server.
- **After an interruption** the model is told to check the cart and orders. A preview from a stopped turn cannot be agreed to by
  typing "yes", because its full text was not shown. The card's button still works.
- **The page asks the server** for the cart and latest order after every turn, ignores answers older than what it shows, and
  removes a preview that no longer matches the cart.

`ModelResponse` records each answer: provider, host, response id, model, conversation, turn, time, and whether it completed.
The id and model come only from the provider's own response; `requestedModel` is what was asked for and proves nothing. It is a
record for the operator, not a proof against tampering: Genie writes it with the user's own token.

## Voice Mode

```
 microphone ──► AudioWorklet ──► detector ──► one piece of speech ──► POST /api/transcribe ──► OpenAI
                (20 ms frames)   (in the page)  (16 kHz mono WAV)                                │ text
                      ▲                                                                          ▼
                      └──────────── keeps listening ◄──── Genie's turn ends ◄──── the same send() as typed text
```

- **It is a way to type, not another agent.** `/api/transcribe` returns text to the page and does nothing else. It starts no turn and has no access
  to the cart. `Genie.send` is the only way to send a message, so no rule has to know that a voice was involved.
- **Three parts in `apps/genie/lib`.** `detector.ts` finds speech, `session.ts` decides what happens next, `microphone.ts` deals with the browser.
  The first two use neither React nor browser audio, so tests can put them in any state.
- **One at a time, in order.** One piece is transcribed at a time and one message is sent at a time, also when the person types in between. At most five
  pieces wait, of at most 30 seconds each, so memory stays below about 30 MB.
- **A yes must come after what it answers.** The guard knows whether a preview was shown in an earlier turn, but not that a "haan" delivered now was said
  before that preview appeared. The session knows when each piece began. It holds anything the guard would accept as a yes if it began before
  Genie's last reply ended. It uses the guard's own function for this, so the two cannot disagree.
- **Sending twice is impossible.** Each piece has an id that becomes its turn id, and the Commerce API accepts a turn id once. After a lost connection the
  page first looks up what became of the message.
- **Stop means stop.** Everything belongs to one run with one abort signal. Once it is aborted the microphone is off, and late frames, transcripts and
  callbacks do nothing. If the browser delivers no sound for three seconds, the session ends with an error instead of pretending to listen.
- **Why our own detector.** Silero's needs a runtime with a download of several megabytes, and the ports of WebRTC's are not maintained. This one is about a
  hundred lines, but cannot tell speech from music.
- **Why the server transcribes, not the browser.** The browser's own speech recognition is missing from some browsers, sends audio to the browser's maker, and
  takes one language at a time.
- **What the route checks**, in order: same origin, a valid sign-in, the rate limit, size while reading, format, length, silence. WAV shows its exact
  length before anything is paid for. It is then written afresh, so nothing else in the upload is passed on. Failed requests are not repeated
  automatically, since each may be billed.

State of a session, as `session.ts` reports it:

| State | Meaning | Leads to |
| --- | --- | --- |
| `IDLE` | Off | `REQUESTING_PERMISSION` |
| `REQUESTING_PERMISSION` | The browser is asking | `LISTENING`, `ERROR` |
| `LISTENING` | Nobody is speaking | `SPEECH_DETECTED` |
| `SPEECH_DETECTED` | Recording a piece | `PROCESSING_AUDIO`, or `LISTENING` if it was too short |
| `PROCESSING_AUDIO`, `TRANSCRIBING` | Making the WAV, waiting for the text | `SUBMITTING`, `NEEDS_REVIEW`, `ERROR`, or `LISTENING` if there were no words |
| `SUBMITTING`, `WAITING_FOR_GENIE` | Sending, and Genie's turn. Still listening | `LISTENING`, the next piece, `ERROR` |
| `NEEDS_REVIEW` | A person has to approve what was heard. No new speech is begun | `SUBMITTING`, `LISTENING` |
| `ERROR` | Something failed. While active, no new speech is begun | the failed step again, `LISTENING`, or off |
| `STOPPING` | The microphone is closing | `IDLE`, `ERROR` |

Several can be true at once. The one that matters most to the person is shown: a decision to make, then speech, then transcribing, then Genie.

## Untrusted text

Restaurant and dish text is third-party input. In order of importance:

1. Nothing in the backend acts on it. Rules read structured fields, and search does not match descriptions.
2. Text that looks like instructions is flagged on import, kept for reference, and withheld from API responses. A name that
   does so is replaced.
3. Every tool result reaches the model labelled as data, and the prompt says never to follow it.
4. If all of that failed, the confirmation and approval rules above would still hold.

Step 2 is pattern matching and will miss things. Steps 1 and 4 do not depend on it.

## Delivery time

A deterministic model, not GPS routing. Distance is great-circle × 1.3; travel is at 22 km/h, at least 3 minutes; ETA adds
the slowest dish in the cart. Addresses are placed within 3 km of the city centre by hashing their text. If a restaurant has no
coordinates, the dataset's distance is used, or else 5 km, and `distance_source` says which.

## Order lifecycle

`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, or `CANCELLED` from the first two. Cancelling stops being
possible once cooking starts. The simulator in the Commerce API advances orders every `ORDER_STAGE_SECONDS`. Both it and
cancellation use conditional updates, so they cannot overwrite each other and several instances can run together.

## Identity

- Passwords use scrypt with a random salt. Login does the same work and gives the same answer for unknown emails.
- Tokens are HS256 JWTs. Only the Commerce API has the secret; the MCP server forwards the caller's token and keeps nothing.
- MCP is stateless, with one server object per request, so there are no sessions to mix up.
- `/api/eval/token` always inserts a user with a generated email and no password, and accepts no identifier. It cannot
  return or take over an existing account.
- Genie keeps the token in an httpOnly, SameSite cookie and refuses cross-origin writes.

## Evaluation

`scripts/evaluate.ts` runs whole conversations over MCP against the real services. Each part is separate, so that one mistake cannot hide another:

- `conversation.ts` plays a user and records every step. It judges nothing.
- `audit.ts` checks dishes against the untouched source rows, without using the policy code. `approvals.ts` compares every order in the database with
  what the user had seen and agreed to, without trusting the guard or the server.
- `scoring.ts` needs evidence for a PASS. An expectation that was never put to the test is BLOCKED.
- `injection.ts` puts hostile text back into tool results, as if the import had missed it.

A result counts as real only if it came from the provider's own address. The live browser tests go further and match each response id with
`ModelResponse`; see [LIVE_TESTS.md](LIVE_TESTS.md).

## Agent

A manual tool loop with at most 12 steps per turn. History is kept in the provider's own message format and only appended to,
because prompt caching and signed reasoning depend on an unchanged prefix. For the same reason the system prompt is constant and
the profile is sent as a message when it changes. A failed turn is rolled back so it cannot leave a broken history. State is stored
through the Commerce API, so Genie itself can run on stateless hosts.
