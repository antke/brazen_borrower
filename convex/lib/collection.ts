import type { Doc, Id } from "../_generated/dataModel"
import type { MutationCtx, QueryCtx } from "../_generated/server"
import { lentOut, placement } from "./cards"
import { SHARED, baseName, capStatus } from "./decks"

/** A member's collection rows, each with its card and where its copies are (placement). */
export async function myRows(ctx: QueryCtx, ownerId: Id<"users">) {
  const out = lentOut(await ctx.db.query("loans").collect())
  const rows = await ctx.db
    .query("pool")
    .withIndex("by_owner_card", (q) => q.eq("ownerId", ownerId))
    .collect()
  return Promise.all(
    rows.map(async (row) => ({ row, card: await ctx.db.get(row.cardId), ...placement(row, out.get(`${ownerId}:${row.cardId}`) ?? 0) }))
  )
}

/** Copies arrived or came back: every deck of the member's (but `skip`) that claims more copies of these cards as lent,
    posted or awaiting than their collection has turns the rest available, so one copy has one status everywhere. */
export async function syncDecks(ctx: MutationCtx, ownerId: Id<"users">, names: Iterable<string>, skip?: Id<"decks">) {
  const wanted = new Set(names)
  if (wanted.size === 0) return
  // The collection's copies of each card (every printing) in each shared status.
  const totals = new Map([...wanted].map((name) => [name, { lent: 0, posted: 0, awaiting: 0 }]))
  for (const r of await myRows(ctx, ownerId)) {
    const total = r.card && totals.get(baseName(r.card.name))
    if (total) for (const s of SHARED) total[s] += r[s]
  }
  await updateDecks(ctx, ownerId, skip, (cards, nameOf) => {
    for (const [name, total] of totals) for (const s of SHARED) cards = capStatus(cards, nameOf, name, s, total[s])
    return cards
  })
}

type DeckLines = Doc<"decks">["cards"]

/** Rewrites every deck of the member's but `skip` with `change`, saving the ones it changed (gave back a new array). */
export async function updateDecks(
  ctx: MutationCtx,
  ownerId: Id<"users">,
  skip: Id<"decks"> | undefined,
  change: (cards: DeckLines, nameOf: (id: DeckLines[number]["cardId"]) => string) => DeckLines
) {
  const cardNames = new Map<string, string>()
  const decks = await ctx.db
    .query("decks")
    .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
    .collect()
  for (const deck of decks) {
    if (deck._id === skip) continue
    for (const l of deck.cards) if (!cardNames.has(l.cardId)) cardNames.set(l.cardId, (await ctx.db.get(l.cardId))?.name ?? "")
    const cards = change(deck.cards, (id) => cardNames.get(id) ?? "")
    if (cards !== deck.cards) await ctx.db.patch(deck._id, { cards })
  }
}
