"use client"

/* The desk deck builder (desktop only): the deck on a playmat on a wooden table, the binder of every card at its left,
   a notepad of the deck's numbers at its right. Two ways the desk is set out:
   - looking at the deck: the deck spread out on the mat, the binder closed at the edge of the table;
   - building: the binder brought over and opened, the deck scooped up into piles beside it to make room, the mat and
     notepad pushed along. Shares the flat builder's state (core/decks useDeckDraft); only how it's shown and handled is
     its own. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { BROWSE, DOMAINS, baseName, type DeckDraft, type DeckZone, type DraftLine } from "@/core/decks"
import { deckStats } from "@/core/deck-stats"
import type { Card } from "@/core/cards"
import { DOMAIN_ICONS } from "../cards"
import { HeldCardMesh, TokenMesh } from "./bits"
import { BINDER_TOP, Binder, COVER, type BinderTab } from "./binder"
import { CARD, MAT, PILES, pileLayout, spreadLayout, wobble, type Placed } from "./layout"
import { Die, NOTEPAD, Notepad, POSTIT_SIZE, PostIt, type Hit } from "./notes"
import { INK, ring, stroke, write } from "./paper"
import { DeskCanvas, MAT_TOP, Mat, PileBody, SleevedCard, type Framing, type Spot } from "./scene"
import { artUrl, texture } from "./shaders"

export type Mode = "view" | "build"

/** Where everything lies for each way the desk is set out, in mm on the table, and what the camera takes in. */
const SET = {
  view: {
    mat: { x: 0, y: 0 },
    binder: { x: -480, y: -8 },
    notepad: { x: 396, y: 24, rot: 0.05 },
    framing: { x: -40, y: 0, w: 1060, h: 540 },
  },
  build: {
    mat: { x: 296, y: -10 },
    binder: { x: -262, y: 8 },
    notepad: { x: 392, y: 4, rot: -0.07 },
    framing: { x: -20, y: -12, w: 1020, h: 610 },
  },
} satisfies Record<Mode, { mat: { x: number; y: number }; binder: { x: number; y: number }; notepad: { x: number; y: number; rot: number }; framing: Framing }>

/** The binder's index tabs: the build's steps, on plastic dividers of the usual colours. */
const TAB_COLOURS = ["#e7c24a", "#e58a3d", "#4f8fd6", "#7cb860", "#c46bb4"]
const TABS: BinderTab[] = BROWSE.map((b, i) => ({ value: b.value, label: b.label, colour: TAB_COLOURS[i] }))
const ZONE_OF: Record<string, DeckZone> = { legend: "legend", champion: "champion", cards: "main", rune: "rune", battlefield: "battlefield" }

/** A domain's colour, as its symbol prints it, for dice and tokens. */
const DOMAIN_RGB: Record<string, [number, number, number]> = {
  Fury: [0.87, 0.09, 0.13],
  Calm: [0.28, 0.55, 0.22],
  Mind: [0.06, 0.44, 0.65],
  Body: [0.91, 0.46, 0],
  Chaos: [0.42, 0.25, 0.58],
  Order: [0.82, 0.71, 0],
}

const zoneName: Record<DeckZone, string> = { legend: "legend", champion: "chosen champion", main: "main deck", side: "sideboard", rune: "runes", battlefield: "battlefields" }

/** A card's copies in a zone. */
const copiesIn = (lines: DraftLine[], card: Card, zone: DeckZone) =>
  lines.filter((l) => l.zone === zone && baseName(l.card.name) === baseName(card.name)).reduce((n, l) => n + l.quantity, 0)

/** The post-it a card's click sticks down beside it: what it is, how many are in, and its pen-written actions. */
type Note = { key: string; card: Card; zone: DeckZone; at: Spot; leaving?: boolean }

/** The binder's open page, kept by the page round the desk so its toolbar can turn pages too. */
export type BinderPage = { page: number; pages: number; onPage: (page: number) => void }

