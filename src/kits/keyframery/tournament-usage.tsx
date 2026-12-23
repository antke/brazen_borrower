"use client"

import { BanIcon, FunnelIcon, HistoryIcon, InfoIcon, ListFilterIcon, ShapesIcon } from "lucide-react"
import { useState } from "react"
import { labels } from "@/core/labels"
import type { Usage } from "@/core/rift/domain/aggregate"
import { cardHistory } from "@/core/rift/domain/card-history"
import { LOW_SAMPLE_DECKS, type CardImpact } from "@/core/rift/domain/card-impact"
import { cardReleaseDate, setReleases } from "@/core/rift/domain/set-releases"
import { reported, type Explorer } from "@/core/tournament-explorer"
import { zones, type TournamentData, type useTournamentLibrary, type Zone } from "@/core/tournaments"
import { CardArt, CardName, CardTile, isLandscape } from "./cards"
import { ChoiceSelect, EmptyNote, SearchInput, Tip } from "./fields"
import { DeckLayout } from "./decks"
import { Colours } from "./tournament-filters"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { CardDescription, CardTitle } from "./ui/card"
import { Chart } from "./ui/chart"
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog"
import { Field, FieldLabel } from "./ui/field"
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "./ui/item"
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from "./ui/popover"
import { SegmentedControl, SegmentedControlItem } from "./ui/segmented-control"

type Props = { explorer: Explorer; library: ReturnType<typeof useTournamentLibrary>; data: TournamentData; showDecks: () => void }
const rate = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 })
const percent = (n: number | null) => n === null ? "—" : rate.format(n)
const points = (n: number | null) => n === null ? "No baseline" : `${n > 0 ? "+" : ""}${(100 * n).toFixed(1)} pp`
const distribution = (histogram: Record<number, number>) =>
  Object.entries(histogram).map(([quantity, count]) => `${quantity}× in ${count}`).join(" · ")

function Performance({ result, quantity, detailed = false }: { result?: CardImpact; quantity: number | null; detailed?: boolean }) {
  if (!result) return <ItemDescription>No recorded results with this card</ItemDescription>
  const { included, copies, delta } = result
  const baseline = copies[0].rate
  return <div className="flex flex-col gap-2">
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant={delta === null ? "outline" : "default"}>{points(delta)}</Badge>
      <ItemDescription>{percent(included.rate)} with · {percent(baseline)} without</ItemDescription>
    </div>
    {!detailed && <div className="flex flex-wrap gap-1">
      {copies.map((bucket, n) => bucket.decks > 0 && <Badge key={n} variant={quantity === n ? "default" : "outline"}>
        {n}{n === 3 ? "+" : ""}× · {percent(bucket.rate)} · {bucket.decks} decks{bucket.decks < LOW_SAMPLE_DECKS ? " *" : ""}
      </Badge>)}
    </div>}
    {detailed && <>
      <CardDescription>Win rate pools wins over wins, losses and draws. Differences are percentage points against zero copies. Results reflect the decks and players in this sample, and do not establish cause.</CardDescription>
      <CardDescription>{included.wins} wins in {included.games} matches across {included.decks} decks with this card. * Fewer than {LOW_SAMPLE_DECKS} decks.</CardDescription>
      {copies.map((bucket, n) => <CardDescription key={n}>{n}{n === 3 ? "+" : ""}× · {bucket.decks} decks{bucket.decks && bucket.decks < LOW_SAMPLE_DECKS ? " *" : ""} · {bucket.wins}/{bucket.games} wins · {percent(bucket.rate)}
        {n > 0 && baseline !== null && bucket.rate !== null ? " · " + points(bucket.rate - baseline) : ""}</CardDescription>)}
    </>}
  </div>
}

