import { useMemo, useState } from "react"
import { baseName, cardKey, type DeckLine } from "../../convex/lib/decks"
import { useTournamentFile, type TournamentField, type TournamentList } from "./tournament-field"

export type ComparisonZone = "main" | "side"
type Usage = { included: number; copies: number; distribution: number[] }
const emptyUsage = (total = 0): Usage => ({ included: 0, copies: 0, distribution: [total, 0, 0, 0] })
export const keyOf = (name: string) => cardKey(baseName(name))

function quantities(entries: TournamentList["main"], keys: string[]) {
  const counts = new Map<string, number>()
  for (const [id, n] of entries) counts.set(keys[id], (counts.get(keys[id]) ?? 0) + n)
  return counts
}

export function comparable(list: TournamentList, keys: string[]) {
  // A 40-card submission can still contain the chosen champion. The builder counts it separately.
  if (list.main.reduce((sum, [, n]) => sum + n, 0) !== 39) return
  if (list.side.reduce((sum, [, n]) => sum + n, 0) > 10) return
  const main = quantities(list.main, keys)
  const side = quantities(list.side, keys)
  // Some submissions use dozens of copies of one token as a placeholder.
  for (const [key, n] of main) if (n + (side.get(key) ?? 0) > 3) return
  for (const n of side.values()) if (n > 3) return
  return { main, side }
}

export function tournamentUsage(file: Pick<TournamentField, "names" | "legends" | "events">, legend: string, zone: ComparisonZone, withCard?: string) {
  const legendKey = keyOf(legend)
  const required = withCard && keyOf(withCard)
  const match = Object.keys(file.legends).find((name) => keyOf(name) === legendKey)
  const lists = match ? file.legends[match].lists : []
  const keys = file.names.map(keyOf)
  let excluded = 0
  const matching = []
  for (const list of lists) {
    if (list.tournament && file.events?.[list.tournament.event]?.riot) continue
    const counts = comparable(list, keys)?.[zone]
    if (!counts || (!counts.size && !list.tournament?.known?.includes("sideboard"))) excluded++
    else if (!required || counts.has(required)) matching.push(counts)
  }
  return { ...aggregateUsage(matching), excluded }
}

export function aggregateUsage(lists: Map<string, number>[]) {
  const usage = new Map<string, Usage>()
  for (const counts of lists) {
    for (const [key, n] of counts) {
      const row = usage.get(key) ?? emptyUsage()
      row.included++
      row.copies += n
      row.distribution[n]++
      usage.set(key, row)
    }
  }
  const total = lists.length
  for (const row of usage.values()) row.distribution[0] = total - row.included
  return { usage, total }
}

export function comparisonRows<C extends { name: string }>(
  sample: ReturnType<typeof tournamentUsage>,
  cards: C[],
  lines: DeckLine<C>[],
  zone: ComparisonZone
) {
  const own = new Map<string, { card: C; quantity: number }>()
  for (const line of lines) {
    if (line.zone !== zone) continue
    const key = keyOf(line.card.name)
    own.set(key, { card: line.card, quantity: (own.get(key)?.quantity ?? 0) + line.quantity })
  }
  return cards.flatMap((card) => {
    const key = keyOf(card.name)
    const draft = own.get(key)
    const usage = sample.usage.get(key)
    if (!usage && !draft) return []
    const stats = usage ?? emptyUsage(sample.total)
    return [{ ...stats, card: draft?.card ?? card, yours: draft?.quantity ?? 0 }]
  }).sort((a, b) => b.included - a.included || b.copies - a.copies || a.card.name.localeCompare(b.card.name))
}

export function useTournamentComparison(legend: string) {
  const { file, failed, retry } = useTournamentFile()
  const [zone, setZone] = useState<ComparisonZone>("main")
  const [withCard, setWithCard] = useState<string>()
  const sample = useMemo(() => file && tournamentUsage(file, legend, zone, withCard), [file, legend, zone, withCard])
  return {
    sample, zone, withCard, setWithCard, failed,
    latestEvent: file && new Date(file.latestEvent).toLocaleDateString("en-GB", { timeZone: "Europe/Warsaw", dateStyle: "medium" }),
    retry,
    changeZone(next: ComparisonZone) {
      setWithCard(undefined)
      setZone(next)
    },
  }
}
