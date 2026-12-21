import { expect, test } from "vitest"
import { searchCards, type Card } from "./cards"
import { matchesCollection } from "./pool"

const card = (name: string, set = "OGN", number = "001") => ({ _id: name + set + number, name, set, number, imageUrl: "" })
const cards = [card("Fury Rune", "OGN", "007"), card("Fury Rune", "SFD", "r01"), card("Annie, Fiery"), card("Pouty Poro")]

test("matches every word across name, set and number, name prefixes first", () => {
  expect(searchCards(cards, "fury").map((c) => c.name)).toEqual(["Fury Rune", "Fury Rune", "Annie, Fiery"].slice(0, 2))
  expect(searchCards(cards, "fury sfd").map((c) => c.set)).toEqual(["SFD"])
  expect(searchCards(cards, "fie")[0].name).toBe("Annie, Fiery")
  expect(searchCards(cards, "   ")).toEqual([])
  expect(searchCards(cards, "r", 2)).toHaveLength(2)
})

test("a champion's name finds their signature card, ahead of cards that only mention them; other cards' tags aren't searched", () => {
  const image = { ...card("Mirror Image", "UNL", "200"), supertype: "Signature", tags: ["LeBlanc"] }
  const legend = { ...card("LeBlanc, Deceiver", "UNL", "199"), tags: ["LeBlanc"] }
  const noxian = { ...card("Noxian Drummer"), tags: ["LeBlanc", "Noxus"] }
  const found = searchCards([card("A LeBlanc Clone"), noxian, image, legend], "leblanc", 2)
  expect(found.map((c) => c.name)).toEqual(["LeBlanc, Deceiver", "Mirror Image"])

  const passes = (c: object) => matchesCollection(c as Card, { filter: "leblanc", type: "", domains: [] })
  expect([image, legend, noxian].map(passes)).toEqual([true, true, false])
})
