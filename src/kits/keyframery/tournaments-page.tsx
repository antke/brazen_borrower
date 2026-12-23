"use client"

import { ArrowLeftIcon, ChevronLeftIcon, ChevronRightIcon, CopyIcon, DownloadIcon, EyeIcon, LayersIcon, LinkIcon, RotateCcwIcon, FunnelIcon, PlusIcon, XIcon } from "lucide-react"
import Link from "next/link"
import { useRef, useState } from "react"
import { IN_HAND, useDeckDraft } from "@/core/decks"
import { DeckViewContent, EmbeddedDeck } from "./decks"
import { keyOf } from "@/core/deck-comparison"
import { deckTextExport } from "@/core/rift/domain/deck-export"
import { deckRecord } from "@/core/rift/domain/deck-record"
import { deckWinRate } from "@/core/rift/domain/deck-sort"
import { useExplorer, type Explorer } from "@/core/tournament-explorer"
import { useMinWidth } from "@/core/fit"
import { labels } from "@/core/labels"
import { useSession } from "@/core/people"
import {
  tournamentDraft, tournamentLines, useTournamentLibrary,
  type TournamentData, type TournamentDeck,
} from "@/core/tournaments"
import { CardArt, Domains } from "./cards"
import { ChoiceSelect, EmptyNote, EmptyState, pressedRow, Tip } from "./fields"
import { PageHeader, SignIn } from "./shell"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card"
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTrigger } from "./ui/dialog"
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "./ui/popover"
import { Textarea } from "./ui/textarea"
import { Coverage, TournamentFilters } from "./tournament-filters"
import { Usage } from "./tournament-usage"
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "./ui/item"
import { Tabs, TabsList, TabsPanel, TabsTab } from "./ui/tabs"

type Library = ReturnType<typeof useTournamentLibrary>

const place = (deck: TournamentDeck) => deck.rank === null ? "Unranked" : `#${deck.rank}`
const formatCount = (n: number) => n.toLocaleString("en")
const rate = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 })

function RecordLine({ deck }: { deck: TournamentDeck }) {
  const wins = deckWinRate(deck.source)
  return <CardDescription>{deck.player && deck.player + " · "}{deckRecord(deck.source)}{wins !== null && " · " + rate.format(wins)}</CardDescription>
}

function Preview({ deck, data, library }: { deck: TournamentDeck; data: TournamentData; library: Library }) {
  const [open, setOpen] = useState(false)
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger render={<Button size="icon-sm" title="Open deck viewer" aria-label={labels.previewTournament(deck.legend, place(deck), deck.event.name)} />}>
      <EyeIcon aria-hidden="true" />
    </DialogTrigger>
    <DialogBackdrop />
    <DialogContent data-sheet="full" className="flex flex-col">
      <DialogClose variant="icon" />
      {open && <DeckPreview deck={deck} data={data} library={library} full />}
    </DialogContent>
  </Dialog>
}

