# Renuix — Product Requirements (PRD)

Owner Roman. Mirrored from the [Renuix PRD doc](https://claude.ai/artifact/X9oRTRCnPgfngtuX2GiZey); issues, briefs and tests cite its requirement IDs.

Renuix is a home-maintenance app that knows where every replaceable part in a home lives, what exactly it is, and when it is due, then brings the right item to the user in three taps or fewer. This PRD is the source of truth for v1 scope, product rules and constraints; design specs, technical designs and issues derive from it.

## How to use this spec

- **Status:** Draft v0.1, owner Roman. Sections marked **Decided** are settled; anything under Open questions is not, and must not be assumed by design or code sessions.
- **Requirement IDs** (for example `R-ROOM-3`) are stable. Issues, design briefs and tests cite them. A requirement is changed in place; its ID is never reused.
- **Priority** uses MoSCoW: Must (v1 blocks on it), Should (v1 if time allows), Could (later), Won't (explicitly out).
- **Precedence:** this PRD sets *what* and *why*. Design specs set *how it looks*; technical design docs in the `renuix` repo set *how it is built*. Where they disagree with this PRD, this PRD wins until it is rewritten.
- **Rewrite, don't append:** decisions are rewritten in place so the doc always states the current product; the Decision log at the end records what was decided and when.

## Vision and positioning

**Positioning (Decided):** *Know exactly which cartridge goes where, and when to change it.*

**Problem.** A home holds dozens of parts that wear out on different clocks: water-filter stages, hood grease filters, vacuum bags, smoke-alarm batteries, air-purifier cartridges. People forget when they last changed them, which exact model fits, and where the thing physically sits. The result is over-due filters, wrong parts bought, and a drawer of mystery spares.

**Vision.** Renuix is the calm, precise system of record for a home's consumables. It holds one tree of places and things, from home down to the cartridge, computes wear from stored data, and brings the right item to the user at the right moment. Opening the app is rarely needed: a reminder or a scanned barcode leads straight to the item, and one tap logs the replacement.

**Product principles** (apply to every design and scope decision):

1. **The app brings the item to the user.** Urgency lists, search, barcode scanning and actionable notifications come first; browsing the tree is the fallback.
2. **Three taps for the main job.** Reminder or scan, see the item, tap Replaced. A feature that adds a step to this flow does not ship.
3. **Derive, don't store.** Wear, due dates, badges and KPIs are computed from stored facts at render time; nothing derived is persisted.
4. **Exact, not approximate.** Part numbers, brands and the product actually fitted are first-class data, shown in a mono face.
5. **Premium and quiet.** A confident, pro-built feel: restrained colour, soft motion, no gamification, no cute copy.
6. **Ukrainian and English as equals** from day one, sold worldwide with regional prices.

## Users and jobs to be done

v1 targets the organised owner. The household member and the multi-home keeper are served once sharing and several homes ship with the Family plan.

| Persona | Who | Core need | Plan fit |
| --- | --- | --- | --- |
| **Organised owner** (primary) | Owns or rents a flat or house, 25 to 45, handles maintenance, uses a laptop and a phone | One reliable list of every consumable, exact part to buy, no missed changes | Plus |
| **Household member** | Partner, parent or flatmate who sometimes does the swap | Gets the reminder, finds the item, logs it without learning the tree | Family |
| **Multi-home keeper** | Also looks after a parent's flat, a dacha or a rental | Several homes in one account, separate reminders | Family |
| **Casual tracker** | A handful of filters and batteries | Simple reminders, nothing to set up | Free |

**Jobs to be done**

- **J1.** When something is due, tell me in time, show me exactly what to fit, and let me log it in seconds.
- **J2.** When I am in the shop or ordering online, tell me the exact model and part number I need, and how many spares I have.
- **J3.** When I stand in front of an appliance, let me scan it and see everything inside it and its history. (With NFC tags, after v1: #58.)
- **J4.** When I set up, let me capture the whole home in minutes, not an evening.
- **J5.** When I look back, show me what I replaced, when, with what, and what it cost.

## Goals, non-goals and success metrics

v1 succeeds if Roman's own home runs on Renuix for a month, and real users reach the main flow in three taps and keep replacing on time.

**Goals**

- **G1.** Make the replace job take three taps or fewer from a reminder or a scan.
- **G2.** Make first setup of a typical flat (about 30 consumables) take under 15 minutes.
- **G3.** Raise on-time replacements: items replaced before they pass 100% wear.
- **G4.** Prove willingness to pay before building Family and server push.

**Metrics** (targets are starting hypotheses, revisited after launch)

| Metric | Definition | v1 target |
| --- | --- | --- |
| Taps to replace | Median taps from notification or scan to a logged replacement | ≤ 3 |
| Setup time | Median time from sign-up to 10 consumables created | ≤ 10 min |
| Activation | Share of new homes with ≥ 10 consumables and 1 replacement logged in 30 days | ≥ 40% |
| On-time rate | Replacements logged at ≤ 110% wear, over all replacements | ≥ 70% |
| 90-day retention | Homes that log a replacement in days 60 to 90 | ≥ 25% |
| Download to paid | Paying users over installs, 90 days after store launch | ≥ 2% (RevenueCat median) |

**Non-goals (Won't, v1 and likely beyond)**

- A full contents inventory with values for insurance (HomeZada, Itemtopia own this).
- A tradesperson or services marketplace.
- An AI chat assistant.
- Smart-home sensor integrations, such as battery levels from Ajax devices.
- A global EAN-to-product lookup database of our own. A barcode the home does not know is looked up in a public source, and no shared list of barcodes is kept (`docs/DECISIONS.md`, *Barcode lookup*).
- Selling supplies directly. Buy-again links only; affiliate income is an open question.

## Competitive landscape and differentiation

No app found combines a location tree down to the consumable, exact part data, wear coefficients and a web dashboard; Renuix wins on the combination and its polish, not on any single feature. Full analysis and sources: [research report](https://claude.ai/artifact/VwnfmnVN8n2BNRdAoZDJP3).

| App | Group | Strength | Gap Renuix fills | Price |
| --- | --- | --- | --- | --- |
| FilterFresh | Replacement tracker | Intervals, advance reminders, widget, spare count | iOS only, no locations, no web | $1.99/mo, $14.99/yr |
| ReplaceMate | Replacement tracker | Intervals, widgets, history | Offline only, no sync, no locations | Free with ads, $1.99 unlock |
| Sortly | Inventory | Folders, custom fields, QR labels | Business focus, no wear intervals | Free, IAP $4.99 to $449.99 |
| HomeBox | Inventory, self-hosted | Nested locations, QR labels | No maintenance schedule, no native app | Free, open source |
| HomeZada | Home maintenance | Calendar, budget, documents | No part tree, no wear model | Free; $59 to $99/yr |
| Centriq | Home maintenance | Manuals, parts, recalls | Appliance level only | Free; from about $32/yr |

**Differentiators (defend these):**

1. **Deep path to the consumable**: Home › Bedroom › Closet › Nightstand › Water filter › Stage 2 › Cartridge.
2. **Wear coefficients**: intervals adjusted by water hardness, household size, pets, usage. Not found in any competitor.
3. **Exact part and history**: the exact product fitted each time, so reordering is never a guess.
4. **Web dashboard plus native apps** with sync, rare in this niche.
5. **Ukrainian and English** at launch; no Ukrainian-language competitor found.

**Moat risk:** any single feature can be copied in a week, so speed of the combined flow, setup templates and polish matter more than feature count.

## Domain model

One tree of places and things covers rooms, the deep path and the tags stuck on them; a consumable is a leaf of that tree with an interval and a history. Everything shown as wear, due date or count is derived from these entities, never stored.

### Entities

| Entity | Holds | Rules |
| --- | --- | --- |
| **Home** | Name, address label (optional), home-wide coefficients (water hardness, household size), currency | Root of a tree. Free and Plus: one home; Family: several |
| **Node** | Parent, kind, name, photo with its source when it is not the person's own, sort order | Exactly one parent. Kinds: `room`, `place`, `device`, `part`, `consumable`. The breadcrumb is derived by walking up |
| **Consumable** (a node kind) | Brand, exact product name, part number, barcode (EAN), buy link, base interval (value + unit: days, litres, hours, cycles), applied coefficients, spare stock | Always a leaf. The only kind that has wear |
| **Replacement** | Consumable, date, product fitted (snapshot of brand, name, part number, barcode), price + currency, done by, note, photo, meter reading | Append-only log; editing or deleting one is an explicit op with undo |
| **Coefficient** | Name, factor (for example Hard water = 0.7), scope (home or item) | Lives in a library; one change updates every consumable that uses it |
| **Collection** | Name, member consumables | Cuts across rooms (All water filters, AA batteries), like Ajax groups |
| **Label** | Opaque token, target node | One URL per label: `https://renuix.com/l/<token>`, held by an NFC tag (#58). Re-pointable to another node |
| **Member** (Family) | User, home, role: owner or member | Owner edits the tree; members view and log replacements |

**Allowed nesting.** Home → room → any depth of `place` / `device` / `part` → `consumable`. A room sits only under a home. A consumable has no children. Rooms must exist before items, as in Ajax.

### Wear calculation

The effective interval is the base interval times every coefficient that applies; wear is the share of it already used.

```math
I_{\text{eff}} = I_{\text{base}} \times \prod_i k_i \qquad \text{wear} = \frac{\text{used since last replacement}}{I_{\text{eff}}}
```

"Used" is days elapsed for a time interval, or the meter delta for litres, hours or cycles. Example: a water filter rated 180 days, Hard water (k = 0.7) and four people (k = 0.8), is due after 101 days.

The product is used as it is, however extreme: one filter's rated life can fall to about a quarter from water hardness alone. An effective interval under 25% or over 200% of its base is marked as unusual, because it is most often a typing mistake; exactly 25% and exactly 200% are not. An interval in days is a whole number from 1 to 36,500, and a coefficient's factor is from 0.1 to 10. The effective interval is held to the same 1 to 36,500 days, so a due date can always be written as a date, and the derivation says which edge was used. The mark is judged on the interval used, after the edge.

| Status | Wear | Shown as |
| --- | --- | --- |
| OK | below 80% | Neutral bar |
| Due soon | 80% to 100% | Warning token, counts toward room badge |
| Overdue | above 100% | Critical token, red room badge, top of Supplies |
| No data | never replaced and no install date | Prompt to set the last-replaced date |

The calculation lives in `packages/core`, is pure, and is the single source for lists, badges, KPIs, widgets and scheduled local notifications.

### Glossary

- **Consumable / supply:** a part that wears out and is replaced (cartridge, filter, battery, bag).
- **Path / breadcrumb:** the chain of ancestors from home to an item.
- **Interval library:** typical intervals by consumable type, used to prefill new items.
- **Replaced:** the one-tap action that logs a replacement with the product to fit.

## Functional requirements

Every requirement has a stable ID and a MoSCoW priority for v1; acceptance criteria follow the areas that carry the main flow. "Client" means both the web dashboard and the mobile app unless a row names one.

### Accounts and access (AUTH)

| ID | Requirement | v1 |
| --- | --- | --- |
| R-AUTH-1 | Sign in with a passkey, Google, or Sign in with Apple; email one-time code as fallback, for the public once SES production access is granted and for verified testers until then (R-NFR-12). Apple sign-in is required on iOS when other social sign-in is offered | Must |
| R-AUTH-2 | Sessions are held by the auth relay; the web page never holds a Cognito token (Quirenote pattern) | Must |
| R-AUTH-3 | Delete account and all data from inside the app (store requirement) | Must |
| R-AUTH-4 | Invite members to a home with owner or member role | Could (Family) |

### Homes, rooms and the tree (TREE)

| ID | Requirement | v1 |
| --- | --- | --- |
| R-TREE-1 | Create, rename, reorder, move and delete rooms, places, devices, parts and consumables under the nesting rules | Must |
| R-TREE-2 | Room cards show a photo, the room name, item count and an overdue / due-soon badge | Must |
| R-TREE-3 | Every item shows its path as a breadcrumb; each crumb jumps to that level | Must |
| R-TREE-4 | A place, device or part with exactly one child opens the child directly; a room is never skipped | Must |
| R-TREE-5 | A room screen lists every consumable inside it flat, path as a grey subtitle, sorted by urgency | Must |
| R-TREE-6 | Move a subtree to another parent; history moves with it, and so do its tags (#58) | Must |
| R-TREE-7 | Collections across rooms | Should |
| R-TREE-8 | Several homes per account | Could (Family) |

### Consumables and wear (ITEM)

| ID | Requirement | v1 |
| --- | --- | --- |
| R-ITEM-1 | Create a consumable with only name, location and interval required; interval prefilled from the interval library by type | Must |
| R-ITEM-2 | Store brand, exact product name, part number, EAN and a buy link | Must |
| R-ITEM-3 | Interval units: days, litres, hours, cycles; non-day units take meter readings | Must (days), Should (others) |
| R-ITEM-4 | Apply coefficients from a shared library, home-wide or per item; show the effective interval and how it was derived | Must |
| R-ITEM-5 | Wear bar, status, due date and "next product" on the item card, all derived (see Wear calculation) | Must |
| R-ITEM-6 | Spare stock count; Replaced takes one off; warn when the next change has no spare | Must |
| R-ITEM-7 | Photo of the old label fills name and part number by on-device text recognition | Should |
| R-ITEM-8 | Approved alternative products per consumable | Could |

### Replacing and history (REPL)

| ID | Requirement | v1 |
| --- | --- | --- |
| R-REPL-1 | One-tap Replaced logs today, the product to fit, the user, and decrements spares | Must |
| R-REPL-2 | Undo toast for 5 seconds instead of a confirmation dialog; after a delete it stays until it is closed or the next change is made. Deleting an item that has prices in its history first asks whether to take them out of the spending too | Must |
| R-REPL-3 | Change date, product, price or note in one more tap when they differ | Must |
| R-REPL-4 | History per item and a global History tab: who replaced what, when, with which product, at what price. A deleted item's replacements stay in the tab, marked | Must |
| R-REPL-5 | Backdate a replacement, including the "last replaced" date at setup | Must |

### Finding items (FIND)

| ID | Requirement | v1 |
| --- | --- | --- |
| R-FIND-1 | The Supplies tab opens on overdue then due-soon items, most urgent first | Must |
| R-FIND-2 | Search matches name, brand, part number and room, in Ukrainian and English, tolerant of typos; each result shows its path | Must |
| R-FIND-3 | Search shows the last five opened or replaced items before anything is typed | Must |
| R-FIND-4 | Search scopes in suggestions, such as "in Kitchen" | Should |
| R-FIND-5 | The item opens as a bottom sheet over the list on mobile; closing it returns to the same scroll position | Must |

### Reminders (REM)

| ID | Requirement | v1 |
| --- | --- | --- |
| R-REM-1 | The phone schedules local notifications from the core wear calculation; no push server | Must |
| R-REM-2 | Notifications carry Replaced and Snooze actions; Replaced logs without opening the app | Must |
| R-REM-3 | A weekly digest groups everything due into one notification; per-item alerts only for overdue | Must |
| R-REM-4 | Lead time and quiet hours are user settings | Should |
| R-REM-5 | Rescheduling runs on app open, after sync and after any write, so notifications always match the data | Must |
| R-REM-6 | Home-screen widget with the three most urgent items | Should |
| R-REM-7 | Email digest and server push for shared homes | Could |

### Barcodes and tags (QR)

A product is known by the barcode on its pack, and a place by an NFC tag stuck on it. Nothing is printed: people have no label printer at home.

| ID | Requirement | v1 |
| --- | --- | --- |
| R-QR-1 | Print a sheet of QR labels for any set of nodes as PDF, sized for common label sheets | Won't |
| R-QR-2 | A tag holds a universal link; the phone opens the node in the app, or on the web without the app | Could (after v1, #58) |
| R-QR-3 | The app reads a tag and opens its node; an unused tag is given to a room, place, device or part | Could (after v1, #58) |
| R-QR-4 | On the phone, scanning a product's barcode in the form of an item, or of a replacement, fills the brand, the exact product name, the part number and the barcode: from the home's own items and history first, deleted items' too and offline, then from a public source when the home has nothing, or no more than a name. What was typed is never replaced, while text from an earlier scan is; an empty item name takes the product's. The form says where the text came from and saves nothing until the person does. With nothing found, or no connection, the barcode stays and the rest is typed once. On the web the camera fills the barcode alone, in the form of an item | Must |
| R-QR-5 | Print a batch of blank labels to assign later | Won't |
| R-QR-6 | NFC tags mark rooms, places, devices and parts | Could (after v1, #58) |
| R-QR-7 | On the phone, when a barcode has several names, in the home or in the public sources, a list to choose from: nothing chosen beforehand, and a way to type the name instead. Answers with the same brand and part number are one name | Must |
| R-QR-8 | The phone's scanner opens the item that has the barcode, now or in its history, after a list when there are several; Replaced from there logs the product that was scanned. A barcode that no item has opens the form of a new item, filled as R-QR-4 says, and offers there to log it on an item the home has, so a pack of another brand does not make a second item | Must |
| R-QR-9 | A barcode is kept in one form, so one product never has two. A replacement keeps the barcode of what was fitted, with no step or question added to Replaced. Ships with the web alpha, where a barcode is typed or read with the camera | Must |
| R-QR-10 | A picture from the same public source, fetched through our server and credited to it, until the person puts their own. It is free on every plan, as the lookup is | Should |

### Setup and onboarding (SETUP)

| ID | Requirement | v1 |
| --- | --- | --- |
| R-SETUP-1 | Onboarding creates rooms from a template before the first item | Must |
| R-SETUP-2 | Room templates suggest typical consumables (kitchen: fridge water filter, hood grease filter) to add with one tap each | Must |
| R-SETUP-3 | Interval library of typical intervals by type, bilingual | Must |
| R-SETUP-4 | "+" inside a room or device prefills the location | Must |
| R-SETUP-5 | CSV import | Could (Plus) |

### Shopping and spend (SHOP)

| ID | Requirement | v1 |
| --- | --- | --- |
| R-SHOP-1 | Shopping list of everything due in the next 30 days or out of spares, with exact product and buy link | Should |
| R-SHOP-2 | Spend summary by year and room from history prices | Could |

### Platform-wide (PLAT)

| ID | Requirement | v1 |
| --- | --- | --- |
| R-PLAT-1 | Offline-first mobile: reads from a local cache; writes queue as ops and replay when online | Must |
| R-PLAT-2 | Web dashboard: desktop sidebar shell (rooms in the sidebar, tree and items in the main pane) and a phone shell below 768 px | Must |
| R-PLAT-3 | Ukrainian and English UI, switchable, each person's own on each device; dates dd.MM.yyyy; number grammar follows the language | Must |
| R-PLAT-4 | Light and dark themes from tokens | Must |
| R-PLAT-5 | Plan enforcement on the server; the client only reflects it | Must |
| R-PLAT-6 | CSV and JSON export of all data | Must (JSON), Could (CSV, Plus) |

### Acceptance criteria for the main flow

- [ ] From a due notification, tapping Replaced logs the replacement without opening the app, and the next notification is rescheduled.
- [ ] From the scanned barcode of a product the home has, the item card shows wear, the exact product and spares; Replaced is one tap in thumb reach.
- [ ] On the phone, a barcode scanned in the form of a new item fills only what is empty, and closing the form saves nothing; with the phone offline, a product the home had before is still filled.
- [ ] Undo within 5 seconds restores the previous state exactly, including spare count and scheduled notification.
- [ ] A consumable at 101 days of a 180-day interval with k = 0.7 and k = 0.8 shows Overdue on its card, its room badge, the Supplies tab and the widget.
- [ ] A typed search for a part number with one wrong character finds the item and shows its full path.
- [ ] A place, device or part with one child is skipped when drilling down, a room never; the breadcrumb still shows what was skipped.
- [ ] With the phone offline, Replaced works, the item updates, and the op syncs once online with no duplicate.

## Key flows and UX

Five of the six ways to an item skip the tree; every one ends on the same item card, where Replaced is a single tap.

*Diagram: every way in ends on the item card, one tap from Replaced. Drawn in the [PRD doc](https://claude.ai/artifact/X9oRTRCnPgfngtuX2GiZey).*

### Main flow: replace (three taps)

1. Open the reminder, or scan the barcode on the new pack, or pick the item from Supplies.
2. See the item card: wear, the exact product to fit, spares on hand.
3. Tap Replaced. Date, product and spare count update; Undo shows for 5 seconds.

### Other flows

- **Set up a home:** pick rooms from a template → add photos (optional) → accept suggested consumables per room → set last-replaced dates.
- **Add in place:** tap "+" inside a room or device; location is prefilled; only name and interval are asked, interval prefilled; scanning the pack fills the product.
- **Shop:** Shopping list → exact product, part number and buy link per item → mark bought adds to spares.
- **Look back:** History tab → filter by room, item or person.

### Navigation (Decided, modelled on the Ajax app)

| Ajax pattern | Renuix |
| --- | --- |
| Space holds rooms; several spaces per user | Home holds rooms; several homes on Family |
| Rooms have a name and a photo; a room exists before any device | Room cards with photos; onboarding creates rooms first |
| Each device in exactly one room | Each node has one parent, so the path is unambiguous |
| Groups across rooms | Collections across rooms |
| Bottom tabs | **Supplies** (all items by urgency) · **Rooms** · **History** · **Home** (KPIs, settings) |
| Red badge on a device needing attention | Wear badge per item; overdue count per room card |
| Setup rights vs use rights | Owner edits the tree; members log replacements |

On desktop the same structure becomes the sidebar shell: the four destinations and the rooms in the sidebar, the selected room's tree and items in the main pane, the item card as a side panel. A global scan / search action sits in the mobile header.

### Design system (carried over from Quirenote)

- Two shells, one breakpoint at 768 px. On a wide window the item card is docked beside the list. Type, spacing, radius, icons, motion, elevation, text at 200% and the look of an error: `docs/specs/foundations/`. Controls, rows, the path, sheets and messages, with every state: `docs/specs/shared-parts/`. The sidebar, the phone shell and Home: `docs/specs/navigation-and-home/`. The item card, Replaced and the history: `docs/specs/item-card/`. Supplies, the rooms and the levels inside them: `docs/specs/supplies-and-rooms/`. Adding, changing, moving, ordering and deleting, and the coefficient library: `docs/specs/forms-and-organising/`. Signing in, the first home and settings: `docs/specs/sign-in-and-settings/`.
- KPI cards on Home, each opening its list: overdue, due in 30 days, spares missing, spend this year. Every figure derived.
- Manrope for prose, JetBrains Mono for data (part numbers, dates, figures), tabular numerals.
- Shape system: no capsules; radius from size; nested radius = inner + gap. Wear bars follow the same rule.
- Colour only from theme tokens, light and dark. The neutrals are Quirenote's; the mark, the ink accent and the status tokens are Renuix's own: OK neutral, due soon amber, overdue red, and a green for success messages only. Values: `docs/specs/brand/`.
- Fluid, soft motion; `prefers-reduced-motion` respected; undo over confirm.
- Mobile: native lists, gestures and system sheets; item card as a bottom sheet with the primary action in thumb reach; 44 × 44 hit areas.
- Accessibility: WCAG 2.2 AA contrast, screen-reader labels on wear bars ("72% worn, due 14.03.2027"), Dynamic Type / font scaling.

### Screens that need a design brief before code

Every screen, sheet and notification of v1, one table per release, each in the order it is designed: a screen comes after the ones it is built from. *Design* names the section of `docs/specs/` and the issue that writes it, or the epic that plans the brief. *Waits on* names the open question the design cannot be finished without. Could requirements are not listed; they get an entry when they are taken.

Every screen is built from two sections that come first: *Foundations* (#41), with the launch screen, and *Shared parts* (#42), with the empty, loading, offline, waiting, refused and failed states.

#### Phase 2: web dashboard alpha

| Screen | Requirements | Surface | Design | Waits on |
| --- | --- | --- | --- | --- |
| Desktop sidebar; phone shell with its tabs and header | R-PLAT-2 | Web | *Navigation and Home* (#48) | |
| Home with its KPIs | R-PLAT-2, R-ITEM-6 | Web | *Navigation and Home* (#48) | |
| Item card, as a side panel and a bottom sheet, with Replaced and undo | R-TREE-3, R-ITEM-2, R-ITEM-4, R-ITEM-5, R-ITEM-6, R-REPL-1, R-REPL-2, R-REPL-5, R-FIND-5 | Web | *Item card* (#49) | |
| Changing a replacement's date, product, price or note, or deleting it with undo | R-REPL-2, R-REPL-3, R-REPL-5 | Web | *Item card* (#49) | |
| An item's history | R-REPL-4 | Web | *Item card* (#49) | |
| History tab with its filters | R-REPL-4 | Web | *Item card* (#49) | |
| Supplies | R-FIND-1 | Web | *Supplies and rooms* (#50) | |
| Rooms, with a card for each | R-TREE-2 | Web | *Supplies and rooms* (#50) | |
| Room | R-TREE-3, R-TREE-5 | Web | *Supplies and rooms* (#50) | |
| Level of a place, device or part | R-TREE-3, R-TREE-4 | Web | *Supplies and rooms* (#50) | |
| Form for a room, place, device or part | R-TREE-1, R-SETUP-4 | Web | *Forms and organising* (#51) | |
| Coefficient library | R-ITEM-4 | Web | *Forms and organising* (#51) | |
| Item form, with the last-replaced date and the spare count | R-TREE-1, R-ITEM-1, R-ITEM-2, R-ITEM-3 (days), R-ITEM-4, R-ITEM-6, R-REPL-5, R-SETUP-4 | Web | *Forms and organising* (#51) | |
| Moving and reordering | R-TREE-1, R-TREE-6 | Web | *Forms and organising* (#51) | |
| Deleting, with undo | R-TREE-1, R-REPL-2 | Web | *Forms and organising* (#51) | |
| Sign-in, with the return from Google | R-AUTH-1 | Web | *Sign-in and settings* (#52) | |
| Entering the emailed code | R-AUTH-1 | Web | *Sign-in and settings* (#52) | |
| Adding a passkey | R-AUTH-1 | Web | *Sign-in and settings* (#52) | |
| Creating the first home, and the home while it is empty | R-PLAT-3 | Web | *Sign-in and settings* (#52) | |
| Settings: language, theme, home, account | R-AUTH-1, R-PLAT-3, R-PLAT-4 | Web | *Sign-in and settings* (#52) | |
| Data export, as JSON | R-PLAT-6 | Web | *Sign-in and settings* (#52) | |

#### Phase 3: demand check

| Screen | Requirements | Surface | Design | Waits on |
| --- | --- | --- | --- | --- |
| Waitlist page: the form with its states, what a person agrees to when they leave an address, and the picture a shared link shows | R-NFR-6, R-NFR-8 | Web | #21 | **Analytics provider**, **Legal** |
| Privacy policy and terms pages | R-NFR-6, R-NFR-8 | Web | #21 | **Analytics provider**, **Legal** |

#### Phase 4: mobile v1

| Screen | Requirements | Surface | Design | Waits on |
| --- | --- | --- | --- | --- |
| Native variants of the shared parts and of the phase 2 screens the phone shares | R-FIND-1, R-FIND-5 | Phone | #20 | |
| Where the phone shows that it is offline, and the changes that wait or were refused | R-PLAT-1 | Phone | #20 | |
| Search, with the last five items before anything is typed | R-FIND-2, R-FIND-3 | Phone, web | #20 | |
| Search in the History tab | R-REPL-4 | Phone, web | *Item card* (#49) | |
| Adding a photo to a room or an item | R-TREE-2 | Phone, web | #20 | **Photos on Free** |
| Sign in with Apple | R-AUTH-1 | Phone, web | #20 | |
| Sign-in email with the code | R-AUTH-1 | Email | #20 | |
| Deleting the account and all its data | R-AUTH-3 | Phone, web | #20 | |
| Suggested interval in the item form | R-ITEM-1, R-SETUP-3 | Phone, web | #20 | **Default coefficient and interval values** |
| Onboarding: rooms from a template, then their suggested consumables | R-SETUP-1, R-SETUP-2, R-SETUP-3 | Phone, web | #20 | **Default coefficient and interval values**, **Photos on Free** |
| Barcode scanner, with the camera permission, and the list when the home has several such items | R-QR-8 | Phone | #20 | |
| Filling an item or a replacement from a barcode: looking it up, one name, several, none, and logging it on an item the home has | R-QR-4, R-QR-7, R-QR-8 | Phone | #20 | **Icecat account and credit** |
| Asking for the notification permission | R-REM-2, R-REM-3 | Phone | #20 | |
| Weekly digest | R-REM-3 | Notification | #20 | |
| Overdue alert, with Replaced and Snooze | R-REM-2, R-REM-3 | Notification | #20 | **Snooze** |
| The plan's limit, the trial offer near it, the paywall with regional prices, and the current plan in settings with restoring a purchase | R-PLAT-5 | Phone, web | #20 | **Free tier contents**, **Free limit**, **Photos on Free**, **Scanning in a paid plan**, **Web checkout**, **Lifetime unlock** |
| Store listings: the texts, the screenshots and the Google Play feature graphic | R-PLAT-3 | Stores | #20 | **Legal** |

The Shoulds follow, as time allows:

| Screen | Requirements | Surface | Design | Waits on |
| --- | --- | --- | --- | --- |
| Units other than days, and entering a meter reading | R-ITEM-3 | Phone, web | #20 | |
| Filling an item from a photo of its old label | R-ITEM-7 | Phone | #20 | |
| A picture from the public source, with its credit | R-QR-10 | Phone, web | #20 | **Icecat account and credit**, **Photos on Free** |
| Collections | R-TREE-7 | Phone, web | #20 | |
| Search scopes | R-FIND-4 | Phone, web | #20 | |
| Lead time and quiet hours, in settings | R-REM-4 | Phone | #20 | |
| Home-screen widget | R-REM-6 | Phone | #20 | |
| Shopping list | R-SHOP-1 | Phone, web | #20 | |

#### No screen of their own

- R-AUTH-2: where the session is held; a person only ever meets sign-in.
- R-REM-1 and R-REM-5: how notifications are scheduled; what they show is listed above.
- R-QR-9: how a barcode is kept; Replaced looks and works as it does without one.
- R-QR-2, R-QR-3 and R-QR-6 come after v1, and #58 plans their designs.

**Validate on the web alpha:** a tree test with five people on tasks such as finding the cartridge for the kitchen water filter, in words that are not the app's own. It notes the taps and which tasks failed and why; five people carry no rate.

## Release plan and scope

v1 ships in five phases, web first and Android before iOS, each closed by a gate; the gate of phase 2 is a month of living with the app, so it runs beside the work of the next phases, which does not wait for it. Family, push and the long tail wait until paying users prove demand.

1. **Foundations.** New `renuix` repo as a pnpm workspace; `packages/core` with the tree, wear and reminder logic and its tests; the ops API, auth relay and DSQL schema.
   - Gate: core wear tests green; a consumable round-trips through the API.
2. **Web dashboard alpha (dogfood).** Tree, consumables, coefficients, history that keeps barcodes (R-QR-9), reading a barcode with the camera in the form of an item (R-QR-4), uk/en, light and dark, deployed to a dev environment.
   - Gate: Roman's own home runs on Renuix for 30 days with no spreadsheet on the side.
3. **Demand check, in parallel with phase 4.** One-page site at renuix.com in Ukrainian and English with a waitlist, posted in homeowner and DIY communities.
   - Gate: waitlist size worth a store launch (threshold is an open question).
4. **Mobile v1.** Expo app on the shared core: barcode scanner, local notifications with actions, offline ops, onboarding templates. Android first (Google $25 once, faster review), then iOS with the paywall and regional prices.
   - Gate: store approval on both platforms; main-flow acceptance criteria pass on real devices.
5. **Measure, then expand.** After 3 months in stores, compare download-to-paid against the 2% benchmark before starting Family and server push.

### Scope by release

| Feature | v1 | Later |
| --- | --- | --- |
| Rooms, deep tree, breadcrumbs, single-child skip | Must |  |
| Consumables, exact product, intervals in days, coefficients, wear | Must |  |
| Replaced with undo, history, backdating | Must |  |
| Supplies urgency list, search, recents | Must | Search scopes |
| Local notifications with actions, weekly digest | Must | Email digest, server push |
| Barcode scanner that fills the product, from the home or a public source | Must | NFC tags on places, universal links |
| Room templates and interval library | Must | Learned interval from history |
| Spare stock | Must |  |
| Usage units (litres, hours, cycles) | Should |  |
| Label photo to text, product pictures from the public source | Should |  |
| Home-screen widget | Should |  |
| Shopping list with buy-again links | Should | Affiliate links |
| Collections | Should |  |
| Paywall, store billing, regional prices | Must | Lifetime unlock |
| Shared household with roles, several homes |  | Family plan |
| Compatible products, spend summary, warranty and manual, calendar feed, CSV import and export |  | Could |

## Monetization and pricing

Freemium with a low annual plan, sold worldwide with regional prices; income is a bonus, not the plan (RevenueCat: about 17% of new subscription apps reach $1,000 a month).

| Tier | Price | Includes |
| --- | --- | --- |
| **Free** | $0 | 1 home, up to 25 consumables, all rooms, coefficients of one's own, local reminders, barcode scan and lookup |
| **Plus** | $1.99/mo or $14.99/yr; about 79 UAH/mo or 499 UAH/yr in Ukraine | Unlimited consumables, recommended coefficients, photos, usage units, shopping list, export |
| **Family** (later) | $24.99/yr | Plus for up to 5 people, roles, several homes, push for shared reminders |
| Lifetime (optional) | about $39 once | Plus forever, for subscription-averse users |

**Rules**

- The plan is enforced on the server; the client only reflects it (R-PLAT-5).
- Barcode lookup and the pictures it brings are never paid for: Icecat's licence forbids a fee for access to its data (`docs/DECISIONS.md`, *Barcode lookup*).
- Coefficients are free: making, changing and applying them. The list of recommended ones, which we put together, comes with a paid plan only.
- Over the free limit, existing data stays readable and replaceable; only adding is blocked. Reminders never stop because of a plan.
- Mobile purchases use App Store and Google Play billing; store server notifications go to a Lambda that sets the plan in the database; the web reads that plan. Web checkout is an open question.
- Store fees: 15% on both stores under the small-business rates.
- Annual is the default selection on the paywall; a 14-day Plus trial is offered once the free limit is near.

**Pricing changes from the research proposal (proposed, needs Roman's sign-off):** sync and the web dashboard move into Free, because the data lives on the server anyway and the web is the differentiator.

## Non-functional requirements

The product must feel instant on a phone, work in a basement with no signal, and cost a few dollars a month to run below 10,000 users.

| ID | Area | Requirement |
| --- | --- | --- |
| R-NFR-1 | Performance | Mobile cold start to the Supplies list ≤ 2 s on a mid-range Android; item card opens ≤ 150 ms from cache; web LCP ≤ 2.5 s |
| R-NFR-2 | Offline | All reads and the Replaced, add and edit ops work offline; ops are idempotent (client-generated IDs) so a replay never duplicates |
| R-NFR-3 | Sync | Conflicts resolve per field, last write wins, except replacements, which are append-only and always merge |
| R-NFR-4 | Reliability | API availability ≥ 99.5% monthly; no data loss: point-in-time recovery on the database, versioned S3 |
| R-NFR-5 | Security | TLS everywhere; tokens never reach web JavaScript; every op checks home membership on the server; photos served by short-lived signed URLs |
| R-NFR-6 | Privacy | GDPR-grade by default: data minimisation, export and delete in-app, no third-party ad trackers, privacy-respecting analytics only; a barcode lookup sends the code alone, through our server; store privacy labels accurate |
| R-NFR-7 | Accessibility | WCAG 2.2 AA; VoiceOver and TalkBack labels on every control; font scaling to 200% without loss; the tab bar alone stops earlier (`docs/specs/foundations/`, *Text at 200%*) |
| R-NFR-8 | Localisation | All strings in uk and en catalogues; no prose in `packages/core` (it returns keys); plural rules per language |
| R-NFR-9 | Cost | Infra under $10 a month below 10,000 MAU (free tiers of DSQL, Cognito, Lambda) |
| R-NFR-10 | Quality | Core logic unit-tested; the main flow covered by end-to-end tests on web and mobile; CI gates lint, typecheck, test, format |
| R-NFR-11 | Observability | Crash reporting on mobile and web; API errors and latency metrics; release health checked after every OTA update |
| R-NFR-12 | Email | SES production access is requested at the start of phase 4: late enough to carry the account's age, a clean sending record and the public renuix.com page, early enough that a refusal is answered before the release gate. Until it is granted, every recipient is verified in the SES sandbox, public sign-up is Google or Apple only (R-AUTH-1), and nothing shipped on any surface, the phase 3 waitlist included, depends on mail to unverified addresses. The app's own mail builds the sending record: no bounces, no complaints |

## Architecture and stack (Decided)

Renuix reuses Quirenote's serverless AWS shape with S3 for photos, a React web dashboard and an Expo mobile app, all sharing one pure domain package. The server is the system of record; the mobile app keeps a local cache and an op queue for offline use.

*Diagram: every client writes typed ops to one API; the core is shared by all. Drawn in the [PRD doc](https://claude.ai/artifact/X9oRTRCnPgfngtuX2GiZey).*

Reminders need no server in v1: the phone computes due dates with `packages/core` and schedules local notifications. Server push arrives only with shared households.

| Layer | Choice | Ported from Quirenote |
| --- | --- | --- |
| Repo | New repo `renuix`, pnpm workspace: `apps/web`, `apps/mobile`, `packages/core`, `infra/` | Workspace layout, process, gates |
| Domain logic | `packages/core`: pure TS, zod schemas, wear and reminder logic, returns i18n keys | "Derive, don't schedule" reminders, core is pure |
| Web | React 19, Vite, TypeScript, Tailwind 4, TanStack Query, Radix, react-hook-form; S3 behind CloudFront | UI kit, two-shell layout, i18n uk/en |
| Mobile | Expo (React Native), Expo Router (file routes and universal links), EAS Build, Submit and Update; expo-camera, expo-notifications; NativeWind | New |
| API | API Gateway HTTP API + Lambda; reads by resource, writes as typed ops on `POST /mutations` | Op-based write model, repository module |
| Auth | Cognito Essentials behind an auth relay; passkeys, Google, Apple | Auth relay |
| Data | Aurora DSQL (Drizzle schema, SQL migrations); S3 for photos | Schema and migration tooling |
| Region | Europe (Stockholm) `eu-north-1` for every regional resource, so data stays in the EEA; only the certificates CloudFront uses and alert notifications sit in `us-east-1` (`docs/DECISIONS.md`, *Backend region*) | Region |
| Billing | Store billing on mobile; store server notifications to a Lambda that sets the plan | New |
| Web address | renuix.com (main); renuix.app as an optional redirect |  |

**Running cost** below 10,000 users: AWS within free tiers, about $0 to $5 a month. Fixed costs: Apple Developer $99 a year, Google Play $25 once, domain about $11 a year. The EAS free plan covers 15 builds per platform a month and updates for 1,000 MAU; Starter is $19 a month.

**Fully native (Swift, Kotlin) was considered and set aside:** with the web app it means three codebases and the wear logic written three times. Expo renders native views, and any screen that needs more can be a Swift or Kotlin Expo module.

## Analytics

A small, privacy-respecting event set answers the metrics above; no personal content (item names, photos) leaves in analytics.

| Event | Key properties | Answers |
| --- | --- | --- |
| `home_created` | template used | Setup |
| `consumable_created` | source: template, manual, scan; interval prefilled | Setup time, activation |
| `replacement_logged` | source: notification, scan, list, web; taps; wear at log | Taps to replace, on-time rate |
| `replacement_undone` | seconds after log | Undo design |
| `barcode_scanned` | where: scanner, item form; result: home, one name, several, none, failed, offline | Whether the public source is worth keeping |
| `search_used` | result position opened; typo-corrected | Finding |
| `paywall_viewed`, `purchase_completed` | trigger, plan, region | Conversion |

## Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Setup burden: entering 30 items is the main reason to quit | High | Room templates, interval library, scan-to-add (R-SETUP-1 to 4, R-QR-4) |
| Public sources know few products sold in Ukraine, so a first scan often finds no name | Medium | The home remembers what was typed once (R-QR-4); `barcode_scanned` shows how often; a paid source can be added behind the same lookup |
| Rare opens: reminders fire every few months, users forget why they pay | High | Weekly digest, widget, spare-stock warnings, annual plan as default |
| Copycats: any single feature is quick to copy | Medium | Ship the combined flow with polish; Ukrainian and web as early advantages |
| iOS keeps at most 64 pending local notifications per app | Medium | Schedule only the nearest items plus the weekly digest; reschedule on open and after sync |
| Android battery savers delay or drop local notifications | Medium | Exact alarms where allowed, digest as backstop, in-app badges always correct |
| Aurora DSQL lacks some of Postgres: a key, a column type or a `NOT NULL` cannot be changed later | Medium | Integrity rules in `packages/core` and the op handlers, covered by tests, with foreign keys behind them; migrations tested and linted for DSQL |
| Store review: subscriptions, Sign in with Apple, account deletion | Medium | Build these to store rules from the first iOS build (R-AUTH-1, R-AUTH-3) |
| Small Ukrainian paying market | Medium | Launch uk and en together; regional prices; sell worldwide |

## Open questions

Each needs Roman's decision before the phase named; the recommendation is the default if work must start first.

- [ ] **Free tier contents** (before paywall build): move sync and the web dashboard into Free, as proposed under Monetization? *Recommend yes.*
- [ ] **Free limit** (before paywall build): 25 consumables, or 30 to cover a typical flat? *Recommend 25, revisit with data.*
- [ ] **Scanning in a paid plan** (before paywall build): does reading a barcode with the camera stay free? The lookup does either way. *Recommend keeping it free: entering 30 items is the main reason to quit.*
- [ ] **Web checkout** (before web launch to the public): store billing only, or also a merchant of record such as Paddle for web-only users? *Recommend store-only in v1.*
- [ ] **Lifetime unlock** at about $39: offer it at launch? *Recommend after 3 months of data.*
- [ ] **Default coefficient and interval values** (phase 1): which sources back the library (manufacturer guidance per type)?
- [ ] **Tag without the app** (with NFC tags, after v1): a scanned tag opens sign-in, then the node; never a public page. *Recommend this, for privacy.*
- [ ] **Icecat account and credit** (phase 4): Roman registers for Icecat Open; how its notice and licence, and those of Open Products Facts, are shown beside a name and a picture.
- [ ] **Photos on Free** (phase 4): the plan table gives photos to Plus, yet every room card shows one (R-TREE-2). Which photos are free? *Recommend room photos on Free, item photos on Plus; a picture from the public source is free either way (R-QR-10).*
- [ ] **Snooze** (phase 4): how long does Snooze put an overdue alert off (R-REM-2)? *Recommend until the next day, at the alert time.*
- [ ] **Waitlist gate** (phase 3): what waitlist size justifies the store launch?
- [ ] **Analytics provider**: a privacy-first, EU-hosted tool; which one?
- [ ] **Affiliate buy links** with Ukrainian retailers: terms not yet checked.
- [ ] **Legal**: who publishes in the stores (individual or FOP), privacy policy and terms.
- [ ] **renuix.app**: buy it as a redirect, or skip?

## Decision log

| Date | Decision |
| --- | --- |
| 08.12.2026 | Name **Renuix**, domain renuix.com; repo `renuix`; Roman registers the domain himself |
| 08.12.2026 | This PRD becomes the source of truth for scope |
| Dec 2026 | New repo porting Quirenote patterns selectively; not a fork, not a module |
| Dec 2026 | Mobile in Expo + Expo Router + EAS; web stays React + Vite; pnpm workspace `apps/web`, `apps/mobile`, `packages/core` |
| Dec 2026 | Low-cost AWS: Lambda, Cognito, Aurora DSQL, S3, Amplify; local notifications in v1, no push server |
| Dec 2026 | Rooms UX modelled on the Ajax Systems app |
| Dec 2026 | Main flow is three taps; the app brings the item to the user |
| Dec 2026 | Pricing proposal: Free (1 home, 25 items), Plus $1.99/mo or $14.99/yr, Family $24.99/yr |
| 17.12.2026 | Backend region **Europe (Stockholm) `eu-north-1`**: every regional AWS resource there; data stays in the EEA |
| 18.12.2026 | R-AUTH-1: the email fallback is a **one-time code**, not a magic link: it works in the app that asked for it and survives mail scanners (`docs/DECISIONS.md`, *Auth*) |
| 19.12.2026 | Brand: **its own mark and accent on Quirenote's system**: an "r" with a loose part, ink as the accent, colour only for state (`docs/DECISIONS.md`, *Brand*) |
| 19.12.2026 | Search on the web and adding photos ship in **phase 4**, designed with the phone's; the web alpha's room cards have no photo |
| 20.12.2026 | R-TREE-4: **a room is never skipped**, however little is in it (`docs/DECISIONS.md`, *Supplies and rooms*) |
| 22.12.2026 | **No printed labels.** People have no label printer at home, so places are marked by NFC tags after v1 (#58), and R-QR-1 and R-QR-5 are dropped |
| 22.12.2026 | **Barcode scanning** ships with the phone app, and one form of the code and its place in the history with the web alpha: the home first, then Icecat Open and Open Products Facts, and no barcode database of our own (`docs/DECISIONS.md`, *Barcode lookup*) |

## Sources

- [Research report: market, pricing and stack](https://claude.ai/artifact/VwnfmnVN8n2BNRdAoZDJP3), which carries the competitor, benchmark and pricing sources.
- Quirenote repository: [RomanKushyk/quirenote](https://github.com/RomanKushyk/quirenote), for the patterns ported.
