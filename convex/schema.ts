import { defineSchema, defineTable } from "convex/server"
import { v } from "convex/values"

export const cardFields = {
  printingId: v.string(),
  name: v.string(),
  set: v.string(),
  number: v.string(),
  rarity: v.string(),
  imageUrl: v.string(),
  // Deck-building metadata. Optional only because cards stored before it was synced lack it until the next sync.
  type: v.optional(v.string()),
  supertype: v.optional(v.string()),
  domains: v.optional(v.array(v.string())),
  tags: v.optional(v.array(v.string())),
  // What playing it costs (energy, and power: runes recycled) and a unit's might; absent when the card has none.
  energy: v.optional(v.number()),
  power: v.optional(v.number()),
  might: v.optional(v.number()),
}

export const loanItem = v.object({ cardId: v.id("cards"), quantity: v.number() })

/** A lender or borrower: a member of the app, or anyone else by name. Members keep their name as it was then. */
export const party = v.object({ userId: v.optional(v.id("users")), name: v.string() })
/** What a client sends for a party: a member's id, or a typed name. */
export const partyInput = v.union(v.object({ userId: v.id("users") }), v.object({ name: v.string() }))

export const deckZone = v.union(
  v.literal("legend"),
  v.literal("champion"),
  v.literal("main"),
  v.literal("rune"),
  v.literal("battlefield"),
  v.literal("side")
)
/** Where a deck's copies of a card are: in hand, in the post, paid for but not yet sent, or lent to a friend. */
export const deckCardStatus = v.union(v.literal("available"), v.literal("borrowed"), v.literal("posted"), v.literal("awaiting"), v.literal("lent"), v.literal("missing"))
export const deckCard = v.object({ cardId: v.id("cards"), quantity: v.number(), zone: deckZone, status: deckCardStatus })

export default defineSchema({
  sourceKeys: defineTable({ hash: v.string(), index: v.number() }).index("by_hash", ["hash", "index"]),
  eventSchedule: defineTable({ eventId: v.string(), importedAt: v.string(), nextRefresh: v.number(), settlesAt: v.number() })
    .index("by_event", ["eventId"]),
  sourceEvidence: defineTable({
    hash: v.string(), eventId: v.string(), resource: v.string(),
    index: v.number(), chunks: v.number(), payload: v.string(), capturedAt: v.number(),
  }).index("by_hash", ["hash", "index"]).index("by_event", ["eventId"]),
  events: defineTable({
    eventId: v.string(), metadata: v.string(), batch: v.string(),
    chunkCount: v.number(), entryCount: v.number(), nextRefresh: v.number(),
    endDate: v.optional(v.union(v.number(), v.null())),
    contentHash: v.optional(v.string()),
  }).index("by_event", ["eventId"]).index("by_batch", ["batch"]),
  snapshotExpiry: defineTable({ batch: v.string(), deleteAfter: v.number() }).index("by_batch", ["batch"]),
  entryChunks: defineTable({ batch: v.string(), index: v.number(), payload: v.string() }).index("by_batch", ["batch", "index"]),
  tournamentCards: defineTable({ key: v.string() }).index("by_key", ["key"]),
  state: defineTable({ key: v.string(), value: v.string() }).index("by_key", ["key"]),
  requests: defineTable({ at: v.number(), automatic: v.boolean() }).index("by_time", ["at"]),

  cards: defineTable(cardFields).index("by_printing", ["printingId"]),
  users: defineTable({ name: v.string(), tokenIdentifier: v.string() }).index("by_token", ["tokenIdentifier"]),
  pool: defineTable({
    ownerId: v.id("users"),
    cardId: v.id("cards"),
    quantity: v.number(),
    /** Of those copies, how many are on their way (posted, or paid for and awaiting postage) or lent with no loan
        recorded (a deck said so, the borrower unknown). Copies on recorded loans are counted from the loans. */
    posted: v.optional(v.number()),
    awaiting: v.optional(v.number()),
    lentUnrecorded: v.optional(v.number()),
  }).index("by_owner_card", ["ownerId", "cardId"]),
  loans: defineTable({
    lender: party,
    borrower: party,
    items: v.array(loanItem),
    lentAt: v.number(),
    returnedAt: v.optional(v.number()),
  }),
  decks: defineTable({
    ownerId: v.id("users"),
    /** Empty until the member names it; shown as legend and champion meanwhile. */
    name: v.string(),
    cards: v.array(deckCard),
    updatedAt: v.number(),
    /** Anyone can view it, from its link or in the community decks; only its owner changes it. Private when absent. */
    public: v.optional(v.boolean()),
    /** Whether the deck shows its cards' statuses (tags, filters, the check before saving). Statuses are kept from the
        collection either way. On when absent: decks from before the switch. */
    tracking: v.optional(v.boolean()),
  })
    .index("by_owner", ["ownerId"])
    .index("by_public", ["public", "updatedAt"]),
})