function Results({ explorer, data, library, pick }: { explorer: Explorer; data: TournamentData; library: Library; pick: (key: string) => void }) {
  const { cards } = library
  const roomy = useMinWidth(480)
  const bothCards = useMinWidth(1200)
  const { count, eventCount, visible, selected, page, pages, goTo } = explorer
  return (
    <Card className="min-h-0 min-w-0">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle aria-live="polite">
            {formatCount(count)} {count === 1 ? "deck" : "decks"} · {eventCount} {eventCount === 1 ? "event" : "events"}
          </CardTitle>
          {pages > 1 && (
            <div className="flex items-center gap-2">
              <Button size="icon-sm" aria-label={labels.previousDecks} disabled={page === 0} onClick={() => goTo(page - 1)}>
                <ChevronLeftIcon aria-hidden="true" />
              </Button>
              <Badge variant="outline">{page + 1} / {pages}</Badge>
              <Button size="icon-sm" aria-label={labels.nextDecks} disabled={page + 1 === pages} onClick={() => goTo(page + 1)}>
                <ChevronRightIcon aria-hidden="true" />
              </Button>
            </div>
          )}
        </div>
        <ChoiceSelect hideLabel label={labels.tournamentSort} value={explorer.state.sort} onValueChange={sort => explorer.update({ sort, page: 0 })}
          options={[{ value: "date-desc", label: "Newest events first" }, { value: "date-asc", label: "Oldest events first" },
            { value: "winrate-desc", label: "Highest win rate" }, { value: "winrate-asc", label: "Lowest win rate" }]} />
        {!count && <EmptyNote>No decks match. Clear a deck filter to see more results.</EmptyNote>}
      </CardHeader>
      <CardContent key={visible[0]?.key} className="min-h-0 lg:overflow-y-auto">
        <ul className="flex flex-col gap-2" aria-label={labels.tournamentResults}>
          {visible.map((deck) => {
            const legend = cards.get(keyOf(deck.legend))
            const champion = deck.champion && cards.get(keyOf(deck.champion))
            const active = selected === deck
            return (
              <li key={deck.key}>
                <Item size="sm" variant="outline" data-clickable="" data-picked={active ? "" : undefined} onClick={(event) => pressedRow(event) && pick(deck.key)}>
                  {legend && roomy && (
                    <ItemMedia>
                      <CardArt src={legend.imageUrl} size={38} />
                      {champion && bothCards && <CardArt src={champion.imageUrl} size={38} />}
                    </ItemMedia>
                  )}
                  <ItemContent>
                    <ItemTitle>{deck.legend}</ItemTitle>
                    <ItemDescription>{deck.champion ?? "Unknown champion"}</ItemDescription>
                  </ItemContent>
                  <ItemActions>
                    <Preview deck={deck} data={data} library={library} />
                    <Button
                      variant={active ? "primary" : "default"}
                      size="sm"
                      aria-label={labels.viewTournamentDeck(deck.legend, place(deck), deck.event.name, deck.event.date)}
                      aria-pressed={active}
                      onClick={() => pick(deck.key)}
                    >
                      {place(deck)}
                      {roomy && <ChevronRightIcon aria-hidden="true" />}
                    </Button>
                  </ItemActions>
                  <ItemContent className="basis-full">
                    <RecordLine deck={deck} />
                    <ItemDescription>{deck.event.date} · {deck.event.name}</ItemDescription>
                  </ItemContent>
                </Item>
              </li>
            )
          })}
        </ul>
      </CardContent>
    </Card>
  )
}

