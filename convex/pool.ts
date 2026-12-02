import { v } from "convex/values"
import type { Doc } from "./_generated/dataModel"
import { mutation, query, type QueryCtx } from "./_generated/server"
import { currentUser, requireUser } from "./lib/auth"
import { assertCanSetCopies, assertQuantity, fitStatuses, lentOut, placement } from "./lib/cards"
import { syncDecks } from "./lib/collection"
import { baseName } from "./lib/decks"

async function withAvailability(ctx: QueryCtx, entries: Doc<"pool">[]) {
  const out = lentOut(await ctx.db.query("loans").collect())
  const rows = await Promise.all(
    entries.map(async (entry) => {
      const [owner, card] = await Promise.all([ctx.db.get(entry.ownerId), ctx.db.get(entry.cardId)])
      return { ...entry, owner: owner?.name ?? "Unknown", card, ...placement(entry, out.get(`${entry.ownerId}:${entry.cardId}`) ?? 0) }
    })
  )
  return rows.sort((a, b) => (a.card?.name ?? "").localeCompare(b.card?.name ?? ""))
}

export const list = query({
  handler: async (ctx) => withAvailability(ctx, await ctx.db.query("pool").collect()),
})

/** The signed-in member's own offers; empty when signed out. */
export const mine = query({
  handler: async (ctx) => {
    const user = await currentUser(ctx)
    if (!user) return []
    const entries = await ctx.db
      .query("pool")
      .withIndex("by_owner_card", (q) => q.eq("ownerId", user._id))
      .collect()
    return withAvailability(ctx, entries)
  },
})

async function myEntry(ctx: QueryCtx, ownerId: Doc<"users">["_id"], cardId: Doc<"cards">["_id"]) {
  const entry = await ctx.db
    .query("pool")
    .withIndex("by_owner_card", (q) => q.eq("ownerId", ownerId).eq("cardId", cardId))
    .unique()
  const onLoan = lentOut(await ctx.db.query("loans").collect()).get(`${ownerId}:${cardId}`) ?? 0
  return { entry, onLoan }
}

/** Sets how many copies of a card the signed-in member offers; 0 takes it out of the pool. Never below the copies lent
    out (on a loan or not); fewer copies than are posted or awaiting leaves only as many of those. */
export const set = mutation({
  args: { cardId: v.id("cards"), quantity: v.number() },
  handler: async (ctx, { cardId, quantity }) => {
    const user = await requireUser(ctx)
    assertQuantity(quantity, 0)
    const card = await ctx.db.get(cardId)
    if (!card) throw new Error("Unknown card")
    const { entry, onLoan } = await myEntry(ctx, user._id, cardId)
    // Lent copies can't be taken out of the collection until they come back.
    assertCanSetCopies(quantity, onLoan + (entry?.lentUnrecorded ?? 0), card.name)
    if (quantity === 0) {
      if (entry) await ctx.db.delete(entry._id)
    } else if (entry) await ctx.db.patch(entry._id, { quantity, ...fitStatuses(quantity, onLoan, entry) })
    else await ctx.db.insert("pool", { ownerId: user._id, cardId, quantity })
  },
})

/** Sets how many of the member's copies of a card are lent (on loans, plus lent with no loan recorded), posted or
    awaiting postage. Fewer means they arrived or came back: decks that still say so turn those copies available. */
export const setStatus = mutation({
  args: { cardId: v.id("cards"), status: v.union(v.literal("lent"), v.literal("posted"), v.literal("awaiting")), copies: v.number() },
  handler: async (ctx, { cardId, status, copies }) => {
    const user = await requireUser(ctx)
    assertQuantity(copies, 0)
    const card = await ctx.db.get(cardId)
    const { entry, onLoan } = await myEntry(ctx, user._id, cardId)
    if (!card || !entry) throw new Error("That card isn't in your collection")
    if (status === "lent" && copies < onLoan)
      throw new Error(`${onLoan} ${onLoan === 1 ? "copy is" : "copies are"} on recorded loans; mark ${onLoan === 1 ? "it" : "them"} returned instead`)
    const field = status === "lent" ? "lentUnrecorded" : status
    const value = status === "lent" ? copies - onLoan : copies
    const fitted = fitStatuses(entry.quantity, onLoan, { ...entry, [field]: value })
    if (fitted[field] < value) throw new Error(`Only ${entry.quantity} ${entry.quantity === 1 ? "copy" : "copies"} of ${card.name} in your collection`)
    await ctx.db.patch(entry._id, fitted)
    await syncDecks(ctx, user._id, [baseName(card.name)])
  },
})
