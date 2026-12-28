# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One playgroup of friends who lend each other cards for Riftbound, Riot Games' trading card game. Most lending happens between game nights. The group trusts each other, so anyone can record or change anything.

## Product Purpose

A shared record of who has whose Riftbound cards. People offer copies to a community pool, record loans when cards change hands, and mark loans returned when the cards come back. The app records physical lending. It does not enforce anything.

Success means the group's record matches who actually holds which cards.

## Positioning

A record kept by one group for itself. It is not a marketplace or a trading platform. Pool availability is calculated, never typed in: copies offered minus copies on loans that have not been returned. Cards are picked from the full Riftbound catalogue by name, set or number, with their art, so a record always points at an exact printing.

## Operating Context

- Cards change hands in person. The app records what already happened at the table.
- A card is identified by name, set code and printed number, for example `Name · OGN 007a`. Letter suffixes on numbers matter.
- Card art is 744×1039 and shows next to the card name wherever a card is listed.

## Capabilities and Constraints

Current functionality:

- **Deck comparison** (`/decks/new` or an existing deck in the builder) — Pick a legend, open Cards and select Compare. The builder ranks cards by the share of tournament lists that play them in the selected section. Expand a percentage to see copy counts or narrow the sample to lists playing that card. Catalogue filters change the visible rows only. Adding a copy follows the usual draft and collection rules.
- **Photo import** (Import image on the deck list, or Import list in the deck builder) — Take or choose a photo of a deck laid out with its copies fanned. TabletopCV's recognizer names the cards in the browser and `src/core/photo/count.ts` counts the copies from their visible edges. The result fills the list box to check before importing. The photo never leaves the device. The recognizer (about 46 MB) downloads on first use, after asking, from TabletopCV's demo files on Hugging Face, pinned to one revision in `src/core/photo/files.ts`. Rune counts are less reliable, since a long fan shows little of each card. Copies hidden completely behind another card can't be counted, tokens are left out, and cards from sets newer than that revision aren't recognized.
- **Tournaments** (`/decks/tournaments`) — Sign in and open Tournaments from the main navigation. Search by legend or chosen champion, or choose up to two deck colours in Sample settings. Filter by dates in Warsaw, month, minimum attendance, events, finish and card. Riot articles require explicit selection. Coverage explains exclusions. Open a preview without changing the selected deck, or select a result to pin it and compare quantities. If a filter removes that deck, the comparison clears until you choose another. Card usage covers the whole sample across pages, including explicitly empty sections and excluding unreported sections. Included shows the share of lists that play the card. Avg. counts copies only in those lists. Open the info button for the full distribution. View decks and Exclude change only the results list. Toggle the funnel to require the card in the sample or remove that requirement. Unrelated result filters stay in place. History covers all saved TopDeck events from the earliest known release. Performance pools recorded wins over wins, losses and draws. Differences are percentage points relative to zero copies, with a warning for groups under five decks. Tournament records can have unknown round scope.
- **Deck handoff** — Copy a list, download text, compare with copies in hand, or start an unsaved draft using owned printings first. Source lists with invalid copy counts remain available for research. Missing catalogue cards and incompatible quantities block the draft handoff. Explore lists opens the builder’s current comparison in a separate tab to preserve edits. Copy link shares explorer filters and selection without player names.
- **Tournament data** — The explorer and Compare read the member-only `scripts/replay-data/tournament-field.json` snapshot through the authenticated tournament API. Rebuild the snapshot with `node scripts/build-tournament-field.mjs [path/to/riftbound.sqlite]`. This reads the comparison database without changing it and writes a separate ignored `.tournament-players.json` outside the public directory. Keep names, player IDs, source entry IDs and source deck links out of the snapshot. The explorer and builder can also use the live feed described below.
- **Comparison sample** — Require a 39-card main deck, at most 10 sideboard cards and at most three copies per name across those two sections. Count sideboards only when recorded and nonempty. The builder pools chosen champions for each legend. The explorer can narrow to one champion. Counts describe submissions, not distinct players.
- **Loans** (`/`): record a lender, a borrower and one or more cards, each with 1–99 copies. Each card appears once per loan, and the lender and borrower must be different people. Loans show under "Out now" until someone marks them returned, then move to "Returned".
- **Pool** (`/pool`): an owner offers a number of copies of a card. Setting the number to 0 withdraws the offer. Each row shows copies offered, copies lent out and copies available. The pool can be filtered by card or owner.
- **People** (`/people`): add a person by name (1–40 characters, unique).
- People and loans cannot be edited or deleted yet.
- Nobody signs in. Whether the app stays without accounts is undecided.

