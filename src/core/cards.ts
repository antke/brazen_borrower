import { useQuery } from "convex/react"
import { useMemo, useState } from "react"
import { api } from "../../convex/_generated/api"
import type { Doc } from "../../convex/_generated/dataModel"
import { baseName, championTag } from "../../convex/lib/decks"

export type Card = Doc<"cards">
export type CatalogCard = { _id: string; name: string; set: string; number: string; imageUrl: string; supertype?: string; tags?: string[] }

export const cardLabel = (card: Pick<CatalogCard, "name" | "set" | "number">) =>
  `${card.name} · ${card.set} ${card.number}`

/** The printing, for showing under a card's name: "SFD 025". */
export const cardMeta = (card: Pick<CatalogCard, "set" | "number">) => `${card.set} ${card.number}`

/** A printing's code in deck codes: "OGN-007a", "RAD-R01" (upper-cased so the two sides compare). */
export const cardCode = (card: Pick<CatalogCard, "set" | "number">) => `${card.set}-${card.number}`.toUpperCase()

/** The names of each champion's legends, by the champion in lower case: "leblanc" → "LeBlanc, Deceiver" and "Deceiver". */
export type Legends = Map<string, string[]>

export function legendNames(cards: Pick<Card, "name" | "type" | "tags">[]): Legends {
  const legends: Legends = new Map()
  for (const card of cards) {
    if (card.type !== "Legend") continue
    const name = baseName(card.name)
    const champion = championTag(card).toLowerCase()
    legends.set(champion, [...new Set([...(legends.get(champion) ?? []), name, name.slice(name.indexOf(",") + 1).trim()])])
  }
  return legends
}

/** The legends from the catalogue. It's a big download: pages that don't otherwise need it pass `needed` once someone searches. */
export function useLegends(needed = true) {
  const catalogue = useQuery(api.catalog.list, needed ? {} : "skip")
  return useMemo(() => legendNames(catalogue ?? []), [catalogue])
}

/** What else a signature card is found by: its champion and their legends ("LeBlanc" and "Deceiver" for Mirror Image);
    nothing for other cards. */
export const signatureNames = (card: Pick<CatalogCard, "supertype" | "tags">, legends: Legends) =>
  card.supertype === "Signature" ? (card.tags ?? []).flatMap((tag) => [tag, ...(legends.get(tag.toLowerCase()) ?? [])]) : []

/** What a card search looks through, in lower case: its label, and a signature card's champion and legends. */
export const searchText = (card: Omit<CatalogCard, "_id" | "imageUrl">, legends: Legends) =>
  [cardLabel(card), ...signatureNames(card, legends)].join(" ").toLowerCase()

/** Every typed word must appear in the card's searchText; names, or a signature card's champion or legend, starting with
    the query rank first. */
export function searchCards<C extends CatalogCard>(cards: C[], query: string, legends: Legends, limit = 30) {
  const q = query.trim().toLowerCase()
  const words = q.split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const leads = (card: C) => [card.name, ...signatureNames(card, legends)].some((s) => s.toLowerCase().startsWith(q))
  return cards
    .filter((card) => {
      const haystack = searchText(card, legends)
      return words.every((word) => haystack.includes(word))
    })
    .sort(
      (a, b) =>
        Number(leads(b)) - Number(leads(a)) ||
        a.name.localeCompare(b.name)
    )
    .slice(0, limit)
}

/**
 * A search-and-pick card field's state, for a Combobox with `value={null}`, `filter={false}`,
 * `query`/`onQueryChange` and `onValueChange={pick}`. The whole catalogue loads once, so typing never waits.
 * With an empty query it lists `suggestions` (card ids), so a likely card is one arrow key away.
 */
export function useCardPicker(onPick: (card: Card) => void, suggestions: string[] = []) {
  const catalogue = useQuery(api.catalog.list)
  const legends = useLegends()
  const options = useMemo(
    () => catalogue?.map((card) => ({ ...card, value: card._id as string, label: cardLabel(card), card })) ?? [],
    [catalogue]
  )
  const byId = useMemo(() => new Map(options.map((o) => [o.value, o])), [options])
  const [query, setQuery] = useState("")
  const typing = query.trim() !== ""
  return {
    loading: catalogue === undefined,
    query,
    setQuery,
    /** True while the field is empty and showing `suggestions` instead of search results. */
    suggesting: !typing && suggestions.length > 0,
    results: typing ? searchCards(options, query, legends) : suggestions.flatMap((id) => byId.get(id) ?? []),
    pick(value: unknown) {
      // Looked up in the whole catalogue: the combobox can clear the query before it reports the pick.
      const option = options.find((o) => o.value === value)
      if (option) onPick(option.card)
      setQuery("")
    },
  }
}