function DeckPreview({ deck, data, library, full }: { deck: TournamentDeck; data: TournamentData; library: Library; full?: boolean }) {
  const [copy, setCopy] = useState("")
  const lines = tournamentLines(deck, data)
  const { text, missing } = deckTextExport(deck.source)
  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }))
    const link = document.createElement("a")
    link.href = url
    link.download = deck.legend + " - " + place(deck) + ".txt"
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const { unknown, inHand, draft: resolved, total } = tournamentDraft(lines, library.cards, library.holdings)
  const [neededOnly, setNeededOnly] = useState(false)
  const canCompare = !unknown.length
  const needed = canCompare && neededOnly
  async function copyList() {
    try {
      await navigator.clipboard.writeText(text)
      setCopy("Copied")
    } catch {
      setCopy("Clipboard unavailable")
    }
  }
  const draft = useDeckDraft(undefined, resolved, true)
  const actions = <>
    <Tip label={copy || labels.copyTournamentList}>
      <Button size="icon-sm" onClick={copyList} aria-label={labels.copyTournamentList}>
        <CopyIcon aria-hidden="true" />
      </Button>
    </Tip>
    <Tip label="Download .txt">
      <Button size="icon-sm" aria-label="Download .txt" onClick={download}><DownloadIcon aria-hidden="true" /></Button>
    </Tip>
    {deck.playable && !unknown.length && (
      <Button size="sm" variant="primary" render={<Link href={`/decks/new?tournament=${deck.key}`} />}>
        <PlusIcon aria-hidden="true" />{labels.buildTournamentDeck}
      </Button>
    )}
  </>
  const notices = <>
    {copy === "Clipboard unavailable" && <Textarea aria-label="Deck text" readOnly value={text} />}
    {!deck.playable && <EmptyNote>Submitted quantities are outside builder limits. Analysis and export only.</EmptyNote>}
    {deck.warnings?.map(warning => <EmptyNote key={warning}>{warning}</EmptyNote>)}
    {!!missing.length && <EmptyNote>Unreported sections omitted from export · {missing.join(", ")}</EmptyNote>}
    {!deck.side.size && !!deck.source.otherZones.sideboard && <EmptyNote>Empty sideboard submitted.</EmptyNote>}
    {unknown.length > 0 && <EmptyNote>Missing from the catalogue · {unknown.join(", ")}. The text includes all cards.</EmptyNote>}
  </>
  if (full) return <>
    <DeckViewContent draft={draft} title={`${place(deck)} · ${deck.legend}`} actions={actions} description={() =>
      <DialogDescription>{deck.player && deck.player + " · "}{deck.event.name} · {deck.event.date} · {deckRecord(deck.source)}</DialogDescription>
    } />
    {notices}
  </>
  const shown = needed ? resolved.filter(line => !IN_HAND.includes(line.status)) : resolved
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {canCompare && <>
          <Badge variant="secondary">{inHand} of {total} in hand</Badge>
          <Button size="sm" variant={needed ? "primary" : "default"} aria-pressed={needed} onClick={() => setNeededOnly(!needed)}>
            {labels.tournamentNeeded}
          </Button>
        </>}
        <div className="flex items-center gap-2">{actions}</div>
        {copy === "Copied" && <Badge aria-live="polite">Copied</Badge>}
      </div>
      {notices}
      {needed && <EmptyNote>{inHand === total ? "All recorded copies are in hand." : `${total - inHand} copies outside your hand. Copy and build use the full list.`}</EmptyNote>}
      {shown.length > 0 && <EmbeddedDeck draft={{ ...draft, lines: shown }} />}
    </div>
  )
}

function Identities({ deck, library, data }: { deck: TournamentDeck; library: Library; data: TournamentData }) {
  const identities = tournamentLines(deck, data).filter(line => ["legend", "champion", "rune"].includes(line.zone))
  return <Popover>
    <PopoverTrigger render={<Button size="icon-sm" aria-label={labels.tournamentIdentity} title={labels.tournamentIdentity} />}>
      <LayersIcon aria-hidden="true" />
    </PopoverTrigger>
    <PopoverContent className="flex flex-col gap-2">
      <PopoverTitle>{labels.tournamentIdentity}</PopoverTitle>
      {identities.map(({ card, quantity, zone }) => {
        const printing = library.cards.get(keyOf(card.name))
        return <Item key={zone + card.name} size="sm" variant="outline">
          {printing && <ItemMedia><CardArt src={printing.imageUrl} size={44} /></ItemMedia>}
          <ItemContent><ItemTitle>{card.name}</ItemTitle></ItemContent>
          {zone === "rune" && <Badge>{quantity}×</Badge>}
        </Item>
      })}
      {!deck.champion && <EmptyNote>Chosen champion unassigned</EmptyNote>}
      {!deck.runes.length && <EmptyNote>{deck.source.otherZones.runes ? "Empty rune pool" : "Runes not reported"}</EmptyNote>}
    </PopoverContent>
  </Popover>
}

