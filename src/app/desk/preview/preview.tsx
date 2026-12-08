"use client"

import { useQuery } from "convex/react"
import { useEffect, useRef, useSyncExternalStore } from "react"
import { api } from "../../../../convex/_generated/api"
import { zoneProblem } from "../../../../convex/lib/decks"
import { useCommunityDecks, useDeckDraft, type Deck } from "@/core/decks"
import { DeskRoom } from "@/kits/keyframery/desk/desk-page"
import dynamic from "next/dynamic"

const Shelf = dynamic(() => import("@/kits/keyframery/desk/shelf").then((m) => m.Shelf), { ssr: false })

/** A sample deck: the first two-colour legend, its champion, and cards of its colours to fill every zone. ?shelf shows
    the community's decks as deck boxes instead. */
export function DeskPreview() {
  // Null on the server and while hydrating (no URL to read there), then the URL's answer.
  const shelf = useSyncExternalStore(
    () => () => {},
    () => new URLSearchParams(window.location.search).has("shelf"),
    () => null
  )
  if (shelf === null) return null
  return shelf ? <ShelfPreview /> : <RoomPreview />
}

function ShelfPreview() {
  const { decks } = useCommunityDecks()
  const cards = useQuery(api.catalog.list) ?? []
  // With no public decks about, a box for each of the first legends: enough to see the colours and labels.
  const samples = cards
    .filter((c) => c.type === "Legend")
    .slice(0, 8)
    .map((legend, i) => ({ _id: `sample${i}`, name: i % 3 ? "" : `${legend.name.split(",")[0]} brew`, cards: [{ zone: "legend", quantity: 1, card: legend, status: "available" }] }) as unknown as Deck)
  return <Shelf decks={decks.length ? decks : samples} onOpen={() => {}} />
}

function RoomPreview() {
  const draft = useDeckDraft()
  const cards = useQuery(api.catalog.list)
  const built = useRef(false)
  useEffect(() => {
    if (built.current || !cards?.length) return
    built.current = true
    const legend = cards.find((c) => c.type === "Legend" && c.name.startsWith("Evelynn")) ?? cards.find((c) => c.type === "Legend")!
    const fits = (zone: Parameters<typeof zoneProblem>[1]) => cards.filter((c) => zoneProblem(c, zone, legend) === null && c.type !== undefined)
    const pick = (zone: Parameters<typeof zoneProblem>[1], n: number, copies: number) => fits(zone).slice(0, n).map((c) => `${copies} ${c.name}`)
    const text = [
      "Legend:",
      `1 ${legend.name}`,
      "Champion:",
      ...pick("champion", 1, 1),
      "MainDeck:",
      ...pick("main", 14, 3).slice(1),
      "Battlefields:",
      ...pick("battlefield", 3, 1),
      "Rune Pool:",
      ...pick("rune", 2, 6),
      "Sideboard:",
      ...fits("main").slice(20, 24).map((c) => `2 ${c.name}`),
    ].join("\n")
    draft.importText(text)
  }, [draft, cards])
  return <DeskRoom draft={draft} />
}