function History({ data, zone, row, sets }: { data: TournamentData; zone: Zone; row: Usage; sets: string[] }) {
  const available = cardReleaseDate(sets)
  const history = cardHistory(data.events, data.all.filter(d => !d.event.riot).map(d => d.source), row.cardKey, zones[zone], available)
  if (!history.total) return <EmptyNote>No historical data for this section.</EmptyNote>
  const weeks = history.timeline.map(week => {
    const start = Date.parse(week.date)
    const release = setReleases.find(set => Date.parse(set.date) >= start && Date.parse(set.date) < start + 7 * 86400000)
    return { ...week, label: week.date.slice(5) + (release ? " · " + release.shortLabel : ""), release,
      inclusion: week.fraction === null ? undefined : +(100 * week.fraction).toFixed(1) }
  })
  return <>
    <CardTitle>Weekly inclusion · all saved TopDeck events</CardTitle>
    <CardDescription>Independent of sample filters · {history.events} events{available && " · available from " + available}</CardDescription>
    <div className="flex flex-wrap gap-2">
      <Badge>Played {history.included}/{history.total} · {percent(history.included / history.total)}</Badge>
      <Badge variant="outline">Absent {history.notIncluded} · {percent(history.notIncluded / history.total)}</Badge>
      <Badge variant="secondary">{history.averageCopies?.toFixed(2) ?? "—"} copies when played</Badge>
    </div>
    <CardDescription>{distribution(history.histogram)}</CardDescription>
    <Chart className="shrink-0" aria-label="Weekly inclusion percentage" data={weeks} categoryKey="label" config={{ inclusion: { label: "Inclusion (%)", color: "var(--chart-spell)" } }} />
    <div className="flex max-h-56 shrink-0 flex-col gap-2 overflow-y-auto">
      {weeks.map(w => <div key={w.date} className="flex flex-wrap items-center gap-2">
        <CardDescription>{w.date} · {w.total ? `${percent(w.fraction)} · ${w.included}/${w.total} decks · ${w.events} events` : "No data"}</CardDescription>
        {w.release && <Badge variant="outline">{w.release.label} · {w.release.date}</Badge>}
      </div>)}
    </div>
  </>
}

function Analysis({ row, explorer, data, library, quantity }: Omit<Props, "showDecks"> & { row: Usage; quantity: number | null }) {
  const [open, setOpen] = useState(false)
  const { zone, usage } = explorer
  return <Dialog open={open} onOpenChange={setOpen}>
    <Tip label="History and performance">
      <DialogTrigger render={<Button size="icon-sm" aria-label={labels.tournamentHistory(row.name)} />}><HistoryIcon aria-hidden="true" /></DialogTrigger>
    </Tip>
    <DialogBackdrop />
    <DialogContent data-tournament-dialog="" className="flex flex-col gap-4">
      <DialogClose variant="icon" />
      <DialogHeader><DialogTitle>{row.name} · {zone === "main" ? "Main deck" : zone === "side" ? "Sideboard" : "Battlefields"}</DialogTitle></DialogHeader>
      {open && <>
        <CardTitle>Current sample · {row.included}/{row.total} lists</CardTitle>
        <CardDescription>{row.averageCopiesAcrossAll.toFixed(2)} copies per list · {row.averageCopiesWhenIncluded.toFixed(2)} when played</CardDescription>
        <Chart className="shrink-0" aria-label="Decks by number of copies" data={Object.entries(row.histogram).map(([copies, decks]) => ({ copies: copies + "×", decks }))}
          categoryKey="copies" config={{ decks: { label: "Decks", color: "var(--chart-unit)" } }} />
        <Performance detailed result={usage.performance.get(row.cardKey)} quantity={quantity} />
        <History data={data} row={row} zone={zone} sets={library.sets.get(row.cardKey) ?? []} />
      </>}
    </DialogContent>
  </Dialog>
}

function UsageFigures({ row, quantity }: { row: Usage; quantity: number | null }) {
  const { name, included, histogram } = row
  const distribution = (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="icon-sm" aria-label={labels.tournamentCopies(name)} title="Copy distribution" />}>
        <InfoIcon aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent className="flex flex-col gap-2">
        <PopoverTitle>Copy distribution · {name}</PopoverTitle>
        <PopoverDescription>{included}/{row.total} lists · {row.averageCopiesAcrossAll.toFixed(2)} copies per deck · {row.averageCopiesWhenIncluded.toFixed(2)} when played</PopoverDescription>
        {Object.entries(histogram).map(([n, count]) => <Badge key={n} variant={Number(n) === quantity ? "default" : "outline"}>
          {n}× · {count} decks · {percent(count / row.total)}
        </Badge>)}
      </PopoverContent>
    </Popover>
  )
  return <dl data-usage-figures="" className="grid w-full max-w-40 grid-cols-2">
    <div>
      <dt>Included</dt>
      <dd>{percent(row.inclusionFraction)}</dd>
    </div>
    <div>
      <dt>Avg.<span className="sr-only"> copies when included</span>{distribution}</dt>
      <dd>{row.averageCopiesWhenIncluded.toFixed(1)}</dd>
    </div>
  </dl>
}

