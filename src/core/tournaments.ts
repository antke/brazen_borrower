import { useMemo } from "react"
import { cardKey, type DeckLine, type DeckZone } from "../../convex/lib/decks"
import { eventDate } from "./rift/domain/dates"
import type { AnalysisEntry } from "./rift/domain/types"
import type { Card } from "./cards"
import { comparable, keyOf } from "./deck-comparison"
import { IN_HAND, statusesFromCollection, useDeckCollection, type Holding } from "./decks"
import { useTournamentFile, type CardCount, type TournamentField } from "./tournament-field"

const calendar = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Warsaw", dateStyle: "medium" })
const month = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Warsaw", month: "long", year: "numeric" })

export function tournamentData(file: TournamentField) {
  const events = (file.events ?? []).map((event, index) => {
    const start = new Date(event.start)
    return { ...event, id: event.id ?? String(index), startAt: event.start, day: eventDate(start), date: calendar.format(start), month: month.format(start) }
  })
  const keys = file.names.map(keyOf)
  const names = new Map(file.names.map((name, i) => [keys[i], name]))
  let excluded = 0
  const all = Object.entries(file.legends).flatMap(([legend, { lists }]) =>
    lists.flatMap((list) => {
      const info = list.tournament
      const event = info && events[info.event]
      const counts = comparable(list, keys)
      if (!info || !event) {
        excluded++
        return []
      }
      if (!counts) excluded++
      const section = (rows: CardCount[]) => rows.map(([index, quantity]) => ({ name: file.names[index], cardKey: keys[index], quantity }))
      const known = (zone: string, rows: CardCount[]) => (info.known?.includes(zone) ?? !!rows.length) ? section(rows) : undefined
      const source: AnalysisEntry = {
        id: info.key, tournamentId: event.id, rank: info.rank, mainEligible: true,
        legend: { name: legend, key: keyOf(legend) }, chosenChampion: info.champion ? { name: info.champion, key: keyOf(info.champion) } : null,
        record: info.record ?? { wins: null, losses: null, draws: null, byes: null, scope: "unknown" },
        main: section(list.main),
        otherZones: {
          sideboard: known("sideboard", list.side),
          runes: known("runes", info.runes),
          battlefields: known("battlefields", info.battlefields),
        },
      }
      const map = (rows: CardCount[]) => new Map(rows.map(([index, quantity]) => [keys[index], quantity]))
      return [{ ...info, legend, event, source, playable: !!counts, player: file.players?.[info.key],
        main: counts?.main ?? map(list.main), side: counts?.side ?? map(list.side), field: map(info.battlefields) }]
    })
  ).sort((a, b) => b.event.start.localeCompare(a.event.start) || (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.key.localeCompare(b.key))
  const entries = all.filter(entry => entry.playable)
  return { all, events: events.sort((a, b) => b.start.localeCompare(a.start)), entries, names, cardNames: file.names, excluded }
}

export type TournamentData = ReturnType<typeof tournamentData>
export type TournamentDeck = TournamentData["entries"][number]
export const zones = { main: "main", side: "sideboard", field: "battlefields" } as const
export type Zone = keyof typeof zones
type RequiredCard = { key: string; zone: Zone }
export const initialFilters = { legend: "", champion: "", event: "", month: "", top: "", query: "", from: "", to: "", minimum: "",
  events: [] as string[], selection: "default", domains: [] as string[], compatible: "", required: [] as RequiredCard[] }
export type Filters = typeof initialFilters

export function matchesWindow(event: TournamentDeck["event"], f: Filters, ignoreSize = false) {
  return (!f.month || f.month === event.month) && (!f.from || event.day >= f.from) && (!f.to || event.day <= f.to)
    && (ignoreSize || !f.minimum || (event.size !== null && event.size >= Number(f.minimum)))
}

export function matchesSelection(event: TournamentDeck["event"], f: Filters) {
  if (f.event) return event.id === f.event
  return f.selection === "custom" ? f.events.includes(event.id) : !event.riot
}

export function filterTournaments(entries: TournamentDeck[], filters: Filters, cards?: Map<string, Card>) {
  const query = cardKey(filters.query)
  return entries.filter((entry) => {
    if (filters.legend && entry.legend !== filters.legend) return false
    if (filters.champion && entry.champion !== filters.champion) return false
    if (!matchesWindow(entry.event, filters) || !matchesSelection(entry.event, filters)) return false
    if (filters.compatible && !entry.playable) return false
    if (!filters.domains.every(d => cards?.get(keyOf(entry.legend))?.domains?.includes(d))) return false
    if (filters.top && (entry.rank === null || entry.rank > Number(filters.top))) return false
    if (!filters.required.every(({ key, zone }) => entry[zone].has(key))) return false
    return !query || [...entry.main.keys(), ...entry.side.keys()].some((key) => key.includes(query))
  })
}

export function tournamentLines(entry: TournamentDeck, data: TournamentData) {
  const lines: DeckLine[] = []
  function add(zone: DeckZone, name: string, quantity = 1) {
    lines.push({ zone, card: { name }, quantity })
  }
  function extras(zone: DeckZone, cards: CardCount[]) {
    for (const [index, n] of cards) add(zone, data.cardNames[index], n)
  }
  add("legend", entry.legend)
  if (entry.champion) add("champion", entry.champion)
  for (const [key, n] of entry.main) add("main", data.names.get(key)!, n)
  extras("rune", entry.runes)
  extras("battlefield", entry.battlefields)
  for (const [key, n] of entry.side) add("side", data.names.get(key)!, n)
  return lines
}

export function tournamentDraft(lines: DeckLine[], cards: Map<string, Card>, holdings: Map<string, Holding>) {
  const unknown: string[] = []
  const resolved = lines.flatMap(({ zone, card, quantity }) => {
    const printing = cards.get(keyOf(card.name))
    if (!printing) {
      unknown.push(card.name)
      return []
    }
    return [{ zone, card: printing, quantity }]
  })
  const draft = statusesFromCollection(resolved, holdings)
  const needed = new Map<string, number>()
  let inHand = 0
  for (const { card, quantity, zone, status } of draft) {
    if (IN_HAND.includes(status)) inHand += quantity
    else {
      const key = zone + keyOf(card.name)
      needed.set(key, (needed.get(key) ?? 0) + quantity)
    }
  }
  const remaining = lines.flatMap((line) => {
    const quantity = needed.get(line.zone + keyOf(line.card.name))
    return quantity ? [{ ...line, quantity }] : []
  })
  return { draft, unknown, inHand, remaining, total: lines.reduce((n, line) => n + line.quantity, 0) }
}

export function useTournamentLibrary() {
  const { file, failed, retry, status } = useTournamentFile()
  const { printings, holdings, loading } = useDeckCollection()
  const data = useMemo(() => file && tournamentData(file), [file])
  const cards = useMemo(() => new Map([...printings.values()].map(([card]) => [keyOf(card.name), card])), [printings])
  const sets = useMemo(() => {
    const byName = new Map([...printings.values()].map(group => [keyOf(group[0].name), group.map(card => card.set)]))
    for (const [key, sets] of Object.entries(file?.sets ?? {})) byName.set(key, sets)
    return byName
  }, [printings, file])
  return { data, cards, sets, status, holdings, loading: loading || !data, failed, retry }
}
