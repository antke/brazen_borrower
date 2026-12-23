import { useEffect, useMemo, useState } from "react"
import { z } from "zod"
import type { Card } from "./cards"
import { keyOf } from "./deck-comparison"
import { aggregate } from "./rift/domain/aggregate"
import { cardImpact, sortByImpact } from "./rift/domain/card-impact"
import { sortDeckEntries } from "./rift/domain/deck-sort"
import {
  filterTournaments, initialFilters, matchesSelection, matchesWindow, zones,
  type Filters, type TournamentData, type TournamentDeck, type Zone,
} from "./tournaments"

const zoneSchema = z.enum(["main", "side", "field"])
const strings = z.array(z.string())
const schema = z.object({
  filters: z.object({
    legend: z.string(), champion: z.string(), event: z.string(), month: z.string(), top: z.string(),
    query: z.string(), from: z.string(), to: z.string(), minimum: z.string(), events: strings,
    selection: z.string(), domains: strings, compatible: z.string(),
    required: z.array(z.object({ key: z.string(), zone: zoneSchema })),
  }),
  zone: zoneSchema, view: z.enum(["deck", "usage"]), grid: z.boolean(), group: z.boolean(),
  sort: z.enum(["date-desc", "date-asc", "winrate-desc", "winrate-asc"]),
  impact: z.enum(["off", "show", "asc", "desc"]),
  picked: z.string(), page: z.number().int().nonnegative(), include: z.string(), exclude: strings,
  name: z.string(), type: z.string(), colours: strings,
})
type State = z.infer<typeof schema>
const deckFilters = { include: "", exclude: [] as string[] }
const noSelection = { picked: "", group: false }
const display = { name: "", type: "", colours: [] as string[] }
const defaults: State = {
  filters: initialFilters, zone: "main", view: "deck", grid: false, sort: "date-desc",
  impact: "off", page: 0, ...noSelection, ...deckFilters, ...display,
}

export function readExplorer(search: string): State {
  const params = new URLSearchParams(search)
  try {
    const partial = Object.fromEntries([...params].filter(([key]) => Object.hasOwn(defaults, key)).map(([key, value]) =>
      [key, typeof defaults[key as keyof State] === "string" ? value : JSON.parse(value)]))
    const result = schema.safeParse({ ...defaults, ...partial, filters: { ...initialFilters, ...partial.filters } })
    if (result.success) {
      const state = result.data
      return state.picked && state.picked !== "-" ? state : { ...state, ...noSelection }
    }
  } catch {
    return defaults
  }
  return defaults
}

export function explorerSearch(state: State) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(state)) {
    if (JSON.stringify(value) === JSON.stringify(defaults[key as keyof State])) continue
    const compact = key === "filters" ? Object.fromEntries(Object.entries(state.filters)
      .filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(initialFilters[k as keyof Filters]))) : value
    params.set(key, typeof compact === "string" ? compact : JSON.stringify(compact))
  }
  return params.toString()
}

export const reported = (deck: TournamentDeck, zone: Zone) =>
  zone === "main" || deck.source.otherZones[zone === "field" ? "battlefields" : "sideboard"] !== undefined

export function browseDecks(entries: TournamentDeck[], zone: Zone, include: string, exclude: string[]) {
  if (!include && !exclude.length) return entries
  return entries.filter(deck => reported(deck, zone) && (!include || deck[zone].has(include)) && !exclude.some(key => deck[zone].has(key)))
}

export function coverage(data: TournamentData, filters: Filters) {
  const window = data.events.filter(e => matchesWindow(e, filters, true) && matchesSelection(e, filters))
  const events = window.filter(e => matchesWindow(e, filters))
  const ids = new Set(events.map(e => e.id))
  const available = data.all.filter(d => ids.has(d.event.id))
  const reasons = new Map<string, number>()
  for (const event of events) for (const [key, n] of Object.entries(event.exclusions ?? {}))
    reasons.set(key, (reasons.get(key) ?? 0) + n)
  return {
    reasons, events: events.length, lists: available.length, incompatible: available.filter(d => !d.playable).length,
    rows: events.reduce((n, e) => n + (e.sourceRows ?? 0), 0),
    unknownSize: window.length - events.length,
    unknownLegend: events.reduce((n, e) => n + (e.unknownLegend ?? 0), 0),
    unknownRank: events.reduce((n, e) => n + (e.unknownRank ?? 0), 0),
  }
}

export function comparisonLink(legend: string, zone: Zone, card?: string) {
  const required = card ? [{ key: keyOf(card), zone }] : []
  const filters = { ...initialFilters, legend, compatible: "yes", required }
  return "/decks/tournaments?" + explorerSearch({ ...defaults, filters, zone, view: "usage" })
}

