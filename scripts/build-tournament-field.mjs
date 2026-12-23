// Usage: node scripts/build-tournament-field.mjs [path/to/riftbound.sqlite]
import { projectEvent } from "../src/core/rift/project.mjs"
import { DatabaseSync } from "node:sqlite"
import { readFileSync, writeFileSync } from "node:fs"

const dbPath = process.argv[2] ?? "../rift_deck_comparison/data/riftbound.sqlite"
const db = new DatabaseSync(dbPath, { readOnly: true })
const bqo = JSON.parse(readFileSync("scripts/replay-data/bqo.json", "utf8"))

const names = []
const index = new Map()
const id = (n) => {
  if (!index.has(n)) index.set(n, names.push(n) - 1)
  return index.get(n)
}
const entries = new Map()
for (const { metadata } of db.prepare("select metadata from entries").iterate()) {
  const entry = JSON.parse(metadata)
  entry.main = []
  entry.otherZones = Object.fromEntries(entry.knownZones.map(zone => [zone, []]))
  entries.set(entry.id, entry)
}
for (const { entry_id, zone, name, quantity } of db.prepare(`
  select entry_id, zone, name, quantity from entry_cards
  order by case when zone in ('main','sideboard') then 0 else 1 end, rowid`).iterate()) {
  const entry = entries.get(entry_id)
  if (!entry.mainEligible) continue
  id(name)
  const section = zone === "main" ? entry.main : entry.otherZones[zone]
  section.push({ name, quantity })
}
const refs = db.prepare("select distinct card_key, source_id from card_image_refs").all()
const sets = Object.fromEntries([...Map.groupBy(refs, r => r.card_key)].map(([key, rows]) =>
  [key, [...new Set(rows.map(r => r.source_id.split("-")[0]))]]))
const grouped = Map.groupBy(entries.values(), row => row.tournamentId)
const events = []
const players = {}
const legends = Object.create(null)
for (const { metadata } of db.prepare("select metadata from tournaments").iterate()) {
  const event = JSON.parse(metadata)
  const projection = projectEvent(event, grouped.get(event.id) ?? [], id, events.length)
  events.push(projection.details)
  Object.assign(players, projection.players)
  for (const { legend, ...list } of projection.lists) {
    ;(legends[legend] ??= { lists: [], bqo: bqo[legend] ?? null }).lists.push(list)
  }
}
for (const [name, b] of Object.entries(bqo)) legends[name] ??= { lists: [], bqo: b }
writeFileSync(".tournament-players.json", JSON.stringify(players), { mode: 0o600 })
const latestEvent = db.prepare(`select max(json_extract(metadata,'$.startAt')) d from tournaments`).get().d
writeFileSync("scripts/replay-data/tournament-field.json", JSON.stringify({ latestEvent, names, legends, events, sets }))
console.log(`tournament-field.json: ${Object.keys(players).length} lists, ${Object.keys(legends).length} legends, latest event ${latestEvent}`)
