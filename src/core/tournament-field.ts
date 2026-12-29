import { useSession } from "./people"
import type { Entry } from "./rift/domain/types"
import { useEffect, useState } from "react"

export type CardCount = [number, number]
export type TournamentEvent = {
  name: string
  start: string
  size: number | null
  id?: string
  riot?: boolean
  sourceRows?: number
  unknownRank?: number
  unknownLegend?: number
  exclusions?: Record<string, number>
}
export type TournamentList = {
  main: CardCount[]
  side: CardCount[]
  tournament?: {
    record?: Entry["record"]
    known?: string[]
    warnings?: string[]
    key: string
    event: number
    rank: number | null
    champion: string | null
    runes: CardCount[]
    battlefields: CardCount[]
  }
}

export type TournamentField = {
  sets?: Record<string, string[]>
  players?: Record<string, string>
  latestEvent: string
  names: string[]
  events?: TournamentEvent[]
  legends: Record<string, { lists: TournamentList[]; bqo: { tier: number; guideUrl: string } | null }>
}

type Batch = {
  details: TournamentEvent
  lists: (TournamentList & { legend: string })[]
  names: string[]
  players: Record<string, string>
}
type Feed = { batches: string[]; allowed: boolean; live: boolean; lastDiscovery?: number; error?: string }

export function mergeField(base: TournamentField, batches: Batch[], players: Record<string, string>) {
  const events = [...(base.events ?? [])]
  const names = [...base.names]
  const ids = new Map(names.map((name, i) => [name, i]))
  const replaced = new Set(batches.map(batch => batch.details.id))
  const legends = new Map(Object.entries(base.legends).map(([name, value]) => [name, {
    ...value, lists: value.lists.filter(list => !list.tournament || !replaced.has(events[list.tournament.event]?.id)),
  }]))
  const directory = { ...players }
  for (const batch of batches) {
    Object.assign(directory, batch.players)
    const previous = events.findIndex(event => event.id === batch.details.id)
    const event = previous < 0 ? events.length : previous
    events[event] = batch.details
    const keys = batch.names.map(name => {
      if (!ids.has(name)) ids.set(name, names.push(name) - 1)
      return ids.get(name)!
    })
    const remap = (zone: CardCount[]): CardCount[] => zone.map(([id, n]) => [keys[id], n])
    for (const { legend, main, side, tournament } of batch.lists) {
      if (!tournament) throw new Error("Missing tournament")
      if (!legends.has(legend)) legends.set(legend, { lists: [], bqo: null })
      legends.get(legend)!.lists.push({ main: remap(main), side: remap(side), tournament: {
        ...tournament, event, runes: remap(tournament.runes), battlefields: remap(tournament.battlefields),
      } })
    }
  }
  return { ...base, players: directory, events, names, legends: Object.fromEntries(legends), latestEvent: events.map(e => e.start).sort().at(-1) ?? base.latestEvent }
}

export function useTournamentFile() {
  const { me } = useSession()
  const member = me?._id ?? ""
  const [snapshot, setSnapshot] = useState<{ file: TournamentField; member: string }>()
  const [failed, setFailed] = useState(false)
  const [status, setStatus] = useState("")
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!member) return
    const controller = new AbortController()
    const { signal } = controller
    const cache = new Map<string, Batch>()
    async function read<T>(url: string): Promise<T> {
      const response = await fetch(url, { signal })
      if (!response.ok) throw new Error(String(response.status))
      return response.json()
    }
    let timer: ReturnType<typeof setTimeout>
    let revision = ""
    let privateAccess = false
    async function refresh(base: TournamentField) {
      if (revision && document.hidden) {
        timer = setTimeout(() => refresh(base), 3600000)
        return
      }
      let live = true
      try {
        const feed = await read<Feed>("/api/tournaments")
        live = feed.live
        const next = JSON.stringify([feed.allowed, feed.batches])
        if (revision !== next) {
          if (feed.allowed !== privateAccess) {
            cache.clear()
            privateAccess = feed.allowed
            if (!privateAccess) setSnapshot({ file: base, member })
          }
          const current = new Set(feed.batches)
          for (const id of cache.keys()) if (!current.has(id)) cache.delete(id)
          const players = feed.allowed ? await read<Record<string, string>>("/api/tournaments?players=1") : {}
          const pending = feed.batches.filter(id => !cache.has(id))
          await Promise.all(Array.from({ length: Math.min(3, pending.length) }, async () => {
            while (pending.length) {
              const batch = pending.shift()!
              cache.set(batch, await read<Batch>("/api/tournaments?batch=" + encodeURIComponent(batch)))
            }
          }))
          if (signal.aborted) return
          const file = mergeField(base, feed.batches.map(id => cache.get(id)!), players)
          setSnapshot({ file, member })
          revision = next
        }
        setStatus(feed.error || (live ? feed.lastDiscovery ? "Last discovery · " + new Date(feed.lastDiscovery).toLocaleString() : "Automatic updates enabled" : "Saved snapshot"))
      } catch {
        if (signal.aborted) return
        if (!revision) setSnapshot({ file: base, member })
        setStatus("Refresh failed. Showing saved decks.")
      }
      if (!signal.aborted && live) timer = setTimeout(() => refresh(base), 3600000)
    }
    // Keep an explicit value on each flag. Dropping an empty flag returns the feed instead.
    read<TournamentField>("/api/tournaments?snapshot=1").then(file => {
      if (signal.aborted) return
      if (!Array.isArray(file?.names) || !file.legends || typeof file.legends !== "object") {
        setFailed(true)
        return
      }
      if (file.events?.some(e => e.id)) void refresh(file)
      else setSnapshot({ file, member })
    }, () => {
      if (!signal.aborted) setFailed(true)
    })
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [attempt, member])
  return {
    file: snapshot?.member === member ? snapshot?.file : undefined, failed, status,
    retry() {
      setFailed(false)
      setAttempt(n => n + 1)
    },
  }
}
