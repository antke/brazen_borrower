import { v } from "convex/values"
import type { Doc, Id } from "./_generated/dataModel"
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server"
import { currentUser, requireUser } from "./lib/auth"
import { assertQuantity, fitStatuses } from "./lib/cards"
import { myRows, syncDecks, updateDecks } from "./lib/collection"
import { baseName, collectionTopUps, deckTitle, spreadStatuses, statusShifts, type DeckStatus, type DeckZone } from "./lib/decks"
import { deckCard } from "./schema"

/** A deck as the client shows it: its cards, its owner's name, and whether it's the viewer's own. */
async function present(ctx: QueryCtx, deck: Doc<"decks">, viewerId?: Id<"users">) {
  return {
    ...deck,
    cards: await Promise.all(deck.cards.map(async (line) => ({ ...line, card: await ctx.db.get(line.cardId) }))),
    owner: (await ctx.db.get(deck.ownerId))?.name ?? "",
    mine: deck.ownerId === viewerId,
  }
}

/** The signed-in member's decks with their cards, newest change first; empty when signed out. */
export const mine = query({
  handler: async (ctx) => {
    const user = await currentUser(ctx)
    if (!user) return []
    const decks = await ctx.db
      .query("decks")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .collect()
    const shown = await Promise.all(decks.map((deck) => present(ctx, deck, user._id)))
    return shown.sort((a, b) => b.updatedAt - a.updatedAt)
  },
})

/** One deck to look at, by the id in a link: the member's own, or anyone's that's public. Null for anything else (a
    private deck, one deleted, an id that isn't a deck's), so a link to a deck made private again shows nothing. */
export const get = query({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const deckId = ctx.db.normalizeId("decks", id)
    const deck = deckId && (await ctx.db.get(deckId))
    if (!deck) return null
    const user = await currentUser(ctx)
    if (!deck.public && deck.ownerId !== user?._id) return null
    return present(ctx, deck, user?._id)
  },
})

/** Every member's public decks, newest change first, for anyone, signed in or not. */
export const community = query({
  handler: async (ctx) => {
    const user = await currentUser(ctx)
    // shortcut: the newest 100 and no paging; page it once the community has more public decks than that.
    const decks = await ctx.db
      .query("decks")
      .withIndex("by_public", (q) => q.eq("public", true))
      .order("desc")
      .take(100)
    return Promise.all(decks.map((deck) => present(ctx, deck, user?._id)))
  },
})

/** Makes one of the member's decks public, or private again. */
export const setPublic = mutation({
  args: { id: v.id("decks"), public: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx)
    const deck = await ctx.db.get(args.id)
    if (!deck || deck.ownerId !== user._id) throw new Error("Unknown deck")
    await ctx.db.patch(args.id, { public: args.public })
  },
})

/** Shows or hides one of the member's decks' card statuses. */
export const setTracking = mutation({
  args: { id: v.id("decks"), tracking: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx)
    const deck = await ctx.db.get(args.id)
    if (!deck || deck.ownerId !== user._id) throw new Error("Unknown deck")
    await ctx.db.patch(args.id, { tracking: args.tracking })
  },
})

/** Creates a deck, or replaces one of the member's own. Any deck saves, legal or not: the decks list marks the ones that
    aren't (deckIssues), so a list can be kept while it's being finished. */
export const save = mutation({
  args: { id: v.optional(v.id("decks")), name: v.string(), cards: v.array(deckCard), tracking: v.optional(v.boolean()) },
  handler: async (ctx, { id, name, cards, tracking }) => {
    const user = await requireUser(ctx)
    if (id) {
      const deck = await ctx.db.get(id)
      if (!deck || deck.ownerId !== user._id) throw new Error("Unknown deck")
    }
    if (name.trim().length > 80) throw new Error("Deck names are 80 characters at most")
    const seen = new Set<string>()
    const after: Line[] = []
    for (const line of cards) {
      assertQuantity(line.quantity)
      // A card's copies in a zone can be split by status (2 available, 1 posted), one line each.
      const key = `${line.cardId}:${line.zone}:${line.status}`
      if (seen.has(key)) throw new Error("A card is listed twice in one zone")
      seen.add(key)
      const card = await ctx.db.get(line.cardId)
      if (!card) throw new Error("Unknown card")
      after.push({ ...line, card })
    }
    const before = id ? await withCards(ctx, (await ctx.db.get(id))!.cards) : []
    const deck = { name: name.trim(), cards, updatedAt: Date.now(), ...(tracking !== undefined && { tracking }) }
    const deckId = id ?? (await ctx.db.insert("decks", { ownerId: user._id, ...deck }))
    if (id) await ctx.db.patch(id, deck)
    const added = await collect(ctx, user._id, before, after, deckId)
    // Re-marking a card's copies (posted, available…) re-marks them in the member's other decks too.
    await updateDecks(ctx, user._id, deckId, (lines, nameOf) => spreadStatuses(before, after, lines, nameOf))
    return { id: deckId, added }
  },
})

