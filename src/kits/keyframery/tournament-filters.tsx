"use client"

import { InfoIcon } from "lucide-react"
import { useState } from "react"
import { DOMAINS } from "@/core/decks"
import { keyOf } from "@/core/deck-comparison"
import { labels } from "@/core/labels"
import { dateRange } from "@/core/rift/domain/dates"
import { coverage, type Explorer } from "@/core/tournament-explorer"
import { matchesSelection, matchesWindow, type Filters, type TournamentData, type useTournamentLibrary } from "@/core/tournaments"
import { DomainIcon } from "./cards"
import { ChoiceSelect, EmptyNote, SearchInput, SwitchField } from "./fields"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Card, CardContent, CardDescription, CardTitle } from "./ui/card"
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxItemIndicator, ComboboxLabel, ComboboxList } from "./ui/combobox"
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog"
import { Field, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"

type Library = ReturnType<typeof useTournamentLibrary>
type Props = { explorer: Explorer; data: TournamentData; library: Library }

export function Colours({ values, select, deck = false }: { values: string[]; select: (next: string[]) => void; deck?: boolean }) {
  return <div className="flex flex-wrap items-center gap-2">
    {[...DOMAINS, ...(deck ? [] : ["Colorless", "Unknown"])].map(d => {
      const active = values.includes(d)
      return <Button key={d} size="sm" variant={active ? "primary" : "default"} aria-pressed={active}
        aria-label={`${deck ? "Deck" : "Card"} colour · ${d}`} disabled={deck && !active && values.length >= 2}
        onClick={() => select(active ? values.filter(value => value !== d) : [...values, d])}>
        {d !== "Unknown" && d !== "Colorless" && <DomainIcon domain={d} />}{d}
      </Button>
    })}
  </div>
}

function Identity({ label, all, options, value, select }: {
  label: string; all: string; options: string[]; value: string; select: (name: string) => void
}) {
  return <Combobox value={value || null} onValueChange={next => select(typeof next === "string" ? next : "")}>
    <div className="flex min-w-0 flex-col gap-1">
      <ComboboxLabel>{label}</ComboboxLabel>
      <ComboboxInput placeholder={all} />
    </div>
    <ComboboxContent>
      <ComboboxEmpty>No matches</ComboboxEmpty>
      <ComboboxList>
        <ComboboxItem value="" label={all}>{all}</ComboboxItem>
        {options.map(name => <ComboboxItem key={name} value={name} label={name}>{name}<ComboboxItemIndicator /></ComboboxItem>)}
      </ComboboxList>
    </ComboboxContent>
  </Combobox>
}

function Sample({ explorer, data, library }: Props) {
  const [draft, setDraft] = useState(explorer.filters)
  const patch = (change: Partial<Filters>) => setDraft(current => ({ ...current, ...change }))
  const events = data.events.filter(e => matchesWindow(e, draft))
  const selected = data.events.filter(e => matchesSelection(e, draft)).map(e => e.id)
  const legend = draft.legend || data.all.find(d => d.champion && d.champion === draft.champion)?.legend
  const domains = legend ? library.cards.get(keyOf(legend))?.domains ?? [] : draft.domains
  const unknown = explorer.options.legends.filter(name => !library.cards.get(keyOf(name))?.domains).length
  const invalid = !!draft.to && draft.from > draft.to
  return <Dialog onOpenChange={open => { if (open) setDraft(explorer.filters) }}>
    <DialogTrigger render={<Button />}>{labels.tournamentSample}</DialogTrigger>
    <DialogBackdrop />
    <DialogContent data-tournament-dialog="" className="flex flex-col gap-4">
      <DialogClose variant="icon" />
      <DialogHeader><DialogTitle>Sample settings</DialogTitle></DialogHeader>
      <CardTitle>Deck colours</CardTitle>
      <Colours deck values={domains} select={domains => patch({ domains, legend: "", champion: "" })} />
      <CardDescription>Choose up to two colours. Decks must match both. Changing colours clears the legend and champion.</CardDescription>
      {unknown > 0 && !!draft.domains.length && <EmptyNote>Unknown colours exclude {unknown} legends.</EmptyNote>}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field><FieldLabel>From date</FieldLabel><Input type="date" value={draft.from} max={draft.to || undefined} onValueChange={from => patch({ from, month: "" })} /></Field>
        <Field><FieldLabel>Through date</FieldLabel><Input type="date" value={draft.to} min={draft.from || undefined} onValueChange={to => patch({ to, month: "" })} /></Field>
        <ChoiceSelect label="Minimum players" value={draft.minimum} onValueChange={minimum => patch({ minimum })}
          options={[{ value: "", label: "Any" }, ...[32, 64, 128].map(n => ({ value: String(n), label: n + "+" }))]} />
      </div>
      {invalid && <EmptyNote>Choose an end date on or after the start.</EmptyNote>}
      <div className="flex flex-wrap gap-2">
        {[7, 21, 60].map(days => <Button key={days} size="sm" onClick={() => patch({ ...dateRange(days), month: "" })}>Last {days} days</Button>)}
        <Button size="sm" onClick={() => patch({ from: "", to: "", month: "" })}>All imported dates</Button>
      </div>
      <SwitchField label="Builder-compatible lists only" checked={!!draft.compatible} onCheckedChange={on => patch({ compatible: on ? "yes" : "" })} />
      <div className="flex flex-wrap items-center gap-2">
        <CardTitle>Events · {events.filter(e => selected.includes(e.id)).length} of {events.length}</CardTitle>
        <Button size="sm" onClick={() => patch({ selection: "default", events: [], event: "" })}>All TopDeck events</Button>
        <Button size="sm" onClick={() => patch({ selection: "custom", events: [], event: "" })}>Clear events</Button>
      </div>
      <CardDescription>Riot articles are opt-in. Selections outside the date and attendance filters are kept.</CardDescription>
      <div className="relative flex max-h-64 shrink-0 flex-col gap-3 overflow-y-auto">
        {!events.length && <EmptyNote>No saved events in this range.</EmptyNote>}
        {events.map(e => <SwitchField key={e.id} label={`${e.riot ? "Riot · " : ""}${e.date} · ${e.name} · ${e.size ?? "?"} players`}
          checked={selected.includes(e.id)} onCheckedChange={on => patch({ event: "", selection: "custom",
            events: on ? [...selected, e.id] : selected.filter(id => id !== e.id) })} />)}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button onClick={() => setDraft({ ...draft, from: "", to: "", month: "", minimum: "", compatible: "", events: [], event: "", selection: "default", domains: [] })}>Reset sample settings</Button>
        <DialogClose>Cancel</DialogClose>
        <DialogClose variant="primary" disabled={invalid} onClick={() => explorer.change(draft)}>Apply sample</DialogClose>
      </div>
    </DialogContent>
  </Dialog>
}

export function TournamentFilters(props: Props) {
  const { filters, change, options } = props.explorer
  const custom = filters.selection === "custom"
  return <Card>
    <CardContent className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-7">
      <Identity label={labels.tournamentLegend} options={options.legends} all="All legends" value={filters.legend}
        select={legend => change({ legend, champion: "", domains: [] })} />
      <Identity label={labels.tournamentChampion} options={options.champions} all="All champions" value={filters.champion}
        select={champion => change({ champion, domains: [] })} />
      <ChoiceSelect label={labels.tournamentMonth} value={filters.month}
        options={[{ label: "All months", value: "" }, ...options.months.map(value => ({ value, label: value }))]}
        onValueChange={month => change({ month, event: "", from: "", to: "" })} />
      <ChoiceSelect label={labels.tournamentEvent} value={custom ? "custom" : filters.event}
        options={[{ value: "", label: "All TopDeck" }, ...(custom ? [{ value: "custom", label: filters.events.length + " selected" }] : []),
          ...options.events.map(e => ({ value: e.id, label: e.name, detail: `${e.riot ? "Riot · " : ""}${e.date} · ${e.size ?? "?"} players` }))]}
        onValueChange={event => { if (event !== "custom") change({ event, selection: "default", events: [] }) }} />
      <ChoiceSelect label={labels.tournamentFinish} value={filters.top} onValueChange={top => change({ top })}
        options={[{ value: "", label: "All finishes" }, ...[1, 4, 8, 16, 32, 64].map(n => ({ value: String(n), label: n === 1 ? "Winners" : "Top " + n }))]} />
      <Field><FieldLabel>{labels.tournamentCard}</FieldLabel><SearchInput value={filters.query} onValueChange={query => change({ query })} placeholder="Card name" /></Field>
      <Sample {...props} />
    </CardContent>
  </Card>
}

export function Coverage({ explorer, data, library, compact }: Props & { compact: boolean }) {
  const { filters, sampleSize } = explorer
  const c = coverage(data, filters)
  return <Dialog>
    <DialogTrigger render={<Button size={compact ? "icon" : undefined} aria-label={labels.tournamentCoverage} />}>
      {compact ? <InfoIcon aria-hidden="true" /> : labels.tournamentCoverage}
    </DialogTrigger>
    <DialogBackdrop />
    <DialogContent className="flex flex-col gap-3">
      <DialogClose variant="icon" />
      <DialogHeader className="max-sm:min-h-9"><DialogTitle>Coverage &amp; exclusions</DialogTitle></DialogHeader>
      <Card><CardContent className="flex flex-col gap-3">
      <CardTitle>{sampleSize.toLocaleString("en")} matching {sampleSize === 1 ? "list" : "lists"}</CardTitle>
      <CardDescription>{filters.from || "Earliest saved"} – {filters.to || "Latest saved"} · Europe/Warsaw</CardDescription>
      {sampleSize > 0 && sampleSize < 10 && <EmptyNote>Small sample. A few lists can change these percentages sharply.</EmptyNote>}
      <CardTitle>Source coverage · {c.events} {c.events === 1 ? "event" : "events"}</CardTitle>
      <CardDescription>Before identity, finish and card filters. Saved dates span {data.events.at(-1)?.date} – {data.events[0]?.date}.</CardDescription>
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{c.lists} usable / {c.rows} total</Badge>
        {!!c.rows && <CardDescription>{Math.round(c.lists / c.rows * 100)}% coverage</CardDescription>}
      </div>
      <CardDescription>{Math.max(0, c.rows - c.lists)} missing or unusable lists · {c.incompatible} additional lists unsuitable for the builder</CardDescription>
      {[...c.reasons].map(([key, n]) => <CardDescription key={key}>{key.replaceAll("_", " ")} · {n}</CardDescription>)}
      <CardDescription>Unknown legend · {c.unknownLegend}</CardDescription>
      <CardDescription>Unknown rank · {c.unknownRank}{filters.top ? " excluded" : ""}</CardDescription>
      <CardDescription>Unknown attendance · {c.unknownSize} events excluded by minimum size</CardDescription>
      <CardDescription>Latest listed deck · {data.all[0]?.event.date}</CardDescription>
      <CardDescription>{library.status}</CardDescription>
      <CardDescription>Imports run on a schedule. Reloading only reads saved results.</CardDescription>
      <CardDescription>Data from TopDeck.gg and selected Riot articles. This fan project uses Riot Games assets under its Legal Jibber Jabber policy. Riot Games does not endorse or sponsor it.</CardDescription>
      </CardContent></Card>
    </DialogContent>
  </Dialog>
}
