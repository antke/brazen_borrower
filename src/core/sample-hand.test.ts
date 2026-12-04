import { expect, test } from "vitest"
import { chanceToDraw, deal, drawOdds, expectedRunes, mulligan, runesBy, shuffle } from "./sample-hand"

test("chanceToDraw is one less the chance every draw misses", () => {
  // 3 copies in 36 cards, one draw: 3/36.
  expect(chanceToDraw(36, 3, 1)).toBeCloseTo(3 / 36)
  // Two draws: 1 - (33/36)(32/35).
  expect(chanceToDraw(36, 3, 2)).toBeCloseTo(1 - (33 / 36) * (32 / 35))
  expect(chanceToDraw(5, 5, 1)).toBe(1)
  expect(chanceToDraw(5, 1, 9)).toBe(1)
  expect(chanceToDraw(36, 0, 3)).toBe(0)
})

test("runes: two a turn, one more on the draw's first turn; expected counts never past the rune deck", () => {
  expect(runesBy(1, false)).toBe(2)
  expect(runesBy(1, true)).toBe(3)
  expect(runesBy(3, true)).toBe(7)
  expect(expectedRunes(12, 9, 2)).toBeCloseTo(1.5)
  expect(expectedRunes(12, 3, 6)).toBeCloseTo(1.5)
  expect(expectedRunes(4, 2, 6)).toBe(2)
})

test("shuffle keeps every item", () => {
  expect(shuffle([1, 2, 3, 4, 5]).sort()).toEqual([1, 2, 3, 4, 5])
})

test("deal hands out 4 of the copies; a mulligan swaps up to 2 and sends them to the bottom, once", () => {
  const lines = [
    { card: "a", quantity: 3 },
    { card: "b", quantity: 3 },
    { card: "c", quantity: 2 },
    { card: "d", quantity: 4 },
  ]
  const dealt = deal(lines, [{ card: "rune", quantity: 12 }], () => 0.5)
  expect(dealt.runes).toHaveLength(12)
  expect(dealt.hand).toHaveLength(4)
  expect(dealt.library).toHaveLength(8)
  const out = dealt.hand.slice(0, 2).map((c) => c.id)
  const after = mulligan(dealt, out)
  expect(after.hand).toHaveLength(4)
  expect(after.hand.map((c) => c.id)).not.toContain(out[0])
  // The new cards take the set-aside cards' slots; the rest keep theirs. They come from under the next turn's draws
  // (the top three), which stay where they were.
  expect(after.hand.slice(0, 2)).toEqual(dealt.library.slice(3, 5))
  expect(after.hand.slice(2)).toEqual(dealt.hand.slice(2))
  expect(after.library.slice(0, 3)).toEqual(dealt.library.slice(0, 3))
  const middle = mulligan(dealt, [dealt.hand[1].id])
  expect(middle.hand.map((c) => c.id)).toEqual([dealt.hand[0].id, dealt.library[3].id, dealt.hand[2].id, dealt.hand[3].id])
  expect(after.bottom.map((c) => c.id)).toEqual(out)
  expect(after.library).toHaveLength(6)
  // Only once a game.
  expect(mulligan(after, [after.hand[0].id])).toBe(after)
  // The bottom cards are out of reach: the odds count only the unseen library.
  const odds = drawOdds(after, 1, (c) => c, (c) => c)
  expect(odds.reduce((sum, o) => sum + o.copies, 0)).toBe(6)
  expect(odds[0].chances[0]).toBeCloseTo(odds[0].copies / 6)
})

test("a mulligan from a deck too short to spare the next turn's draws takes what it can", () => {
  const dealt = deal([{ card: "a", quantity: 6 }])
  const after = mulligan(dealt, dealt.hand.slice(0, 2).map((c) => c.id))
  // Two cards left under the hand: both go to the hand, none stay for turn 1.
  expect(after.hand).toHaveLength(4)
  expect(after.library).toHaveLength(0)
})