/** Copies one of the member's own decks into a new, private one. The same cards with the same statuses, so unlike a save
    it leaves the collection alone. */
export const duplicate = mutation({
  args: { id: v.id("decks") },
  handler: async (ctx, { id }) => {
    const user = await requireUser(ctx)
    const deck = await ctx.db.get(id)
    if (!deck || deck.ownerId !== user._id) throw new Error("Unknown deck")
    const { cards, tracking } = deck
    // Cut to the 80 characters a deck name can have.
    const name = `Copy of ${deckTitle(deck.name, await withCards(ctx, cards))}`.slice(0, 80).trim()
    await ctx.db.insert("decks", { ownerId: user._id, name, cards, updatedAt: Date.now(), ...(tracking !== undefined && { tracking }) })
  },
})

type Line = { card: Doc<"cards">; quantity: number; status: DeckStatus }

const withCards = async (ctx: QueryCtx, lines: Doc<"decks">["cards"]): Promise<(Line & { zone: DeckZone })[]> =>
  (await Promise.all(lines.map(async (l) => ({ ...l, card: await ctx.db.get(l.cardId) })))).flatMap((l) => (l.card ? [{ ...l, card: l.card }] : []))

/** Marking a deck's copies as the member's own (available, lent, posted, awaiting) puts them in their collection too,
    up to AUTO_COLLECTED copies of a card (collectionTopUps). Returns what went in, for the notice. */
async function collect(ctx: MutationCtx, ownerId: Id<"users">, before: Line[], after: Line[], deckId: Id<"decks">) {
  const rows = await ctx.db
    .query("pool")
    .withIndex("by_owner_card", (q) => q.eq("ownerId", ownerId))
    .collect()
  const have = new Map<string, number>()
  for (const row of rows) {
    const card = await ctx.db.get(row.cardId)
    if (card) have.set(baseName(card.name), (have.get(baseName(card.name)) ?? 0) + row.quantity)
  }
  const added = collectionTopUps(before, after, have)
  for (const { card, quantity } of added) {
    const row = rows.find((r) => r.cardId === card._id)
    if (row) await ctx.db.patch(row._id, { quantity: row.quantity + quantity })
    else await ctx.db.insert("pool", { ownerId, cardId: card._id, quantity })
  }
  await shiftStatuses(ctx, ownerId, statusShifts(before, after), deckId)
  return added.map(({ card, quantity }) => ({ name: baseName(card.name), quantity }))
}

/** The collection follows the deck's lent, posted and awaiting copies: more of them raise the collection's count to at
    least the deck's (on the deck's printing), fewer lower it by as many (they arrived or came back), and then the
    member's other decks give up copies the collection no longer has in that status (syncDecks). */
async function shiftStatuses(ctx: MutationCtx, ownerId: Id<"users">, shifts: ReturnType<typeof statusShifts<Doc<"cards">>>, deckId: Id<"decks">) {
  for (const { name, status, from, to, card } of shifts) {
    const rows = (await myRows(ctx, ownerId)).filter((r) => r.card && baseName(r.card.name) === name)
    const field = status === "lent" ? "lentUnrecorded" : status
    const changes = new Map<(typeof rows)[number], number>()
    if (to > from) {
      const row = rows.find((r) => r.row.cardId === card._id) ?? rows[0]
      const short = to - rows.reduce((sum, r) => sum + r[status], 0)
      if (row && short > 0) changes.set(row, (row.row[field] ?? 0) + short)
    } else {
      let drop = from - to
      for (const r of rows) {
        const off = Math.min(drop, r.row[field] ?? 0)
        if (off > 0) changes.set(r, (r.row[field] ?? 0) - off)
        drop -= off
      }
    }
    for (const [r, n] of changes) await ctx.db.patch(r.row._id, fitStatuses(r.row.quantity, r.onLoan, { ...r.row, [field]: n }))
  }
  await syncDecks(ctx, ownerId, shifts.filter((s) => s.to < s.from).map((s) => s.name), deckId)
}

export const remove = mutation({
  args: { id: v.id("decks") },
  handler: async (ctx, { id }) => {
    const user = await requireUser(ctx)
    const deck = await ctx.db.get(id)
    if (!deck || deck.ownerId !== user._id) throw new Error("Unknown deck")
    await ctx.db.delete(id)
  },
})
