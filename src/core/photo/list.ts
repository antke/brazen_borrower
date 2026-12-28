import { deckIssues, deckText, resolveDeck } from "../../../convex/lib/decks"
import { cardCode, type Card } from "../cards"
import type { Limits, PhotoCard } from "./read-photo"

/** How many copies of each card a deck can hold, for counting the stacks on its photo. */
export function copyLimits(catalogue: Card[]): Limits {
  const limits: Limits = { other: 3 }
  for (const card of catalogue) {
    if (card.type === "Legend" || card.type === "Battlefield") limits[cardCode(card)] = 1
    if (card.type === "Rune") limits[cardCode(card)] = 12
  }
  return limits
}

/** The cards found on a photo as a deck list to check and import, and what to say about it. Tokens are left out. */
export function photoList(found: PhotoCard[], catalogue: Card[], byName: (name: string) => Card | undefined) {
  const byCode = new Map(catalogue.map((c) => [cardCode(c), c]))
  const names = new Map(found.map((c) => [c.code, c.name]))
  const { lines, unknown } = resolveDeck(
    found.map(({ code, quantity }) => ({ name: code, quantity })),
    (code) => byCode.get(code) ?? byName(names.get(code) ?? code)
  )
  const deck = lines.filter((l) => l.card.supertype !== "Token")
  if (deck.length === 0) throw new Error("No cards found. Lay the deck flat, with every card's front in view, and fill the photo with it.")
  const total = deck.reduce((sum, l) => sum + l.quantity, 0)
  return {
    text: deckText(deck),
    note: [
      `Found ${total} cards. Check them before importing: a copy deep in a stack is easily missed.`,
      ...deckIssues(deck).problems.map((p) => `${p}.`),
      ...(unknown.length ? [`Not in the catalogue, so left out: ${unknown.map((code) => names.get(code) ?? code).join(", ")}.`] : []),
    ].join(" "),
  }
}