function Inspector({ explorer, library, data, showDecks }: { explorer: Explorer; library: Library; data: TournamentData; showDecks: () => void }) {
  const deck = explorer.selected
  const legend = deck && library.cards.get(keyOf(deck.legend))
  const wide = useMinWidth(1024)
  return (
    <Card className="min-h-0 min-w-0">
      <CardContent className="flex min-h-0 flex-col gap-3 lg:flex-1">
        {deck ? <>
          <div className="flex items-center gap-2">
            <Badge>{place(deck)}{deck.event.size ? ` of ${deck.event.size}` : ""}</Badge>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
              <CardTitle>{deck.legend}</CardTitle>
              {wide && <Domains domains={legend?.domains} />}
              <CardDescription>{deck.champion ?? "Unknown champion"}</CardDescription>
            </div>
            <Identities deck={deck} library={library} data={data} />
            <Tip label="Deselect deck">
              <Button size="icon-sm" aria-label="Deselect deck" onClick={() => explorer.pick(deck.key)}><XIcon aria-hidden="true" /></Button>
            </Tip>
          </div>
          <CardDescription>{deck.event.name} · {deck.event.date}{!wide && " · " + deckRecord(deck.source)}</CardDescription>
        </> : <CardDescription>Select a deck from the results to compare its copies with the sample.</CardDescription>}
        <Tabs value={deck ? explorer.state.view : "usage"} onValueChange={value => explorer.update({ view: value === "deck" ? "deck" : "usage" })} className="min-h-0 gap-3 lg:flex-1">
          <TabsList aria-label={labels.tournamentView}>
            <TabsTab value="deck" disabled={!deck}>Decklist</TabsTab>
            <TabsTab value="usage">Card usage</TabsTab>
          </TabsList>
          <TabsPanel key={deck?.key} value="deck" className="flex min-h-0 flex-col lg:flex-1">
            {deck && <DeckPreview key={deck.key} deck={deck} library={library} data={data} />}
          </TabsPanel>
          <TabsPanel value="usage" className="min-h-0 lg:overflow-y-auto">
            <Usage explorer={explorer} library={library} data={data} showDecks={showDecks} />
          </TabsPanel>
        </Tabs>
      </CardContent>
    </Card>
  )
}