export function DeskBoard({
  draft,
  mode,
  onMode,
  search,
  binder,
}: {
  draft: DeckDraft
  mode: Mode
  onMode: (mode: Mode) => void
  search: { focus: () => void }
  binder: BinderPage
}) {
  const set = SET[mode]
  const zone = ZONE_OF[draft.browse]
  const { page, pages, onPage } = binder

  // Where every copy lies: spread on the mat, or scooped into piles beside the binder.
  const placed = useMemo(() => {
    if (mode === "build") return pileLayout(draft.lines, { x: set.mat.x - MAT.w / 2 + 52, y: set.mat.y })
    return spreadLayout(draft.lines).cards.map((c) => ({ ...c, x: c.x + set.mat.x, y: c.y + set.mat.y }))
  }, [draft.lines, mode, set.mat.x, set.mat.y])

  // A card picked from the binder comes from its pocket; one taken out goes back into the binder.
  // `before`: the copies already on the table when it was picked, so only the new one flies in from the pocket.
  const [arrival, setArrival] = useState<{ prefix: string; at: Spot; before: Set<string> } | null>(null)
  const prev = useRef<Map<string, Placed>>(new Map())
  const [leaving, setLeaving] = useState<Placed[]>([])
  useEffect(() => {
    const now = new Set(placed.map((p) => p.key))
    const gone = [...prev.current.values()].filter((p) => !now.has(p.key))
    prev.current = new Map(placed.map((p) => [p.key, p]))
    if (!gone.length) return
    setLeaving((l) => [...l.filter((g) => !now.has(g.key)), ...gone])
    const t = setTimeout(() => setLeaving((l) => l.filter((g) => !gone.includes(g))), 900)
    return () => clearTimeout(t)
  }, [placed])
  // Into the binder: under its top page, where it disappears as it lands.
  const binderSpot: Spot = { x: set.binder.x, y: set.binder.y, z: BINDER_TOP - 3, rot: 0 }

  const [note, setNote] = useState<Note | null>(null)
  const closeNote = () => setNote((n) => (n ? { ...n, leaving: true } : n))
  const [held, setHeld] = useState<{ card: Card; at: { x: number; y: number; z: number } } | null>(null)
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  // Reading the notepad: leaning in over it, the pad and its dice filling the picture, straight down at it.
  const readFraming = useMemo(() => ({ x: set.notepad.x, y: set.notepad.y - 4, w: NOTEPAD.w + 30, h: NOTEPAD.h + 26, tilt: 2 }), [set.notepad.x, set.notepad.y])

  const pick = (card: Card, at: Spot, to: DeckZone = zone) => {
    if (draft.room(card, to) === 0) {
      setNote({ key: `full:${card._id}`, card, zone: to, at })
      return
    }
    setArrival({ prefix: `${to}:${baseName(card.name)}:`, at, before: new Set(placed.map((p) => p.key)) })
    draft.add(card, to)
  }

  // The deck's order in each zone: a scoop or a deal goes card by card, a few ms apart, as by hand.
  const order = new Map(placed.map((p, i) => [p.key, i]))
  const [stagger, setStagger] = useState(false)
  const [lastMode, setLastMode] = useState(mode)
  if (lastMode !== mode) {
    setLastMode(mode)
    setStagger(true)
  }
  useEffect(() => {
    if (!stagger) return
    const t = setTimeout(() => setStagger(false), 1600)
    return () => clearTimeout(t)
  }, [stagger])

  const tops = useMemo(() => {
    // The top copy of each pile: what a click on a pile picks.
    const top = new Map<string, Placed>()
    for (const p of placed) if (!top.has(p.zone) || top.get(p.zone)!.z <= p.z) top.set(p.zone, p)
    return new Set([...top.values()].map((p) => p.key))
  }, [placed])

  const onCard = (p: Placed, at: Spot) => {
    if (mode === "build" && !tops.has(p.key)) return
    setNote({ key: p.key, card: p.card, zone: p.zone, at })
  }

  // Escape puts down whatever's in hand and peels off a note; the arrow keys turn the binder's pages.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, [role=dialog]")) return
      if (e.key === "Escape") (closeNote(), setReading(false), setHeld(null))
      if (mode === "build" && (e.key === "ArrowRight" || e.key === "PageDown")) onPage(Math.min(pages - 1, page + 1))
      if (mode === "build" && (e.key === "ArrowLeft" || e.key === "PageUp")) onPage(Math.max(0, page - 1))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [mode, page, pages, onPage])

  const stats = useNotes(draft)
  const domainsOfRunes = useMemo(() => runeDice(draft.lines), [draft.lines])
  const avgCost = Math.max(1, Math.min(6, Math.round(stats.main.averageEnergy || 1)))

  return (
    <DeskCanvas framing={reading ? readFraming : set.framing} label={`${draft.title}: ${mode === "build" ? "building, the binder open beside the deck" : "the deck laid out on the table"}`} onMissed={() => (closeNote(), setReading(false))}>
      <Mat x={set.mat.x} y={set.mat.y} />
      <Binder
        x={set.binder.x}
        y={set.binder.y}
        open={mode === "build"}
        cards={draft.results}
        page={page}
        pages={pages}
        tabs={TABS}
        tab={draft.browse}
        onTab={(v) => draft.setBrowse(v as typeof draft.browse)}
        onPage={onPage}
        onPick={(card, at) => pick(card, at)}
        onInspect={(card, at) => setHeld(card && at ? { card, at } : null)}
        onOpen={() => onMode("build")}
      />
      {mode === "build" && (
        <>
          <SearchNote x={set.binder.x - 72} y={set.binder.y - COVER.h / 2 - 70} draft={draft} onFocus={search.focus} />
          <DomainTokens x={set.binder.x + 6} y={set.binder.y - COVER.h / 2 - 34} draft={draft} />
        </>
      )}
      {mode === "build" &&
        Object.entries(Map.groupBy(placed, (p) => (p.zone === "champion" ? "champion" : p.zone))).map(([z, cards]) => (
          <PileBody
            key={z}
            x={set.mat.x - MAT.w / 2 + 52 + PILES[z as keyof typeof PILES].x}
            y={set.mat.y + PILES[z as keyof typeof PILES].y}
            n={cards.length}
            landscape={cards[0].landscape}
          />
        ))}
      {placed.map((p) => {
        // A copy new on the table: from the pocket it was picked from, if it was.
        const from = arrival && !arrival.before.has(p.key) && p.key.startsWith(arrival.prefix) ? arrival.at : undefined
        const onMat = mode === "view"
        return (
          <SleevedCard
            key={p.key}
            item={p}
            from={from}
            spot={{ x: p.x, y: p.y, z: p.z + MAT_TOP, rot: p.rot }}
            delay={stagger ? (mode === "build" ? order.get(p.key)! * 9 : order.get(p.key)! * 11) : 0}
            focused={focusKey === p.key}
            onClick={(e) => (e.stopPropagation(), onCard(p, { x: p.x, y: p.y, z: p.z + MAT_TOP, rot: p.rot }))}
            onHold={(on) => setHeld(on ? { card: p.card, at: { x: p.x, y: p.y, z: p.z + MAT_TOP } } : null)}
            hoverable={onMat || tops.has(p.key)}
          />
        )
      })}
      {leaving.map((p) => (
        <SleevedCard key={`gone:${p.key}`} item={p} spot={binderSpot} from={{ x: p.x, y: p.y, z: p.z + MAT_TOP, rot: p.rot }} />
      ))}
      <Notepad x={set.notepad.x} y={set.notepad.y} z={mode === "build" ? MAT_TOP : 0.2} rot={set.notepad.rot} paint={stats.paint} reading={reading} onRead={setReading}>
        {domainsOfRunes.map((d, i) => (
          <Die key={`${d.domain}${d.n}`} x={-46 + i * 22} y={-76 + (i % 2) * 6} z={3.2} value={d.value} colour={DOMAIN_RGB[d.domain] ?? [0.85, 0.85, 0.82]} seed={`${d.domain}${d.n}`} />
        ))}
        <Die x={50} y={-80} z={3.2} value={avgCost} colour={[0.93, 0.92, 0.88]} seed="avg" pipColour={[0.08, 0.08, 0.1]} />
      </Notepad>
      {note && <CardNote note={note} draft={draft} onClose={closeNote} onGone={() => setNote((n) => (n?.leaving ? null : n))} onFocusCard={setFocusKey} />}
      {held && <HeldCard card={held.card} from={held.at} />}
    </DeskCanvas>
  )
}