Technical constraints:

- Next.js 16 App Router. This version breaks earlier conventions, so read `node_modules/next/dist/docs/` before writing Next code. Convex is the realtime backend and database. UI is built with `@ui-sdk/react` (beta), Tailwind CSS 4 and lucide-react. Tests run on Vitest. The dev server runs on port 3333.
- **One UI kit:** the interface is Keyframery, in `src/kits/keyframery/`, with plain routes and styles in `src/app/`. Hooks, rules and accessible names live in `src/core`. Every component comes from the kit's `ui/` wrappers, and pages must not override their styles. The full rules are in `AGENTS.md`.
- **Agent-operable:** `src/core/providers.tsx` registers ui-sdk agent tools (WebMCP), so agents can operate every control. New controls must stay reachable that way. Any action that needs a person's confirmation must be marked `data-agent-confirm`.
- **Catalogue:** card data comes from RiftHunt's bulk export (`api.rifthunt.com/bulk/cards`). Card art is hosted on Riot's CDN (`cmsassets.rgpub.io`), which is the only remote image host allowed in `next.config.ts`. A cron syncs it daily at 05:00 UTC. RiftHunt asks for at most one bulk download a day and a User-Agent that names the client.

Terminology: Loan, Lender, Borrower, Out now, Mark returned, Returned; Pool (Community pool), Offer, Withdraw, Offered, Lent out, Available; People; Catalogue.

Open decisions:

- Which job leads: lenders getting their cards back, or borrowers finding an available copy. This was asked and left open. Do not assume either until it is decided.
- Product name: Brazen Borrower (confirmed). The repository is `brazen_borrower`.

## Brand Commitments

- **Unofficial fan tool.** It is not affiliated with Riot Games. Do not use official Riot or Riftbound logos or branding. Card data comes from RiftHunt, and the UI must credit RiftHunt. Card art belongs to Riot.

## Evidence on Hand

- Card names, sets, numbers, rarities and art URLs come from the synced RiftHunt catalogue. The art itself loads from Riot's CDN.
- There is no logo, wordmark or other brand asset. `public/` contains only the Next.js starter SVGs.
- Live data is limited to whatever the group has entered. Do not invent example people, loans or usage numbers in shipped UI.

## Product Principles

1. **Built for one group that trusts itself.** Make recording quick and honest instead of adding checks. Assume good faith.
2. **Calculate state; don't ask for it.** Values like availability come from the record of loans and offers, so they cannot drift from the truth.
3. **Every card is an exact printing.** Show a card by its art, name, set and number, never by name alone.
4. **The look lives in the kit.** Visual decisions go into the active kit's components and theme, never into a page. That keeps the app consistent and lets a different kit replace the whole look.
5. **Agents are users too.** Anything a person can do in the UI, an agent can do through the bridge.

## Tournament operations

The bundled field works without a second app or a network importer. For continuous imports, deploy the Convex functions and set the same private `TOURNAMENT_FEED_SECRET` on Convex and the Next.js server. Keep it out of client environment variables. Set `TOPDECK_API_KEY` in Convex for hourly discovery and first-week refreshes. Set `RIOT_TOURNAMENT_SYNC=1` in Convex for six-hourly article discovery. Avoid scheduling both apps with the same TopDeck key, since they would spend the same upstream request allowance independently.

The internal Convex mutation `tournaments/store:startBackfill` starts or resumes historical ingestion. `tournaments/store:startImport` accepts a JSON string in `settings` for a targeted import, for example `{"days":60,"minPlayers":32,"maxEvents":5}`. Check `tournaments/store:state`, `backfillState` or `stateValue` with `latestImport`, `syncError` or `riotSync`. Use `setEnabled` to pause or resume scheduled TopDeck imports. The importer validates completeness, archives source responses privately and commits replacements atomically. Only internal jobs contact the providers. The explorer checks saved results hourly while visible and retains the last sample on failure. The server caches the event index and immutable batches, authorizes each request and removes restricted names before responding.

Each running server instance allows 12 reads of the same tournament resource per signed-in user per minute. Excess requests return HTTP 429 with a retry delay. This limit resets on cold starts and applies independently per instance. It does not control provider imports.

Only Clerk user IDs listed in the Next.js server variable `TOURNAMENT_PLAYER_VIEWERS` (comma-separated) can see player names. It defaults to nobody. The local name map is optional for deployments. Live imports supply a private name map per event. Shared links require sign-in and contain only comparison state and opaque event and list keys.