function Workspace({ library, data }: { library: Library; data: TournamentData }) {
  const explorer = useExplorer(data, library.cards)
  const wide = useMinWidth(1024)
  const phone = !useMinWidth(768)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [detail, setDetail] = useState(() => !!explorer.selected || explorer.state.view === "usage")
  const [shared, setShared] = useState<{ state: Explorer["state"]; message: string }>()
  async function share() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setShared({ state, message: "Link copied" })
    } catch { setShared({ state, message: "Copy the address bar link" }) }
  }
  const { filters, change, state, browse } = explorer
  const header = useRef<HTMLDivElement>(null)
  function showDetail(open: boolean) {
    setFiltersOpen(false)
    setDetail(open)
    if (!wide) header.current?.scrollIntoView({ block: "start" })
  }
  return (
    <div ref={header} data-tournaments="" className="flex scroll-mt-3 flex-col gap-4 lg:min-h-0">
      <PageHeader title={labels.tournaments} actions={
        <div className="flex flex-wrap items-center gap-2">
          <Coverage explorer={explorer} data={data} library={library} compact={phone} />
          <Tip label={shared?.state === state ? shared.message : "Copy link"}>
            <Button size={phone ? "icon" : undefined} aria-label="Copy link" onClick={share}>
              {phone ? <LinkIcon aria-hidden="true" /> : shared?.state === state ? shared.message : "Copy link"}
            </Button>
          </Tip>
          {!wide && <Button size={phone ? "icon" : undefined} aria-label={labels.tournamentFilters} aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
            <FunnelIcon aria-hidden="true" />{!phone && labels.tournamentFilters}
          </Button>}
          {explorer.filtered && <Button size={phone ? "icon" : undefined} aria-label={labels.resetTournaments} onClick={explorer.reset}>
            {phone ? <RotateCcwIcon aria-hidden="true" /> : labels.resetTournaments}
          </Button>}
          {!phone && <Button render={<Link href="/decks" />}><ArrowLeftIcon aria-hidden="true" />Decks</Button>}
        </div>
      } />
      {(wide || filtersOpen) && <TournamentFilters explorer={explorer} data={data} library={library} />}
      {!wide && filtersOpen && <Button variant="primary" onClick={() => showDetail(false)}>{labels.showTournamentDecks(explorer.count)}</Button>}
      {(!wide || explorer.filtered) && <div className="flex flex-wrap items-center gap-2">
        {!wide && detail && <Button onClick={() => showDetail(false)}><ArrowLeftIcon aria-hidden="true" />{labels.tournamentResults}</Button>}
        {filters.required.map((filter) => {
          const name = data.names.get(filter.key)!
          const section = filter.zone === "main" ? "Main" : filter.zone === "field" ? "Battlefield" : "Side"
          return (
            <Item key={filter.zone + filter.key} size="sm" variant="muted" className="max-w-full">
              <ItemContent><ItemTitle>{section} · {name}</ItemTitle></ItemContent>
              <Button size="icon-sm" aria-label={labels.clearTournamentCard(name, section)}
                onClick={() => change({ required: filters.required.filter((item) => item !== filter) })}>
                <XIcon aria-hidden="true" />
              </Button>
            </Item>
          )
        })}
        {!wide && !detail && !!explorer.sampleSize && <Button onClick={() => { explorer.update({ view: "usage" }); showDetail(true) }}>Card usage</Button>}
        {state.include && <Button size="sm" onClick={() => browse("", state.exclude)}>With {data.names.get(state.include)} <XIcon aria-hidden="true" /></Button>}
        {state.exclude.map(key => <Button key={key} size="sm" onClick={() => browse(state.include, state.exclude.filter(k => k !== key))}>Without {data.names.get(key)} <XIcon aria-hidden="true" /></Button>)}
        {state.exclude.length > 1 && <Button size="sm" onClick={() => browse(state.include, [])}>Clear exclusions</Button>}
        <Badge variant="secondary">{formatCount(explorer.sampleSize)} {explorer.sampleSize === 1 ? "deck" : "decks"} in sample</Badge>
        {(filters.legend || filters.champion || filters.domains.length > 0) && <Button size="sm" onClick={() => change({ legend: "", champion: "", domains: [] })}>Clear identity</Button>}
        {filters.domains.length > 0 && <Badge variant="outline">{filters.domains.join(" + ")}</Badge>}
        {filters.minimum && <Badge variant="outline">{filters.minimum}+ players</Badge>}
        {filters.compatible && <Badge variant="outline">Builder-compatible</Badge>}
        {(filters.from || filters.to) && <Badge variant="outline">{filters.from || "Earliest"} – {filters.to || "Latest"}</Badge>}
      </div>}
      {!explorer.sampleSize ? <EmptyState title="No decks match these filters." /> : (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:min-h-96 lg:flex-1 lg:grid-cols-[minmax(21rem,2fr)_minmax(0,3fr)]">
            {(wide || !detail) && <Results explorer={explorer} data={data} library={library} pick={(key) => {
              explorer.pick(key, !wide)
              showDetail(true)
            }} />}
            {(wide || detail) && <Inspector showDecks={() => showDetail(false)} explorer={explorer} data={data} library={library} />}
          </div>
        </>
      )}
    </div>
  )
}

export function TournamentsPage() {
  const session = useSession()
  if (session.loading) return <EmptyNote>Loading…</EmptyNote>
  if (!session.signedIn) return <EmptyState title="Sign in to explore tournament decks."><SignIn /></EmptyState>
  return <MemberTournaments key={session.me?._id} />
}

function MemberTournaments() {
  const library = useTournamentLibrary()
  if (library.failed) return <EmptyState title="Couldn’t load tournament decks."><Button onClick={library.retry}>{labels.retryTournamentLists}</Button></EmptyState>
  if (library.loading || !library.data) return <EmptyNote>Loading tournament decks…</EmptyNote>
  if (!library.data.all.length) return <EmptyState title="No tournament decks in this snapshot." />
  return <Workspace library={library} data={library.data} />
}
