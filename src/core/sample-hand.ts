import { useState } from "react"

/** An opening hand's size, and the runes channelled each turn, in Riftbound. The player on the draw (going second)
    channels one more on their first turn; both draw a card every turn. */
export const HAND_SIZE = 4
export const RUNES_PER_TURN = 2
/** At most this many cards go back in a mulligan. */
export const MULLIGAN_MAX = 2
/** The most cards a turn draws that the sample hand plays out (its Draws per turn). */
export const MAX_DRAWS_PER_TURN = 3
/** The turns the odds look ahead. */
export const TURNS = [1, 2, 3] as const

/** Runes channelled by the end of `turn`, going first or on the draw. */
export const runesBy = (turn: number, onTheDraw: boolean) => turn * RUNES_PER_TURN + (onTheDraw ? 1 : 0)

type Line<C> = { card: C; quantity: number }
/** One copy of a card in the shuffled deck; `id` tells copies of the same card apart. */
export type Copy<C> = { id: number; card: C }
type Dealt<C> = { hand: Copy<C>[]; library: Copy<C>[]; bottom: Copy<C>[]; mulliganed: boolean; runes: Copy<C>[] }

function copiesOf<C>(lines: Line<C>[]): Copy<C>[] {
  let id = 0
  return lines.flatMap((l) => Array.from({ length: l.quantity }, () => ({ id: id++, card: l.card })))
}

/** Fisher–Yates over a copy of `items`. `random` gives [0, 1). */
export function shuffle<T>(items: T[], random = Math.random) {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** The chance that `draws` cards from `pool` (unseen, in random order) bring at least one of a card it holds `copies`
    of: one less the chance every draw misses. */
export function chanceToDraw(pool: number, copies: number, draws: number) {
  if (copies <= 0) return 0
  let miss = 1
  for (let i = 0; i < Math.min(draws, pool); i++) miss *= Math.max(0, pool - copies - i) / (pool - i)
  return 1 - miss
}

/** How many of a rune `copies` strong you can expect among `channelled` runes from a `total`-card rune deck. */
export const expectedRunes = (total: number, copies: number, channelled: number) => (Math.min(channelled, total) * copies) / total

/** Shuffles `lines` into copies and deals a hand off the top, and shuffles the rune deck (`runes`) to channel from. */
export function deal<C>(lines: Line<C>[], runes: Line<C>[] = [], random = Math.random): Dealt<C> {
  const deck = shuffle(copiesOf(lines), random)
  return { hand: deck.slice(0, HAND_SIZE), library: deck.slice(HAND_SIZE), bottom: [], mulliganed: false, runes: shuffle(copiesOf(runes), random) }
}

/** Riftbound's mulligan: the `picked` cards (up to two) are set aside, as many are drawn, and the set-aside cards go to
    the bottom of the deck, where the next turns can't reach them. Once a game. The runes stay as they are. */
export function mulligan<C>(dealt: Dealt<C>, picked: number[]): Dealt<C> {
  const out = dealt.hand.filter((c) => picked.includes(c.id)).slice(0, MULLIGAN_MAX)
  if (dealt.mulliganed || out.length === 0) return dealt
  // The replacements come from under the next turn's draws (as many as MAX_DRAWS_PER_TURN), not off the top: the deck
  // is shuffled, so which unseen card fills which place doesn't change any odds, and this way the turn-1 draw the reader
  // was shown stays put. Only a deck too short to spare them gives up its top cards.
  const reserved = Math.min(MAX_DRAWS_PER_TURN, Math.max(0, dealt.library.length - out.length))
  const replacements = dealt.library.slice(reserved, reserved + out.length)
  // Each card drawn takes the slot of one set aside, so the rest of the hand keeps its place.
  let drawn = 0
  return {
    ...dealt,
    hand: dealt.hand.flatMap((c) => (!out.includes(c) ? [c] : drawn < replacements.length ? [replacements[drawn++]] : [])),
    library: [...dealt.library.slice(0, reserved), ...dealt.library.slice(reserved + replacements.length)],
    bottom: out,
    mulliganed: true,
  }
}

/** Each card still unseen in the deck (not in hand, not mulliganed to the bottom), with its copies there and the chance
    of drawing one by each of the next turns at `drawsPerTurn`. Likeliest first. */
export function drawOdds<C>(dealt: Dealt<C>, drawsPerTurn: number, keyOf: (card: C) => string, nameOf: (card: C) => string) {
  const pool = dealt.library.length
  const byCard = Map.groupBy(dealt.library, (c) => keyOf(c.card))
  return [...byCard.values()]
    .map((copies) => ({
      card: copies[0].card,
      copies: copies.length,
      chances: TURNS.map((turn) => chanceToDraw(pool, copies.length, turn * drawsPerTurn)),
    }))
    .sort((a, b) => b.copies - a.copies || nameOf(a.card).localeCompare(nameOf(b.card)))
}

/** A sample hand of `lines` (the main deck) and a shuffled rune deck (`runes`), dealt afresh when either changes. */
export function useSampleHand<C>(lines: Line<C>[], runes: Line<C>[], keyOf: (card: C) => string) {
  // The decks' make-up: a new one (a card added in the builder) deals a new hand.
  const deck = [...lines, ...runes].map((l) => `${keyOf(l.card)}×${l.quantity}`).join(",")
  const [state, setState] = useState(() => ({ deck, dealt: deal(lines, runes) }))
  if (state.deck !== deck) setState({ deck, dealt: deal(lines, runes) })
  return {
    ...state.dealt,
    newHand: () => setState({ deck, dealt: deal(lines, runes) }),
    mulligan: (picked: number[]) => setState((s) => ({ ...s, dealt: mulligan(s.dealt, picked) })),
  }
}
