# Design system: Peacock & Papaya

Food first. The app opens on what can be ordered now; Genie is a helper beside it, never the page itself. Playful in shape, colour and
headlines; plain wherever money, allergens or errors are involved.

## Colour

Every colour is a token in [globals.css](../apps/genie/app/globals.css). Components name tokens, never colours, and `apps/genie/test/design.test.ts`
checks both that and the contrast of each pair that carries text (4.5:1, or 3:1 for borders and food marks).

| Role | Token | Light | Dark |
| --- | --- | --- | --- |
| Background | `canvas` | `#F4F8F7` | `#081A1D` |
| Surface, raised, sunken | `surface` `raised` `sunken` | `#FFFFFF` `#FFFFFF` `#E7F0EE` | `#10282C` `#19363B` `#0C2024` |
| Text, secondary text | `ink` `muted` | `#0C2A2E` `#48646A` | `#EEF8F7` `#A6C1C3` |
| Lines, control borders | `line` `control` | `#D5E3E1` `#6B878B` | `#28484D` `#76979B` |
| Primary, hover, text on it | `primary` `primary-hover` `on-primary` | `#006673` `#004E59` `#FFFFFF` | `#4FD3DB` `#83E4E9` `#03282D` |
| Primary tint, text on it | `tint` `on-tint` | `#D3EEF0` `#004E59` | `#0E444C` `#A9EFF3` |
| Hero band | `hero` | `#006673` | `#0B3F47` |
| Secondary: mango | `mango` | `#FFB23E` | `#FFBE57` |
| Accents: papaya, lime | `papaya` `lime` | `#FF7759` `#D9F26B` | `#FF9076` `#DDF576` |
| Success, wash | `success` `success-wash` | `#1B6E3C` `#DDF3E2` | `#74DB98` `#143D28` |
| Warning, wash | `warning` `warning-wash` | `#7E5200` `#FFF0CF` | `#FFCB66` `#41310D` |
| Error, wash | `error` `error-wash` | `#B4232F` `#FDE6E7` | `#FF9C9C` `#4E1D24` |

Text on mango, papaya and lime is always `#0C2A2E`. Peacock is for what can be pressed, papaya for the microphone and counts, lime for Genie and
ratings. Food marks keep their usual colours on a white plate and always come with a word.

Rejected: **Cobalt & Marigold** (`#2F45C5`, `#FFC53D`, `#FF7A59`; cold, and like office software) and **Kokum & Pistachio** (`#7A1F3D`, `#B9DB7C`,
`#FF8A5C`; its primary is too close to an error). Peacock is also far from the orange, red, purple and yellow of the well-known delivery apps.

## Type, shape and motion

- **Bricolage Grotesque** for headlines and names, **Figtree** for everything else. Both come from npm packages, not a font service. Hindi uses the system's Devanagari font.
- Sizes: display 36 px (56 on the wide hero), h1 28, h2 22, h3 18, card title and price 17, body 16, secondary 15, small 14, captions 13.
- The leaf, a card with one tight corner, is the signature shape. Things to press are at least 44 px.
- 120 ms for a press, 200 ms for a card, 280 ms for a sheet. With reduced motion, nothing moves.

## Theme

Follows the device until someone chooses. The choice is the cookie `twiggy_theme`, so the server sends the right theme with the first byte and nothing flashes.

## Screens

| Screen | Address |
| --- | --- |
| Discovery | `/` |
| Menu | `/?restaurant=<id>`, with `&avoid=` and `&diet=` for restrictions on top of the profile |
| Order | `/?view=order` |
| Sign in, approve | `/login`, `/approve/<id>` |

The first three are one page on purpose: leaving it would end the conversation and Voice Mode. Below 768 px there is one column, a bottom bar and Genie as a
full-height sheet. From 768 px Genie docks at 400 px beside the food. From 1200 px the cart is always in view; below that it is a sheet.

| Component | Holds |
| --- | --- |
| `Genie` | The shell: panels, focus and what covers what |
| `useOrdering`, `useConversation`, `useDiscovery`, `usePlace` | Cart and order, chat, search, address |
| `Discover`, `Restaurant`, `FoodCard`, `RestaurantCard`, `FoodImage` | Finding food |
| `Cart`, `Preview`, `Tracking` | Paying and following |
| `Chat`, `Voice` | The conversation |
| `ui`, `icons`, `ThemePicker`, `Nav`, `Profile` | Shared parts |

Rules worth keeping:
- An unknown allergen is written as "Allergens not confirmed", never left out, and no dish is called free of anything.
- A closed restaurant shows no delivery time and has no Add button. The server refuses as well.
- Restrictions travel from a search to the menu and into the cart. An address can only make them stricter.
- Nothing playful near a price confirmation. Every total is the server's.
- Closing Genie turns the microphone off.

## Food pictures

Pictures decorate. They are chosen by a dish's name and never decide or suggest its diet, allergens or ingredients. The dataset's 3,000 dishes are variants of 46,
which share one picture each. A dish without one gets a drawing of its kind of food.

To add or replace one:

1. `npm run food:photos` lists what is missing, with a prompt for each.
2. Generate them square, at least 900 px, with a service whose terms allow it, and name them `<slug>.png`.
3. `npm run food:photos -- <folder>` crops them to 900 px WebP in `apps/genie/public/food` and updates the list in `apps/genie/lib/food-photos.json`.

All 46 exist. They were made with Recraft V4.1 Flash through ElevenLabs, about 48 credits each. Look at every new one before importing it: a prompt that
described a masala dosa without naming it gave a potato wrap.
