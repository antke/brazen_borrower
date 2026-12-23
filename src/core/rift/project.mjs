import { createHash } from "node:crypto"

const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 20)

// Allow-list the public fields. The name lookup is stored separately behind authentication.
export function projectEvent(event, entries, indexCard, eventIndex = 0) {
  const players = new Map()
  const lists = []
  const details = {
    id: hash(event.id), riot: event.id.startsWith("riot:"), name: event.name.trim(), start: event.startAt,
    size: event.fieldSize, sourceRows: event.sourceRows, exclusions: event.exclusions,
    unknownLegend: entries.filter(e => !e.legend).length, unknownRank: entries.filter(e => e.rank === null).length,
  }
  for (const entry of entries) {
    if (!entry.mainEligible || !entry.legend) continue
    const legend = entry.legend.name
    const champion = entry.chosenChampion?.name ?? null
    const { rank, record, otherZones } = entry
    const sections = [entry.main, otherZones.sideboard, otherZones.runes, otherZones.battlefields]
    const cards = sections.map(zone => (zone ?? []).map(c => [c.name, c.quantity]).sort())
    const base = [event.id, rank, legend, champion, cards]
    let key = hash(base)
    if (players.has(key)) key = hash([...base, entry.id])
    players.set(key, entry.playerName)
    const [main, side, runes, battlefields] = sections.map(zone => (zone ?? []).map(c => [indexCard(c.name), c.quantity]))
    lists.push({ legend, main, side, tournament: {
      key, event: eventIndex, rank, champion, runes, battlefields, record,
      known: Object.keys(otherZones), warnings: entry.warnings,
    } })
  }
  return { details, lists, players: Object.fromEntries(players) }
}
