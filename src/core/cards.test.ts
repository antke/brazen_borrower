import { expect, test } from "vitest"
import { legendNames, searchCards, type Card } from "./cards"
import { matchesCollection } from "./pool"

const card = (name: string, set = "OGN", number = "001") => ({ _id: name + set + number, name, set, number, imageUrl: "" })
const none = new Map()
const cards = [card("Fury Rune", "OGN", "007"), card("Fury Rune", "SFD", "r01"), card("Annie, Fiery"), card("Pouty Poro")]

test("matches every word across name, set and number, name prefixes first", () => {
  expect(searchCards(cards, "fury", none).map((c) => c.name)).toEqual(["Fury Rune", "Fury Rune", "Annie, Fiery"].slice(0, 2))
  expect(searchCards(cards, "fury sfd", none).map((c) => c.set)).toEqual(["SFD"])
  expect(searchCards(cards, "fie", none)[0].name).toBe("Annie, Fiery")
  expect(searchCards(cards, "   ", none)).toEqual([])
  expect(searchCards(cards, "r", none, 2)).toHaveLength(2)
})

test("a champion's name or legend title finds their signature card, ahead of cards that only mention them; other cards' tags aren't searched", () => {
  const image = { ...card("Mirror Image", "UNL", "200"), supertype: "Signature", tags: ["LeBlanc"] }
  const legend = { ...card("LeBlanc, Deceiver", "UNL", "199"), type: "Legend", tags: ["LeBlanc"] }
  const noxian = { ...card("Noxian Drummer"), tags: ["LeBlanc", "Noxus"] }
  // Its other printings are the same legend: their notes ("Signature") aren't part of its title.
  const legends = legendNames([legend, { ...legend, name: "LeBlanc, Deceiver (Signature)" }])
  const all = [card("A LeBlanc Clone"), noxian, image, legend]
  const found = searchCards(all, "leblanc", legends, 2)
  expect(found.map((c) => c.name)).toEqual(["LeBlanc, Deceiver", "Mirror Image"])
  // The bare title starts none of the legend's own name, so the signature card comes first.
  expect(searchCards(all, "deceiver", legends).map((c) => c.name)).toEqual(["Mirror Image", "LeBlanc, Deceiver"])
  for (const query of ["LeBlanc, Deceiver", "deceiver leblanc"])
    expect(searchCards(all, query, legends).map((c) => c.name)).toEqual(["LeBlanc, Deceiver", "Mirror Image"])
  expect(searchCards(all, "signature", legends)).toEqual([])

  for (const filter of ["leblanc", "deceiver", "leblanc, deceiver"]) {
    const passes = (c: object) => matchesCollection(c as Card, { filter, type: "", domains: [] }, legends)
    expect([image, legend, noxian].map(passes)).toEqual([true, true, false])
  }
})