function UsageRow({ explorer, row, library, data, showDecks }: Props & { row: Usage }) {
  const { selected, zone, usage, state, browse, filters } = explorer
  const { name, cardKey: key, included } = row
  const card = library.cards.get(key)
  const quantity = selected && reported(selected, zone) ? selected[zone].get(key) ?? 0 : null
  const includedOnly = state.include === key
  const excluded = state.exclude.includes(key)
  const others = state.exclude.filter(k => k !== key)
  const required = filters.required.some(filter => filter.key === key && filter.zone === zone)
  const canRequire = required || included !== explorer.sampleSize
  const figures = <UsageFigures row={row} quantity={quantity} />
  const comparison = selected && <Badge variant={quantity ? "default" : "secondary"}>{quantity === null ? "Unreported" : `Selected ${quantity}×`}</Badge>
  const impact = state.impact !== "off" && <div className="w-full">
    <Performance result={usage.performance.get(key)} quantity={quantity} />
  </div>
  const actions = <div className="flex shrink-0 items-center justify-center gap-1">
    <Tip label={includedOnly ? "Clear this deck filter" : "View decks without changing the sample"}>
      <Button size="icon-sm" aria-label={labels.tournamentWith(name)} aria-pressed={includedOnly} variant={includedOnly ? "primary" : "default"}
        onClick={() => { browse(includedOnly ? "" : key, others); if (!includedOnly) showDecks() }}><ListFilterIcon aria-hidden="true" /></Button>
    </Tip>
    <Tip label={excluded ? "Remove exclusion" : required ? "Remove the sample filter before excluding this card" : "Exclude from deck results"}>
      <Button size="icon-sm" aria-label={labels.tournamentWithout(name)} aria-pressed={excluded} aria-disabled={(required && !excluded) || undefined}
        variant={excluded ? "primary" : "default"} onClick={() => {
          if (!required || excluded) browse(includedOnly ? "" : state.include, excluded ? others : [...others, key])
        }}><BanIcon aria-hidden="true" /></Button>
    </Tip>
    <Tip label={required ? "Remove this card from the sample filters" : canRequire ? "Recalculate usage for decks with this card" : "Every deck already plays this card"}>
      <Button size="icon-sm" aria-pressed={required} variant={required ? "primary" : "default"}
        aria-disabled={!canRequire || undefined} aria-label={labels.onlyListsWith(name)}
        onClick={() => canRequire && explorer.toggleRequired(key)}><FunnelIcon aria-hidden="true" /></Button>
    </Tip>
    <Analysis row={row} explorer={explorer} library={library} data={data} quantity={quantity} />
  </div>
  if (state.grid) {
    const footer = <div className="flex w-full min-w-0 flex-col items-center gap-2">
      {quantity === null && comparison}
      {figures}
      {actions}
      {impact}
    </div>
    return card ? <CardTile card={card} inDeck={!!quantity} count={quantity ?? undefined} detail={card.type}>
      {footer}
    </CardTile> : <Item variant="outline" data-card-tile="" data-in-deck={quantity ? "" : undefined} className="flex-col justify-end">
      <ItemTitle>{name}</ItemTitle>
      {quantity !== null && comparison}
      {footer}
    </Item>
  }
  return <Item variant="outline" data-in-deck={quantity ? "" : undefined} size="sm" className="@container">
    {card ? <><ItemMedia><CardArt src={card.imageUrl} size={38} landscape={isLandscape(card)} /></ItemMedia><CardName card={card} /></>
      : <ItemContent><ItemTitle>{name}</ItemTitle></ItemContent>}
    {comparison}
    <div className="flex basis-full flex-wrap items-center justify-center gap-2 @min-[34rem]:basis-auto">
      <div className="w-32">{figures}</div>
      {actions}
    </div>
    {impact}
  </Item>
}