/** Runes as dice: each rune colour's count on dice of its colour, a six on each die until the last. */
function runeDice(lines: DraftLine[]) {
  const counts = new Map<string, number>()
  for (const l of lines) if (l.zone === "rune") for (const d of l.card.domains ?? ["Colorless"]) counts.set(d, (counts.get(d) ?? 0) + l.quantity)
  return [...counts]
    .sort(([a], [b]) => DOMAINS.indexOf(a as never) - DOMAINS.indexOf(b as never))
    .flatMap(([domain, count]) => Array.from({ length: Math.ceil(count / 6) }, (_, n) => ({ domain, n, value: Math.min(6, count - n * 6) })))
    .slice(0, 5)
}

/** The deck's numbers written on the notepad: each zone against what it holds, the energy curve as hand-drawn bars,
    the type and colour mix, and what's still wrong in red. */
function useNotes(draft: DeckDraft) {
  const lines = draft.lines
  const main = useMemo(() => deckStats(lines.filter((l) => l.zone === "main" || l.zone === "champion")), [lines])
  const count = (zone: DeckZone) => lines.filter((l) => l.zone === zone).reduce((n, l) => n + l.quantity, 0)
  const legend = lines.find((l) => l.zone === "legend")?.card
  const champion = lines.find((l) => l.zone === "champion")?.card
  const counts = [
    { label: "Main deck", n: count("main") + count("champion"), of: 40 },
    { label: "Runes", n: count("rune"), of: 12 },
    { label: "Battlefields", n: count("battlefield"), of: 3 },
    { label: "Sideboard", n: count("side"), of: 10, upTo: true },
  ]
  const issues = draft.issues
  const title = draft.title
  const countsKey = JSON.stringify(counts)
  const problemsKey = issues.problems.join("|")
  const paint = useCallback(
    (ctx: CanvasRenderingContext2D) => {
      let y = 17
      write(ctx, title.length > 26 ? title.slice(0, 25) + "…" : title, 21, y, { size: 7.5, weight: 700 })
      y += 9
      write(ctx, `Legend: ${legend ? baseName(legend.name) : "—"}`, 21, y, { size: 4.6 })
      y += 6
      write(ctx, `Champion: ${champion ? baseName(champion.name) : "—"}`, 21, y, { size: 4.6 })
      y += 9
      for (const c of counts) {
        const done = c.upTo ? c.n <= c.of : c.n === c.of
        const end = write(ctx, `${c.label}`, 21, y, { size: 4.8 })
        write(ctx, `${c.n}/${c.of}`, Math.max(end + 3, 66), y, { size: 4.8, weight: 700, ink: done ? INK.blue : INK.red })
        if (done && c.n > 0) stroke(ctx, 84, y - 1.6, 86, y, { width: 0.5, seed: c.label }), stroke(ctx, 86, y, 90, y - 4, { width: 0.5, seed: c.label + "t" })
        y += 6.4
      }
      // The energy curve: a bar a column, its count over it.
      y += 5
      write(ctx, "Energy curve", 21, y, { size: 4.8, weight: 700 })
      write(ctx, `avg ${main.averageEnergy.toFixed(1)}`, 96, y, { size: 4.4, ink: INK.pencil })
      const base = y + 32
      const top = Math.max(1, ...main.energy.map((e) => CARD_TYPES_SUM(e)))
      main.energy.forEach((e, i) => {
        const n = CARD_TYPES_SUM(e)
        const x = 24 + i * 14.5
        const h = (n / top) * 24
        if (n > 0) {
          ctx.save()
          ctx.fillStyle = INK.blue
          ctx.globalAlpha = 0.18
          ctx.fillRect(x, base - h, 9, h)
          ctx.restore()
          stroke(ctx, x, base, x, base - h, { seed: `b${i}` })
          stroke(ctx, x, base - h, x + 9, base - h, { seed: `t${i}` })
          stroke(ctx, x + 9, base - h, x + 9, base, { seed: `r${i}` })
          write(ctx, `${n}`, x + 2.4, base - h - 1.6, { size: 4 })
        }
        write(ctx, e.cost, x + 2.2, base + 5, { size: 3.8, ink: INK.pencil })
      })
      stroke(ctx, 22, base, 140, base, { seed: "axis", width: 0.3 })
      y = base + 13
      // The mix: types, then colours.
      const types = main.types.filter((t) => t.copies > 0).map((t) => `${t.copies} ${t.type === "Gear" ? "gear" : t.type.toLowerCase() + "s"}`)
      if (types.length) write(ctx, types.join(" · "), 21, y, { size: 4.6 }), (y += 6.4)
      const colours = main.domains.map((d) => `${d.domain} ${d.copies}`)
      if (colours.length) write(ctx, colours.join(" · "), 21, y, { size: 4.6 }), (y += 6.4)
      // What's wrong, in red pen.
      if (issues.problems.length) {
        y += 2
        for (const issue of issues.problems.slice(0, 3)) {
          write(ctx, `! ${issue.length > 44 ? issue.slice(0, 43) + "…" : issue}`, 21, y, { size: 4, ink: INK.red })
          y += 5.4
        }
      } else if (lines.length) {
        write(ctx, "Ready to play", 21, y + 3, { size: 5.4, weight: 700, ink: INK.green })
        ring(ctx, 40, y + 1.2, 22, 4.6, { ink: INK.green, seed: "ready" })
      }
      // Under the dice: what they count.
      write(ctx, "runes", 24, NOTEPAD.h - 8, { size: 4, ink: INK.pencil })
      write(ctx, "avg cost", 112, NOTEPAD.h - 8, { size: 4, ink: INK.pencil })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- redrawn when what it writes changes
    [title, legend?._id, champion?._id, countsKey, main, problemsKey, lines.length]
  )
  return { paint, main }
}
const CARD_TYPES_SUM = (e: Record<string, unknown>) => ["Unit", "Spell", "Gear"].reduce((n, t) => n + (Number(e[t]) || 0), 0)

/** The search post-it stuck below the binder: what's been typed, in pen, and the card types to circle. Typing anywhere
    writes on it (desk-page.tsx). */
function SearchNote({ x, y, draft, onFocus }: { x: number; y: number; draft: DeckDraft; onFocus: () => void }) {
  const { query, type } = draft.filters
  const cards = draft.browse === "cards"
  const paint = useCallback(
    (ctx: CanvasRenderingContext2D) => {
      write(ctx, "Find:", 6, 13, { size: 5.4, weight: 700 })
      if (query) write(ctx, query.length > 18 ? "…" + query.slice(-17) : query, 6, 24, { size: 7 })
      else write(ctx, "just start typing", 6, 23, { size: 5, ink: INK.pencil })
      stroke(ctx, 6, 27, 70, 27.6, { width: 0.25, ink: INK.pencil, seed: "line" })
      if (cards)
        ["Unit", "Spell", "Gear"].forEach((t, i) => {
          const x0 = 6 + i * 23
          write(ctx, t === "Gear" ? "gear" : t.toLowerCase() + "s", x0, 42, { size: 5 })
          if (type === t) ring(ctx, x0 + 8, 40.4, 11, 5, { seed: t })
        })
      if (query || draft.filters.domains.length || type) write(ctx, "clear", 52, 66, { size: 4.6, ink: INK.red })
      write(ctx, `${draft.results.length} card${draft.results.length === 1 ? "" : "s"}`, 6, 66, { size: 4.4, ink: INK.pencil })
    },
    [query, type, cards, draft.filters.domains.length, draft.results.length]
  )
  const hits: Hit[] = [
    { x: 0, y: 0, w: 76, h: 30, onClick: onFocus },
    ...(cards ? ["Unit", "Spell", "Gear"].map((t, i) => ({ x: 4 + i * 23, y: 34, w: 22, h: 11, onClick: () => draft.setFilters({ type: draft.filters.type === t ? "" : t }) })) : []),
    { x: 48, y: 58, w: 26, h: 12, onClick: () => draft.setFilters({ query: "", domains: [], type: "" }) },
  ]
  return <PostIt x={x} y={y} z={0.5} seed="search" paint={paint} hits={hits} />
}

/** The colours to filter the binder by, as tokens on the table: a token in play stands proud and bright, the rest lie
    dull. Once a legend leads the deck, only its colours are on offer. */
function DomainTokens({ x, y, draft }: { x: number; y: number; draft: DeckDraft }) {
  return (
    <>
      {draft.domainChoices.map((d, i) => (
        <Token key={d} x={x + i * 25} y={y + wobble(d, 1) * 2} domain={d} on={draft.filters.domains.includes(d)} onClick={() => {
          const on = draft.filters.domains.includes(d)
          draft.setFilters({ domains: on ? draft.filters.domains.filter((x) => x !== d) : [...draft.filters.domains, d] })
        }} />
      ))}
    </>
  )
}

function Token({ x, y, domain, on, onClick }: { x: number; y: number; domain: string; on: boolean; onClick: () => void }) {
  const icon = useMemo(() => texture(DOMAIN_ICONS[domain].src, false), [domain])
  return <TokenMesh x={x} y={y} icon={icon} on={on} label={domain} onClick={onClick} />
}


/** A card's post-it: its name, how many are in, and pen-written actions (one more, one less, to the sideboard). */
function CardNote({ note, draft, onClose, onGone, onFocusCard }: { note: Note; draft: DeckDraft; onClose: () => void; onGone: () => void; onFocusCard: (key: string | null) => void }) {
  const { card, zone } = note
  const full = note.key.startsWith("full:")
  const n = copiesIn(draft.lines, card, zone)
  const room = draft.room(card, zone)
  const swap = zone === "main" ? "side" : zone === "side" ? "main" : null
  useEffect(() => {
    onFocusCard(full ? null : note.key)
    return () => onFocusCard(null)
  }, [note.key, full, onFocusCard])
  const actions = full
    ? []
    : [
        ...(room > 0 && (zone === "main" || zone === "side" || zone === "rune") ? [{ label: "+ one more", run: () => draft.add(card, zone) }] : []),
        { label: n > 1 ? "− one less" : "− take it out", run: () => draft.removeOne(draft.lines.findLast((l) => l.zone === zone && baseName(l.card.name) === baseName(card.name))!) },
        ...(swap && draft.room(card, swap) >= 0 ? [{ label: swap === "side" ? "→ to sideboard" : "→ to main deck", run: () => moveCopy(draft, card, zone, swap) }] : []),
      ]
  // The card's name, wrapped at about 16 letters a row; the actions' hits sit under however many rows it takes.
  const nameRows = baseName(card.name)
    .split(" ")
    .reduce<string[]>((rows, w) => {
      const last = rows.at(-1)
      if (last !== undefined && (last + " " + w).length <= 16) rows[rows.length - 1] = last + " " + w
      else rows.push(w)
      return rows
    }, [])
  const actionsKey = actions.map((a) => a.label).join()
  const paint = useCallback(
    (ctx: CanvasRenderingContext2D) => {
      nameRows.forEach((row, i) => write(ctx, row, 6, 13 + i * 6.6, { size: 5.6, weight: 700 }))
      const y = 13 + (nameRows.length - 1) * 6.6 + 7.5
      if (full) {
        write(ctx, zone === "legend" || zone === "champion" ? "already chosen" : `no more room`, 6, y, { size: 5, ink: INK.red })
        write(ctx, zone === "main" || zone === "side" ? "3 copies at most" : zone === "rune" ? "12 runes at most" : zone === "battlefield" ? "3 battlefields" : "", 6, y + 7, { size: 4.6, ink: INK.pencil })
      } else {
        write(ctx, `${n} in the ${zoneName[zone]}`, 6, y, { size: 4.8, ink: INK.pencil })
        actions.forEach((a, i) => write(ctx, a.label, 6, y + 11 + i * 8.5, { size: 5.2 }))
      }
      write(ctx, "×", 68, 9, { size: 6, ink: INK.pencil })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- redrawn when its words change
    [card._id, zone, n, full, actionsKey]
  )
  const first = 13 + (nameRows.length - 1) * 6.6 + 7.5 + 11
  const hits: Hit[] = [
    { x: 62, y: 0, w: 14, h: 14, onClick: onClose },
    ...actions.map((a, i) => ({ x: 3, y: first + i * 8.5 - 6, w: 60, h: 8, onClick: a.run })),
  ]
  // Stuck down beside the card, on the side with more room, a little above it.
  const x = note.at.x + (note.at.x > 0 ? -1 : 1) * (CARD.w / 2 + POSTIT_SIZE / 2 + 3)
  return <PostIt x={x} y={note.at.y + 6} z={note.at.z + 4} seed={note.key} paint={paint} hits={hits} leaving={note.leaving} onGone={onGone} />
}

/** One copy of a card moved between the main deck and sideboard, keeping its status. */
function moveCopy(draft: DeckDraft, card: Card, from: DeckZone, to: DeckZone) {
  if (draft.room(card, to) === 0 && to === "main") return
  const line = draft.lines.findLast((l) => l.zone === from && baseName(l.card.name) === baseName(card.name))
  if (!line) return
  draft.removeOne(line)
  draft.add(card, to)
}

/** A card taken out to look at: lifted off the table up to the camera, read, and put back on release. */
function HeldCard({ card, from }: { card: Card; from: { x: number; y: number; z: number } }) {
  return <HeldCardMesh map={texture(artUrl(card.imageUrl, 640), false, card.imageUrl)} landscape={card.type === "Battlefield"} from={from} />
}

