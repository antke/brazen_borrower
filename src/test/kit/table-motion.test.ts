import { describe, expect, test } from "vitest"
import { fitKey, runsOf } from "@/kits/keyframery/table-motion"

describe("fitKey", () => {
  test("a filter leaves the fit as it was; another copy changes it", () => {
    const mat = document.createElement("div")
    mat.innerHTML = `<ul data-mat-cards><li><span data-copy></span><span data-copy></span></li><li><span data-copy></span></li></ul>`
    const frame = document.createElement("div")
    const before = fitKey(frame, mat)
    mat.querySelector("li")!.setAttribute("data-off", "")
    expect(fitKey(frame, mat)).toBe(before)
    mat.querySelector("li")!.append(document.createElement("span"))
    mat.querySelector("li span:last-child")!.setAttribute("data-copy", "")
    expect(fitKey(frame, mat)).not.toBe(before)
  })
})

describe("runsOf", () => {
  test("groups neighbours that move together, parted by any that stay", () => {
    // Leaving cards marked x: the first two go as one stack, the last on its own.
    const cards = ["x1", "x2", "a", "b", "x3"]
    expect(runsOf(cards, (c) => c.startsWith("x"))).toEqual([["x1", "x2"], ["x3"]])
  })
  test("no runs when nothing moves, one when everything does", () => {
    expect(runsOf(["a", "b"], () => false)).toEqual([])
    expect(runsOf(["a", "b"], () => true)).toEqual([["a", "b"]])
  })
})
