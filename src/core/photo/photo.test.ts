import { expect, it } from "vitest"
import type { Card } from "../cards"
import { countCopies, type Point, type Quad, type SeenCard } from "./count"
import { copyLimits, photoList } from "./list"

const [W, H] = [120, 168]
type Stack = { id: string; x: number; y: number; copies: number; fan: Point }

/** A photo of stacks of made-up cards on a plain table, the camera turned by `turn` and the light falling off to one
    side. Each stack's front card is at x, y, its copies tucked one `fan` further each. */
function photograph(stacks: Stack[], turn: number) {
  const [width, height] = [900, 600]
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  const data = new Uint8ClampedArray(width * height * 4)
  // Blocks of random grey, different on every card but the same on each of its copies.
  const art = (id: string, u: number, v: number) => {
    const n = Math.sin(id.charCodeAt(0) * 91.7 + Math.floor(u / 7) * 12.9898 + Math.floor(v / 7) * 78.233) * 43758.5453
    return 40 + 200 * (n - Math.floor(n))
  }
  const table = ([x, y]: Point): number => {
    for (const { id, x: left, y: top, copies, fan } of stacks)
      for (let copy = 0; copy < copies; copy++) {
        const [u, v] = [x - left - copy * fan[0], y - top - copy * fan[1]]
        if (u >= 0 && v >= 0 && u < W && v < H) return art(id, u, v)
      }
    return 90
  }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const light = table([x * cos + y * sin, y * cos - x * sin]) * (0.4 + (0.6 * x) / width)
      data.set([light, light, light, 255], (y * width + x) * 4)
    }
  const place = (x: number, y: number): Point => [x * cos - y * sin, x * sin + y * cos]
  const seen = stacks.map(({ id, x, y }): SeenCard => {
    const quad: Quad = [place(x, y), place(x + W, y), place(x + W, y + H), place(x, y + H)]
    return { id, score: 0.9, similarity: 0.9, quad }
  })
  return { photo: { data, width, height }, seen }
}

it.each([
  ["left", [-24, 0], 0],
  ["left, on a tilted photo", [-24, 0], 0.12],
  ["up", [0, -30], 0],
  ["up, on a tilted photo", [0, -30], 0.12],
] as [string, Point, number][])("counts copies fanned %s", (_, fan, turn) => {
  const stacks = [3, 1, 2, 3].map((copies, i): Stack => ({ id: "abcd"[i], x: 90 + i * 200, y: 110, copies, fan }))
  const { photo, seen } = photograph(stacks, turn)
  // The recognizer also names one of the tucked copies: that's not another card.
  const [first] = seen
  const behind = { ...first, score: 0.4, quad: first.quad.map(([x, y]) => [x + fan[0], y + fan[1]] as const) as unknown as Quad }
  expect(Object.fromEntries(countCopies(photo, [...seen, behind], () => 3))).toEqual({ a: 3, b: 1, c: 2, d: 3 })
  expect(countCopies(photo, seen, () => 1).get("a")).toBe(1)
})

it("follows a long fan of runes, spaced unlike the other stacks", () => {
  const stacks = [3, 2, 3].map((copies, i): Stack => ({ id: "abc"[i], x: 290 + i * 200, y: 200, copies, fan: [0, -50] }))
  const { photo, seen } = photograph([...stacks, { id: "r", x: 60, y: 400, copies: 9, fan: [0, -28] }], 0)
  expect(Object.fromEntries(countCopies(photo, seen, (id) => (id === "r" ? 12 : 3)))).toEqual({ a: 3, b: 2, c: 3, r: 9 })
})

const card = (name: string, number: string, type: string, extra: Partial<Card> = {}) =>
  ({ _id: number, name, set: "OGN", number, type, domains: [], tags: [], imageUrl: "", ...extra }) as unknown as Card
const catalogue = [
  card("Viktor, Herald of the Arcane", "265", "Legend", { tags: ["Viktor"] }),
  card("Viktor, Leader", "246", "Unit", { supertype: "Champion", tags: ["Viktor"] }),
  card("Stupefy", "095", "Spell"),
  card("Stupefy (Alternate Art)", "095a", "Spell"),
  card("The Grand Plaza", "293", "Battlefield"),
  card("Mind Rune", "089", "Rune"),
  card("Recruit", "273", "Unit", { supertype: "Token" }),
]

it("limits copies by what a deck can hold", () => {
  expect(copyLimits(catalogue)).toEqual({ "OGN-265": 1, "OGN-293": 1, "OGN-089": 12, other: 3 })
})

it("turns the cards found into a list the import reads, without tokens", () => {
  const found = [
    { code: "OGN-265", name: "Viktor, Herald of the Arcane", quantity: 1 },
    { code: "OGN-246", name: "Viktor, Leader", quantity: 1 },
    { code: "OGN-095", name: "Stupefy", quantity: 2 },
    { code: "OGN-095A", name: "Stupefy", quantity: 1 },
    { code: "OGN-293", name: "The Grand Plaza", quantity: 1 },
    { code: "OGN-273", name: "Recruit", quantity: 1 },
    { code: "ZZZ-001", name: "From Tomorrow's Set", quantity: 1 },
  ]
  const { text, note } = photoList(found, catalogue, () => undefined)
  expect(text).toBe("Legend:\n1 Viktor, Herald of the Arcane\n\nChampion:\n1 Viktor, Leader\n\nMainDeck:\n3 Stupefy\n\nBattlefields:\n1 The Grand Plaza\n")
  expect(note).toContain("Found 6 cards.")
  expect(note).toContain("Not found: main deck (36), runes (12), battlefields (2).")
  expect(note).toContain("From Tomorrow's Set")
  expect(() => photoList([found[5]], catalogue, () => undefined)).toThrow("No cards found")
})
