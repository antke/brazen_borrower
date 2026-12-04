import { CARD_TYPES, DOMAINS } from "./decks"

type StatCard = { type?: string; domains?: string[]; energy?: number; power?: number; might?: number }
type StatLine = { card: StatCard; quantity: number }

/** The cost columns: every cost up to `top`, then one for `top` and over ("7+"). */
const buckets = (top: number) => Array.from({ length: top + 1 }, (_, i) => (i === top ? `${top}+` : `${i}`))
const bucketOf = (value: number, top: number) => Math.min(value, top)

/** A main deck's or sideboard's numbers, as rows the kit's charts draw. Counts are copies, not distinct cards. A cost
    the card hasn't got counts as 0. Each chart row carries its `cards` (the lines in that column), for showing on hover. */
export function deckStats<L extends StatLine>(lines: L[]) {
  const copies = lines.reduce((sum, l) => sum + l.quantity, 0)
  const sumOf = (pick: (c: StatCard) => number | undefined) => lines.reduce((sum, l) => sum + (pick(l.card) ?? 0) * l.quantity, 0)

  const energy = buckets(7).map((cost) => ({ cost, cards: [] as L[], ...Object.fromEntries(CARD_TYPES.map((t) => [t, 0])) }) as { cost: string; cards: L[] } & Record<string, number>)
  const power = buckets(3).map((cost) => ({ cost, copies: 0, cards: [] as L[] }))
  const might = buckets(6).map((value) => ({ value, copies: 0, cards: [] as L[] }))
  const types = new Map<string, number>(CARD_TYPES.map((t) => [t, 0]))
  const domains = new Map<string, number>()
  for (const line of lines) {
    const { card, quantity } = line
    if (card.type && types.has(card.type)) {
      const row = energy[bucketOf(card.energy ?? 0, 7)]
      row[card.type] += quantity
      row.cards.push(line)
      types.set(card.type, types.get(card.type)! + quantity)
    }
    const p = power[bucketOf(card.power ?? 0, 3)]
    p.copies += quantity
    p.cards.push(line)
    if (card.type === "Unit") {
      const m = might[bucketOf(card.might ?? 0, 6)]
      m.copies += quantity
      m.cards.push(line)
    }
    // A two-colour card counts once in each of its colours.
    for (const d of card.domains ?? []) domains.set(d, (domains.get(d) ?? 0) + quantity)
  }
  const domainOrder = [...DOMAINS, "Colorless"] as string[]
  return {
    copies,
    averageEnergy: copies ? sumOf((c) => c.energy) / copies : 0,
    averagePower: copies ? sumOf((c) => c.power) / copies : 0,
    energy,
    power,
    might,
    types: [...types].map(([type, copies]) => ({ type, copies })),
    domains: [...domains]
      .sort(([a], [b]) => domainOrder.indexOf(a) - domainOrder.indexOf(b))
      .map(([domain, copies]) => ({ domain, copies })),
    /** Some card has no costs yet: the catalogue was synced before costs were. Only units, spells and gear have an
        energy cost; a legend, battlefield or rune never does. */
    unsynced: lines.some((l) => types.has(l.card.type!) && l.card.energy === undefined),
  }
}

export type DeckStats<L extends StatLine = StatLine> = ReturnType<typeof deckStats<L>>