export function Usage(props: Props) {
  const { zone, setZone, selected, usage, state, update, grouped, clearDisplay } = props.explorer
  const [limit, setLimit] = useState(24)
  const rows = usage.rows.slice(0, limit)
  const groups = grouped ? [
    { title: "In selected deck", rows: rows.filter(row => grouped.has(row.cardKey)) },
    { title: "Outside selected deck", rows: rows.filter(row => !grouped.has(row.cardKey)) },
  ] : [{ title: "", rows }]
  return <div className="flex flex-col gap-3">
    <div className="flex flex-wrap items-center gap-2">
      <SegmentedControl aria-label={labels.comparisonZone} value={zone} onValueChange={value => setZone(value as Zone)}>
        <SegmentedControlItem value="main">Main deck</SegmentedControlItem>
        <SegmentedControlItem value="side">Sideboard</SegmentedControlItem>
        <SegmentedControlItem value="field">Battlefields</SegmentedControlItem>
      </SegmentedControl>
      <div className="flex items-center gap-1.5">
        <DeckLayout view={state.grid ? "grid" : "list"} setView={view => update({ grid: view === "grid" })} />
        <Popover>
          <PopoverTrigger render={<Button size="icon-sm" variant={state.type || state.colours.length ? "primary" : "default"} aria-label={labels.tournamentDisplay} title={labels.tournamentDisplay} />}>
            <FunnelIcon aria-hidden="true" />
          </PopoverTrigger>
          <PopoverContent className="flex flex-col gap-3">
            <PopoverTitle>{labels.tournamentDisplay}</PopoverTitle>
            <ChoiceSelect label="Card type" value={state.type} onValueChange={type => update({ type })}
              options={[{ value: "", label: "All types" }, ...["Unit", "Spell", "Gear", "Legend", "Rune", "Battlefield", "Token", "Unknown"].map(value => ({ value, label: value }))]} />
            <Colours values={state.colours} select={colours => update({ colours })} />
          </PopoverContent>
        </Popover>
        <Button size="icon-sm" title={labels.tournamentGroup} aria-label={labels.tournamentGroup} aria-pressed={!!grouped}
          variant={grouped ? "primary" : "default"} disabled={!selected || !reported(selected, zone)}
          onClick={() => update({ group: !state.group })}><ShapesIcon aria-hidden="true" /></Button>
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <Field className="min-w-32 flex-1"><FieldLabel className="sr-only">{labels.searchDeckCards}</FieldLabel><SearchInput placeholder={labels.searchDeckCards} value={state.name} onValueChange={name => update({ name })} /></Field>
      <div className="min-w-32 flex-1 sm:max-w-48">
        <ChoiceSelect hideLabel label={labels.tournamentPerformance} value={state.impact} onValueChange={impact => update({ impact })}
          options={[{ value: "off", label: "Usage only" }, { value: "show", label: "Show impact" }, { value: "desc", label: "Highest impact" }, { value: "asc", label: "Lowest impact" }]} />
      </div>
    </div>
    {(state.type || state.name || state.colours.length > 0) && <Button onClick={clearDisplay}>Clear card filters · {usage.rows.length} matches</Button>}
    <CardDescription>{usage.total.toLocaleString("en")} {zone === "main" ? "main decks, excluding assigned champions" : zone === "side" ? "recorded sideboards" : "recorded battlefield sections"} · {usage.rows.length} cards</CardDescription>
    {state.impact !== "off" && <CardDescription>Impact in percentage points vs. zero copies. * Fewer than five decks. Open history for match counts.</CardDescription>}
    {!usage.rows.length && <EmptyNote>No cards match in this section.</EmptyNote>}
    {groups.map(g => !!g.rows.length && <div key={g.title} className="flex flex-col gap-2">
      {g.title && <CardTitle>{g.title}</CardTitle>}
      <div className={state.grid ? "grid grid-cols-[repeat(auto-fill,minmax(min(100%,9rem),1fr))] gap-3" : "flex flex-col gap-2"}>
        {g.rows.map(row => <UsageRow key={row.cardKey} {...props} row={row} />)}
      </div>
    </div>)}
    {limit < usage.rows.length && <Button onClick={() => setLimit(limit + 24)}>{labels.moreUsage}</Button>}
  </div>
}