const pageSize = 12
export function useExplorer(data: TournamentData, cards: Map<string, Card>) {
  const [state, set] = useState(() => readExplorer(window.location.search))
  const { filters, picked, zone, sort, include, exclude, group, impact, name, type, colours } = state
  function update(patch: Partial<State>) {
    set(current => ({ ...current, ...patch }))
  }
  useEffect(() => {
    const restore = () => set(readExplorer(window.location.search))
    window.addEventListener("popstate", restore)
    return () => window.removeEventListener("popstate", restore)
  }, [])
  useEffect(() => {
    if (!window.location.pathname.endsWith("/tournaments")) return
    const url = new URL(window.location.href)
    url.search = explorerSearch(state)
    window.history.replaceState(null, "", url)
  }, [state])
  const matching = useMemo(() => filterTournaments(data.all, filters, cards), [data, filters, cards])
  const results = useMemo(() => {
    const decks = browseDecks(matching, zone, include, exclude)
    const byId = new Map(decks.map(d => [d.key, d]))
    const sorted = sortDeckEntries(decks.map(d => d.source), data.events, sort).map(d => byId.get(d.id)!)
    const pin = byId.get(picked)
    return pin ? [pin, ...sorted.filter(d => d !== pin)] : sorted
  }, [matching, data, zone, include, exclude, sort, picked])
  const pages = Math.ceil(results.length / pageSize)
  const page = Math.max(0, Math.min(state.page, pages - 1))
  const visible = results.slice(page * pageSize, (page + 1) * pageSize)
  const selected = picked ? results.find(d => d.key === picked) : undefined
  const sample = useMemo(() => {
    const source = matching.map(deck => deck.source)
    return {
      total: matching.filter(deck => reported(deck, zone)).length,
      rows: aggregate(source, zones[zone]),
      performance: cardImpact(source, zones[zone]),
    }
  }, [matching, zone])
  const grouped = group && selected && reported(selected, zone) ? selected[zone] : null
  const rows = useMemo(() => {
    const filtered = sample.rows.filter(row => {
      const card = cards.get(row.cardKey)
      const domains = !card?.domains ? ["Unknown"] : card.domains.length ? card.domains : ["Colorless"]
      return (!name || row.cardKey.includes(keyOf(name))) && (!type || type === (card?.type ?? "Unknown"))
        && (!colours.length || colours.some(d => domains.includes(d)))
    })
    const ordered = impact === "asc" || impact === "desc" ? sortByImpact(filtered, sample.performance, impact) : filtered
    if (grouped) ordered.sort((a, b) => Number(grouped.has(b.cardKey)) - Number(grouped.has(a.cardKey)))
    return ordered
  }, [cards, sample, type, name, colours, impact, grouped])
  const options = useMemo(() => ({
    events: data.events.filter(e => matchesWindow(e, filters)),
    months: [...new Set(data.events.map(e => e.month))],
    legends: [...new Set(data.all.map(entry => entry.legend))].sort(),
    champions: [...new Set(data.all.flatMap(entry =>
      entry.champion && (!filters.legend || entry.legend === filters.legend) ? [entry.champion] : []
    ))].sort(),
  }), [data, filters])
  function change(patch: Partial<Filters>, results: Partial<typeof deckFilters> = {}) {
    const next = { ...filters, ...patch }
    const retain = selected && filterTournaments([selected], next, cards).length
    update({ filters: next, page: 0, ...results, ...(!retain && noSelection) })
  }
  return {
    state, update, filters, options, selected, visible, page, pages, zone, grouped, usage: { ...sample, rows },
    filtered: JSON.stringify(filters) !== JSON.stringify(initialFilters) || !!include || !!exclude.length,
    count: results.length, sampleSize: matching.length, eventCount: new Set(results.map(entry => entry.event)).size,
    goTo(page: number) { update({ page }) },
    pick(key: string, openDeck = false) {
      if (openDeck) update({ picked: key, view: "deck", page: 0 })
      else if (picked === key) update({ ...noSelection, view: "usage" })
      else update({ picked: key, page: 0 })
    },
    change,
    reset() { change(initialFilters, deckFilters) },
    toggleRequired(key: string) {
      const required = filters.required.filter(item => item.key !== key || item.zone !== zone)
      if (required.length !== filters.required.length) change({ required })
      else change({ required: [...required, { key, zone }] }, { exclude: exclude.filter(k => k !== key) })
    },
    setZone(zone: Zone) { update({ zone, page: 0, ...deckFilters, ...display }) },
    browse(include: string, exclude: string[]) {
      const retain = selected && browseDecks([selected], zone, include, exclude).length
      update({ include, exclude, page: 0, view: "usage", ...(!retain && noSelection) })
    },
    clearDisplay() { update(display) },
  }
}
export type Explorer = ReturnType<typeof useExplorer>
