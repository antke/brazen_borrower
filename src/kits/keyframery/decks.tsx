"use client"

import {
  ArrowDownLeftIcon,
  ArrowUpRightIcon,
  GalleryHorizontalEndIcon,
  CheckIcon,
  ClipboardPasteIcon,
  EyeIcon,
  GlobeIcon,
  LinkIcon,
  ClockIcon,
  InfoIcon,
  LayoutGridIcon,
  ListIcon,
  MailIcon,
  PencilIcon,
  ListChecksIcon,
  MinusIcon,
  PlusIcon,
  RefreshCwIcon,
  ShapesIcon,
  ShareIcon,
  ShuffleIcon,
  Trash2Icon,
  TriangleAlertIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react"
import Image from "next/image"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Fragment, useLayoutEffect, useRef, useState } from "react"
import { LANDSCAPE, PORTRAIT, fitCards, fitLines, fullDeckCardHeight, useBoxSize, useMinWidth } from "@/core/fit"
import { deckStats, type DeckStats as DeckStatsOf } from "@/core/deck-stats"
import { HAND_SIZE, MAX_DRAWS_PER_TURN, MULLIGAN_MAX, TURNS, chanceToDraw, drawOdds, expectedRunes, runesBy, useSampleHand } from "@/core/sample-hand"
import { formatDate } from "@/core/format"
import { cn } from "@/kits/keyframery/lib/utils"
import {
  BROWSE,
  CARD_TYPES,
  DOMAINS,
  STATUSES,
  ZONES,
  baseName,
  deckLines,
  copiesOf,
  deckIssues,
  deckTitle,
  moveCopies,
  resizeCopies,
  shiftCopy,
  printingLabel,
  statusCounts,
  useCommunityDecks,
  useDeck,
  useDeckDraft,
  useDeckExports,
  useMyDecks,
  useSetDeckPublic,
  type Browse,
  type Deck,
  type DeckDraft,
  type StatusCopies,
  type DeckStatus,
  type DeckZone,
  type DraftLine,
} from "@/core/decks"
import { labels } from "@/core/labels"
import { useSession } from "@/core/people"
import mark from "@/images/borrower_mark.png"
import { Badge } from "@/kits/keyframery/ui/badge"
import { Button } from "@/kits/keyframery/ui/button"
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/kits/keyframery/ui/card"
import {
  Chart,
  ChartCursor,
  ChartGrid,
  ChartLegend,
  ChartMarks,
  ChartPlot,
  ChartTooltip,
  ChartTooltipItem,
  ChartTooltipLabel,
  ChartXAxis,
  ChartYAxis,
  Roll,
} from "@/kits/keyframery/ui/chart"
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/kits/keyframery/ui/dialog"
import { Field, FieldLabel } from "@/kits/keyframery/ui/field"
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/kits/keyframery/ui/item"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/kits/keyframery/ui/table"
import { SegmentedControl, SegmentedControlItem } from "@/kits/keyframery/ui/segmented-control"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/kits/keyframery/ui/tabs"
import { Textarea } from "@/kits/keyframery/ui/textarea"
import { CardArt, CardLine, CardRow, CardStamp, CardThumb, CardTile, DOMAIN_ICONS, LARGE_PREVIEW, DomainIcon, Domains, isLandscape, useBump } from "./cards"
import { ChoiceSelect, Copies, EmptyNote, EmptyState, ErrorAlert, SearchInput, Tip } from "./fields"
import { FloatingActions, FloatingActionsRoom, PageHeader, SignIn } from "./shell"
import { MatZone, Playmat, TableCard } from "./table"

const zoneLabel = (zone: DeckZone) => ZONES.find((z) => z.zone === zone)!.label.toLowerCase()

/** A sentence the builder wants read whole, politely: kit Alerts are always role="alert". */
function Note({ warn, title, children }: { warn?: boolean; title?: string; children: React.ReactNode }) {
  return (
    <div role="status">
      <Item variant="muted" size="sm" data-note="" data-warn={warn ? "" : undefined}>
        <ItemMedia variant="icon">{warn ? <TriangleAlertIcon aria-hidden="true" /> : <InfoIcon aria-hidden="true" />}</ItemMedia>
        <ItemContent>
          {title && <ItemTitle>{title}</ItemTitle>}
          {/* Unclamped: the kit cuts descriptions at two lines. */}
          <ItemDescription className="line-clamp-none">{children}</ItemDescription>
        </ItemContent>
      </Item>
    </div>
  )
}

function Filters({ draft }: { draft: DeckDraft }) {
  const { filters, setFilters } = draft
  return (
    <div className="flex shrink-0 flex-col gap-3">
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto]">
        <Field>
          <FieldLabel>{labels.searchDeckCards}</FieldLabel>
          <SearchInput value={filters.query} onValueChange={(query) => setFilters({ query })} placeholder="Card name" />
        </Field>
        {draft.browse === "cards" && (
          <ChoiceSelect
            label={labels.filterType}
            options={[{ value: "", label: "Any type" }, ...CARD_TYPES.map((t) => ({ value: t, label: t }))]}
            value={filters.type}
            onValueChange={(type) => setFilters({ type })}
          />
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {draft.domainChoices.map((d) => {
          const on = filters.domains.includes(d)
          return (
            <Tip key={d} label={d}>
              <Button
                size="icon-sm"
                variant={on ? "primary" : "default"}
                aria-pressed={on}
                aria-label={labels.filterColour(d)}
                onClick={() => setFilters({ domains: on ? filters.domains.filter((x) => x !== d) : [...filters.domains, d] })}
              >
                <DomainIcon domain={d} />
              </Button>
            </Tip>
          )
        })}
        <Button size="sm" variant={filters.owned ? "primary" : "default"} aria-pressed={filters.owned} onClick={() => setFilters({ owned: !filters.owned })}>
          {labels.ownedOnly}
        </Button>
      </div>
    </div>
  )
}

function Results({ draft, browse }: { draft: DeckDraft; browse: Browse }) {
  const shown = draft.results
  // The cards step adds to the main deck or the sideboard; every other step has one place to put a card.
  const targets: DeckZone[] = browse === "cards" ? ["main", "side"] : [browse === "legend" ? "legend" : browse === "champion" ? "champion" : browse]
  // Clicking a card's art does its first button: in the cards step that's the main deck, once the legend and champion are in.
  const artAdds = browse !== "cards" || (draft.legend !== undefined && draft.lines.some((l) => l.zone === "champion"))
  if (browse === "champion" && !draft.legend) return <EmptyNote>Pick a legend first: its champion leads the deck.</EmptyNote>
  if (draft.loading) return <EmptyNote>Loading cards…</EmptyNote>
  if (shown.length === 0) return <EmptyNote>Nothing matches those filters.</EmptyNote>
  return (
    <>
      {/* relative -m-1 p-1: room for the tile outlines inside the scroll box. It only scrolls from lg up, where it has a
          height; below, a scroll box would catch swipes on the cards and keep the page from scrolling. Phones get smaller tiles. */}
      <ul
        aria-label={labels.browseDeckCards}
        className="relative -m-1 grid min-h-0 grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] content-start gap-2 p-1 sm:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] lg:flex-1 lg:overflow-y-auto lg:overscroll-contain"
      >
        {shown.map((card) => {
          const held = draft.holding(card)
          const copies = draft.inDeck(card)
          return (
            <li key={card._id}>
              <CardTile
                card={card}
                onArtClick={artAdds && draft.room(card, targets[0]) > 0 ? () => draft.add(card, targets[0]) : undefined}
                count={copies}
                versions={draft.versions(card).length}
                detail={held.free + held.borrowed + held.lent === 0 ? "" : `${held.free + held.borrowed} free`}
              >
                {targets.map((zone) => (
                  <Button
                    key={zone}
                    size="sm"
                    className="flex-1"
                    disabled={draft.room(card, zone) === 0}
                    aria-label={labels.addToDeck(card.name, zoneLabel(zone))}
                    onClick={() => draft.add(card, zone)}
                  >
                    {zone === "side" ? "Side" : zone === "main" ? "Main" : browse === "legend" || browse === "champion" ? "Choose" : "Add"}
                  </Button>
                ))}
              </CardTile>
            </li>
          )
        })}
      </ul>
    </>
  )
}

/** Pasting a list in, from a button in the builder's header. A clean import closes the dialog; one that left cards out
    stays open to say which; one that failed says why and changes nothing. Then, if the collection leaves any copies
    out of hand, the status check follows. */
function ImportDialog({ draft }: { draft: DeckDraft }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const [message, setMessage] = useState<{ text: string; imported: boolean } | null>(null)
  // The status check waits for this dialog to close: one dialog at a time.
  const [review, setReview] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  function close() {
    setOpen(false)
    setMessage(null)
    setReviewing(review)
    setReview(false)
  }
  return (
    <>
      <Dialog open={open} onOpenChange={(next: boolean) => (next ? setOpen(true) : close())}>
        <DialogTrigger render={<Button />}>
          <ClipboardPasteIcon aria-hidden="true" />
          <span className="max-lg:sr-only">{labels.importDeck}</span>
        </DialogTrigger>
        <DialogBackdrop />
        <DialogContent className="flex flex-col [--dialog-width:36rem]">
          <DialogClose variant="icon" />
          <div className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{labels.importDeck}</DialogTitle>
              <DialogDescription>
                Paste a list in the sectioned text format (Legend:, Champion:, MainDeck:, Battlefields:, Rune Pool:, Sideboard:) or
                TopDeck’s ~~Heading~~ one, or a deck code from Piltover Archive and other deck sites. It replaces the cards so far.
              </DialogDescription>
            </DialogHeader>
            <Field>
              <FieldLabel>{labels.deckList}</FieldLabel>
              <Textarea value={text} onValueChange={setText} placeholder={"Legend:\n1 Riven, The Exile\n\nMainDeck:\n3 …"} />
            </Field>
            {message && <Note warn>{message.text}</Note>}
            <DialogFooter>
              {/* Once a list is in (some cards left out), closing is finishing, not cancelling. */}
              <DialogClose render={<Button />}>{message?.imported ? "Done" : "Cancel"}</DialogClose>
              <Button
                variant="primary"
                disabled={!text.trim() || draft.loading}
                onClick={() => {
                  const { imported, problem, review: needsReview } = draft.importText(text)
                  if (!imported) return setMessage({ text: problem, imported })
                  setReview(needsReview)
                  // Cards left out: the list is in, but say which before closing.
                  if (problem) return setMessage({ text: `Imported. ${problem}.`, imported })
                  setOpen(false)
                  setMessage(null)
                  setText("")
                  setReviewing(needsReview)
                }}
              >
                {labels.importConfirm}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
      {reviewing && (
        <ReviewStatuses
          draft={draft}
          title={labels.reviewImportTitle}
          intro="Statuses come from your collection: copies you have free are available, then any you've borrowed, then copies out on loan are lent, and any more are not in collection. Change any that aren't right, like cards in the post."
          confirm={labels.reviewDone}
          onClose={() => setReviewing(false)}
        />
      )}
    </>
  )
}

function Browser({ draft }: { draft: DeckDraft }) {
  return (
    <Tabs value={draft.browse} onValueChange={(v) => draft.setBrowse(v as Browse)} className="flex min-h-0 flex-1 flex-col gap-3">
      {/* Five steps outgrow a phone: the list scrolls sideways rather than wrapping. */}
      <div className="-m-1 shrink-0 overflow-x-auto p-1">
        <TabsList aria-label={labels.browseDeckCards}>
          {BROWSE.map((b) => (
            <TabsTab key={b.value} value={b.value}>
              {b.label}
            </TabsTab>
          ))}
        </TabsList>
      </div>
      {BROWSE.map((b) => (
        <TabsPanel key={b.value} value={b.value} className="flex min-h-0 flex-1 flex-col gap-3">
          <Filters draft={draft} />
          <Results draft={draft} browse={b.value} />
        </TabsPanel>
      ))}
    </Tabs>
  )
}

/** The deck as art stamps (a click takes a copy out), as a two-column list of lines, or on the table (sleeved piles on
    a playmat, table.tsx). */
type DeckView = "grid" | "list" | "table"

/** A status on a card's small tag, as an icon; the whole shows on hover and to screen readers. */
const STATUS_ICONS: Record<DeckStatus, LucideIcon> = { available: CheckIcon, borrowed: ArrowDownLeftIcon, posted: MailIcon, awaiting: ClockIcon, lent: ArrowUpRightIcon, missing: XIcon }

/** A status's icon on a disc of its colour, beside its name in the filters and the card dialog. */
function StatusIcon({ status }: { status: DeckStatus }) {
  const Icon = STATUS_ICONS[status]
  return (
    <span data-status-swatch="" data-status={status} aria-hidden="true">
      <Icon />
    </span>
  )
}

const NO_COPIES: StatusCopies = { available: 0, borrowed: 0, posted: 0, awaiting: 0, lent: 0, missing: 0 }

/** A card in the deck: a stamp of its art that takes a copy out when clicked, and a corner button for its
    copies in each status and its removal. `lines` are the card's lines in one zone, one per status. While `select`
    is given (picking several cards), a click picks the card or puts it back instead, and the corner button goes.
    `viewOnly` (the deck viewer): a click opens the dialog, which only moves copies between statuses and saves on Done. */
function DeckCard({
  draft,
  lines,
  view,
  select,
  viewOnly,
}: {
  draft: DeckDraft
  lines: DraftLine[]
  view: DeckView
  select?: { picked: boolean; toggle: () => void }
  viewOnly?: boolean
}) {
  const [{ card, zone: deckZone }] = lines
  const versions = draft.versions(card)
  const zone = zoneLabel(deckZone)
  const counted = deckZone === "main" || deckZone === "side" || deckZone === "rune"
  // A gold ring (globals.css) marks the chosen champion, which the viewer shows first in the main deck.
  const champion = deckZone === "champion" ? "" : undefined
  const quantity = lines.reduce((sum, l) => sum + l.quantity, 0)
  const copies = (status: DeckStatus) => lines.find((l) => l.status === status)?.quantity ?? 0
  const held = STATUSES.filter((s) => copies(s.status) > 0)
  // One tag per status; a card split across statuses gives each its copies ("2 ✓" over "1 🕒").
  const tags = held.map(({ status, label }) => {
    const Icon = STATUS_ICONS[status]
    const title = held.length > 1 ? `${copies(status)} ${label.toLowerCase()}` : label
    const text = (
      <>
        {held.length > 1 && <span data-tag-count="" aria-hidden="true">{copies(status)}</span>}
        <Icon aria-hidden="true" />
        <span className="sr-only">{title}</span>
      </>
    )
    return { text, tone: status, title }
  })
  const last = lines.find((l) => l.status === held[held.length - 1].status)!
  // The dialog edits its own copy of the card (printing and copies per status); Done writes it to the deck, closing any
  // other way leaves the deck as it was. The deck list doesn't change under an open dialog, and copies move freely.
  const saved = () => ({ printing: card, copies: copiesOf(lines) })
  const [edit, setEdit] = useState(saved)
  const [open, setOpen] = useState(false)
  const openWith = (next: boolean) => {
    if (next) setEdit(saved())
    setOpen(next)
  }
  const max = draft.maxCopies(card, deckZone)
  const editTotal = Object.values(edit.copies).reduce((sum, n) => sum + n, 0)
  const single = STATUSES.find((s) => edit.copies[s.status] > 0)?.status ?? "available"
  // Someone else's deck (draft.readOnly): the dialog only shows the card, larger.
  const { readOnly } = draft
  const menu = (
    <DialogTrigger render={<Button size="icon-sm" aria-label={labels.deckCard(card.name, zone)} />}>
      {readOnly ? <EyeIcon aria-hidden="true" /> : <PencilIcon aria-hidden="true" />}
    </DialogTrigger>
  )
  const picking = select && {
    checked: select.picked,
    "aria-pressed": select.picked,
    "aria-label": labels.pickDeckCard(card.name, zone),
    onClick: select.toggle,
  }
  // A click on the card takes one copy out (of its last status); its corner button opens the copies and statuses.
  // Viewing, the card can't lose copies, so a click opens the statuses instead.
  const press =
    picking ||
    (viewOnly
      ? { "aria-label": labels.deckCard(card.name, zone), onClick: () => openWith(true) }
      : { "aria-label": labels.removeOneFromDeck(card.name, zone), onClick: () => draft.removeOne(last), action: menu })
  return (
    <Dialog open={open} onOpenChange={openWith}>
      {view === "table" ? (
        // Every copy lies on the table, each over the one before: the run is the count. Only to look at: no click, no
        // picking, no edit key (the grid and list do those). Its statuses go unmarked, as on a real table; they're read
        // out, and the status filters show them.
        <TableCard
          card={card}
          seed={cardKeyOf(lines[0])}
          copies={quantity}
          role="img"
          aria-label={`${counted ? `${quantity} × ` : ""}${card.name}: ${tags.map((t) => t.title).join(", ")}`}
        />
      ) : view === "grid" ? (
        <CardStamp
          card={card}
          count={counted ? quantity : undefined}
          tags={tags}
          data-champion={champion}
          aria-description={tags.map((t) => t.title).join(", ")}
          {...press}
        />
      ) : (
        <CardLine
          card={card}
          count={counted ? quantity : undefined}
          tags={tags}
          wide={viewOnly}
          data-champion={champion}
          {...(picking || { action: menu })}
        />
      )}
      <DialogBackdrop />
      {/* Building: about a third of the window, so the card reads at a size worth inspecting beside the status steppers.
          Viewing: the card at a set width, the status pills stacked beside it as tall as it is, the dialog no wider. */}
      <DialogContent className={viewOnly ? "flex flex-col [--dialog-width:26rem]" : "flex flex-col [--dialog-width:max(36rem,36vw)]"}>
        <DialogClose variant="icon" />
        <div className="flex flex-col gap-6">
          <DialogHeader>
            <DialogTitle>{edit.printing.name}</DialogTitle>
            <DialogDescription>
              {!counted ? `In the ${zone}` : editTotal ? `${editTotal} in the ${zone}` : `None left: Done takes it out of the ${zone}`}
            </DialogDescription>
          </DialogHeader>
          {/* The art takes what the controls leave; the controls keep their own width, so nothing is cut off. */}
          <div
            className={
              viewOnly
                ? "grid grid-cols-[minmax(0,11rem)_auto] items-stretch justify-center gap-6"
                : "grid items-center gap-6 sm:grid-cols-[minmax(0,1fr)_auto]"
            }
          >
            <CardThumb src={edit.printing.imageUrl} size={360} landscape={isLandscape(card)} className="h-auto w-full" />
            {!readOnly && (
            <div className={cn("flex min-w-0 flex-col gap-3", viewOnly && "justify-center")}>
              {/* Every copy here is one printing; picking another swaps the art beside it. */}
              {!viewOnly && versions.length > 1 && (
                <ChoiceSelect
                  label={labels.cardPrinting}
                  options={versions.map((v) => ({ value: v._id, label: printingLabel(v) }))}
                  value={edit.printing._id}
                  onValueChange={(id) => setEdit({ ...edit, printing: versions.find((v) => v._id === id)! })}
                />
              )}
              {counted && viewOnly ? (
                // Viewing keeps the card's number of copies: the review's chips, which only move copies between statuses.
                <div role="group" aria-label={labels.cardStatuses(card.name)} className="flex flex-1 flex-col items-start justify-between gap-2">
                  <StatusChips name={card.name} copies={edit.copies} onShift={(status, by) => setEdit({ ...edit, copies: shiftCopy(edit.copies, status, by) })} />
                </div>
              ) : counted ? (
                // Copies in each status, one row each: icon, name, stepper, the steppers lined up in one column. Capped at
                // 3 of a name across champion, main deck and sideboard (runes at the 12 of the rune deck); at the cap,
                // raising one status moves copies over from the others.
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-3">
                  {STATUSES.map(({ status, label }) => (
                    <Fragment key={status}>
                      <StatusIcon status={status} />
                      <span className="truncate pr-2">{label}</span>
                      <Copies
                        label={labels.statusCopies(label, card.name, zone)}
                        hideLabel
                        min={0}
                        max={max}
                        value={edit.copies[status]}
                        onValueChange={(n) => setEdit({ ...edit, copies: moveCopies(edit.copies, status, n, max) })}
                      />
                    </Fragment>
                  ))}
                </div>
              ) : (
                <ChoiceSelect
                  label={labels.cardStatus}
                  options={STATUSES.map((s) => ({ value: s.status, label: s.label, icon: <StatusIcon status={s.status} /> }))}
                  value={single}
                  onValueChange={(next) => setEdit({ ...edit, copies: { ...NO_COPIES, [next]: 1 } })}
                />
              )}
            </div>
            )}
          </div>
          <DialogFooter>
            {/* Away from Done, so it isn't hit by mistake; the button's name says the whole. */}
            {!viewOnly && (
              <DialogClose
                render={
                  <Button
                    variant="destructive"
                    className="mr-auto"
                    aria-label={labels.removeFromDeck(card.name, zone)}
                    onClick={() => draft.remove(card, deckZone)}
                  />
                }
              >
                <Trash2Icon aria-hidden="true" />
                Remove
              </DialogClose>
            )}
            <DialogClose
              render={
                <Button
                  variant="primary"
                  onClick={() =>
                    readOnly
                      ? undefined
                      : viewOnly
                      ? STATUSES.some(({ status }) => edit.copies[status] !== copies(status)) &&
                        void draft.saveCards([{ card, zone: deckZone, copies: edit.copies }])
                      : draft.setCard(card, deckZone, edit.printing, edit.copies)
                  }
                />
              }
            >
              Done
            </DialogClose>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** The deck's sections. The legend, chosen champion and runes (one or two cards between them) share the first
    row, the battlefields the next, so the deck takes as few rows as it can. */
const SECTIONS: { label: string; zones: DeckZone[] }[] = [
  { label: "Legend, chosen champion and runes", zones: ["legend", "champion", "rune"] },
  { label: "Battlefields", zones: ["battlefield"] },
  { label: "Main deck", zones: ["main"] },
  { label: "Sideboard", zones: ["side"] },
]

/** The main deck's and sideboard's subsections when grouped by type, in the order the game lists them. */
const TYPE_GROUPS: { label: string; match: (type?: string) => boolean }[] = [
  { label: "Units", match: (type) => type === "Unit" },
  { label: "Spells", match: (type) => type === "Spell" },
  { label: "Gear", match: (type) => type === "Gear" },
  // A card synced before the catalogue knew types.
  { label: "Other", match: (type) => !(CARD_TYPES as readonly (string | undefined)[]).includes(type) },
]

/** A heading in the deck viewer, its count (if any) quieter beside it. Its look, and the fixed line heights FitDeck
    counts on, are in globals.css. `sub` for a type's subsection within a section. */
function DeckLabel({ label, count, sub }: { label: string; count?: string | number; sub?: boolean }) {
  const Heading = sub ? "h4" : "h3"
  return (
    <Heading data-deck-label={sub ? "sub" : ""}>
      {label}
      {count !== undefined && <span data-deck-count="">{count}</span>}
    </Heading>
  )
}

/** A pill per status with a card's copies in it: its icon and count, then − and +. + (or a click on the count) moves a
    copy into the status from the others, − moves one back to not in collection, so the card keeps its number of copies
    (shiftCopy). The caller gives the group around them. */
function StatusChips({ name, copies, onShift }: { name: string; copies: StatusCopies; onShift: (status: DeckStatus, by: 1 | -1) => void }) {
  const total = Object.values(copies).reduce((sum, n) => sum + n, 0)
  return STATUSES.map(({ status, label }) => {
    const n = copies[status]
    const held = n > 0 ? "" : undefined
    const step = (by: 1 | -1, tip: string, aria: string, off: boolean, Icon: LucideIcon, part: "mid" | "end") => (
      <Tip label={tip}>
        <Button
          size="icon-sm"
          data-status-chip={part}
          data-status={status}
          data-held={held}
          // Off, not disabled: it stays reachable for its tooltip, and when off a press does nothing.
          aria-disabled={off}
          aria-label={aria}
          onClick={() => onShift(status, by)}
        >
          <Icon aria-hidden="true" />
        </Button>
      </Tip>
    )
    return (
      <span key={status} className="flex">
        <Tip label={`${label}: ${n}. Click to add one`}>
          <Button
            size="sm"
            data-status-chip="start"
            data-status={status}
            data-held={held}
            aria-label={labels.oneMoreAs(name, label, n)}
            onClick={() => onShift(status, 1)}
          >
            <StatusIcon status={status} />
            <span data-chip-count="">{n}</span>
          </Button>
        </Tip>
        {/* Not in collection is where copies go back to, so it has no − of its own. */}
        {status !== "missing" && step(-1, `One fewer ${label.toLowerCase()}`, labels.oneFewerAs(name, label), n === 0, MinusIcon, "mid")}
        {step(1, `One more ${label.toLowerCase()}`, labels.plusOneAs(name, label), n === total, PlusIcon, "end")}
      </span>
    )
  })
}

/** Looks over the cards that need it (draft.toReview: a copy that isn't in hand, or more copies than the collection
    has), after an import or before a save. A row a card: its art and name, what the member's collection holds, and a
    chip per status with its copies. Clicking a chip moves a copy into it, its − moves one back to not in collection, so
    the card always keeps its number of copies. `onClose` gets the deck as confirmed, or nothing when cancelled. */
function ReviewStatuses({
  draft,
  title,
  intro,
  confirm,
  onClose,
}: {
  draft: DeckDraft
  title: string
  intro: string
  confirm: string
  onClose: (deck?: DraftLine[]) => void
}) {
  // The cards as they were on opening: editing a status mustn't drop a row that no longer needs a look.
  const [groups] = useState(draft.toReview)
  const [edits, setEdits] = useState(() => groups.map(copiesOf))
  return (
    <Dialog open onOpenChange={(open: boolean) => !open && onClose()}>
      <DialogBackdrop />
      <DialogContent className="flex flex-col [--dialog-width:60rem]">
        <DialogClose variant="icon" />
        <div className="flex min-h-0 flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{intro}</DialogDescription>
          </DialogHeader>
          <ul aria-label={labels.cardsToReview} className="-m-1 flex max-h-[55vh] flex-col gap-2 overflow-y-auto overscroll-contain p-1">
            {groups.map((lines, i) => {
              const [{ card, zone }] = lines
              const held = draft.holding(card)
              const shift = (status: DeckStatus, by: 1 | -1) => setEdits(edits.map((copies, j) => (j === i ? shiftCopy(copies, status, by) : copies)))
              return (
                <li key={cardKeyOf(lines[0])}>
                  {/* A line like the deck's list view: the art the row's full height, flush left. */}
                  <Item variant="outline" data-card-line="">
                    <ItemMedia>
                      <CardArt src={card.imageUrl} size={44} landscape={isLandscape(card)} />
                    </ItemMedia>
                    <ItemContent>
                      <ItemTitle className="block max-w-full truncate" title={card.name}>
                        {card.name}
                      </ItemTitle>
                      <ItemDescription className="truncate">
                        {ZONES.find((z) => z.zone === zone)?.label} · yours: {held.free} free,{" "}
                        {held.borrowed ? `${held.borrowed} borrowed, ` : ""}
                        {held.lent} lent
                      </ItemDescription>
                    </ItemContent>
                    {/* One row of icon chips, each with its copies; the name is a quick tooltip away. */}
                    <ItemActions role="group" aria-label={labels.cardStatuses(card.name)} className="flex-nowrap gap-1.5">
                      <StatusChips name={card.name} copies={edits[i]} onShift={shift} />
                    </ItemActions>
                  </Item>
                </li>
              )
            })}
          </ul>
          <DialogFooter>
            <DialogClose render={<Button />}>Cancel</DialogClose>
            <Button
              variant="primary"
              onClick={() => onClose(draft.setCards(groups.map((lines, i) => ({ card: lines[0].card, zone: lines[0].zone, copies: edits[i] }))))}
            >
              {confirm}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** A card in a zone, whatever its printing or statuses: how the deck shows it once and how picking finds it. */
const cardKeyOf = (line: DraftLine) => line.zone + baseName(line.card.name)

/** Edits the picked cards at once: each one's copies in the deck (none takes it out) and, if picked, one status for
    every copy. Nothing changes until Save; it opens fresh each time. `groups` are the picked cards' lines.
    `viewOnly` (the deck viewer): only the status, and Save saves the deck. */
function EditPicked({
  draft,
  groups,
  onClose,
  viewOnly,
}: {
  draft: DeckDraft
  groups: DraftLine[][]
  onClose: (saved: boolean) => void
  viewOnly?: boolean
}) {
  const [counts, setCounts] = useState(() => groups.map((lines) => lines.reduce((sum, l) => sum + l.quantity, 0)))
  const [status, setStatus] = useState<DeckStatus>()
  const leaving = counts.filter((n) => n === 0).length
  const cards = groups.length === 1 ? "1 card" : `${groups.length} cards`
  function save() {
    const changes = groups.map((lines, i) => ({ card: lines[0].card, zone: lines[0].zone, copies: resizeCopies(copiesOf(lines), counts[i], status) }))
    if (viewOnly) void draft.saveCards(changes)
    else draft.setCards(changes)
    onClose(true)
  }
  return (
    <Dialog open onOpenChange={(open: boolean) => !open && onClose(false)}>
      <DialogBackdrop />
      {/* 46rem: wide enough for all six status keys on one line (they still wrap on a phone). */}
      <DialogContent className="flex flex-col [--dialog-width:max(46rem,40vw)]">
        <DialogClose variant="icon" />
        <div className="flex min-h-0 flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{viewOnly ? labels.setPickedStatusTitle(cards) : labels.editPickedTitle(cards)}</DialogTitle>
            <DialogDescription>
              {viewOnly ? "Pick one status for all their copies, like Available once they've arrived." : "Set how many of each stay in the deck, and one status for all their copies."}
            </DialogDescription>
          </DialogHeader>
          {/* One column that scrolls, so a long pick stays inside the window. */}
          <ul aria-label={labels.pickedCards} className="-m-1 flex max-h-[45vh] flex-col gap-2 overflow-y-auto overscroll-contain p-1">
            {groups.map((lines, i) => {
              const [{ card, zone }] = lines
              const counted = zone === "main" || zone === "side" || zone === "rune"
              return (
                <li key={cardKeyOf(lines[0])}>
                  <CardRow card={card} detail={viewOnly ? `${counts[i]} in ${zoneLabel(zone)}` : zoneLabel(zone)}>
                    {!viewOnly && (
                      <Copies
                        label={labels.deckCopies(card.name, zoneLabel(zone))}
                        hideLabel
                        min={0}
                        max={counted ? draft.maxCopies(card, zone) : 1}
                        value={counts[i]}
                        onValueChange={(n) => setCounts(counts.map((c, j) => (j === i ? n : c)))}
                      />
                    )}
                  </CardRow>
                </li>
              )
            })}
          </ul>
          <div role="group" aria-label={labels.statusForAll} className="flex flex-col gap-2">
            <span>{labels.statusForAll}</span>
            <div className="flex flex-wrap gap-1.5">
              {STATUSES.map(({ status: s, label }) => (
                <Button
                  key={s}
                  size="sm"
                  variant={status === s ? "primary" : "default"}
                  aria-pressed={status === s}
                  // A second click goes back to keeping each card's own statuses.
                  onClick={() => setStatus(status === s ? undefined : s)}
                >
                  <StatusIcon status={s} />
                  {label}
                </Button>
              ))}
            </div>
          </div>
          {!viewOnly && (
            <Note warn>
              {`This updates ${cards} in one go.` + (leaving ? ` ${leaving === 1 ? "1 card" : `${leaving} cards`} at 0 leave the deck.` : "")}
            </Note>
          )}
          <DialogFooter>
            <DialogClose render={<Button />}>Cancel</DialogClose>
            {/* Viewing, a status is the only change there is to save. */}
            <Button variant="primary" disabled={viewOnly && !status} onClick={save}>
              <CheckIcon aria-hidden="true" />
              {labels.savePicked}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** The deck and its filters. `viewOnly` (the deck viewer) leaves out adding and removing: cards only change status,
    and each change saves the deck. */
/** How the deck pane shows the deck: its filters, view, grouping and picks. Held by the pane's parent, so switching to
    the Stats tab (which unmounts the pane) keeps them. */
function useDeckPaneView() {
  // Narrows the cards shown to some statuses (none picked shows every card); the counts stay the whole deck's.
  const [statuses, setStatuses] = useState<DeckStatus[]>([])
  const [view, setView] = useState<Exclude<DeckView, "table">>("grid")
  // On the table: the deck and sample hand as cards on a playmat, a mode of its own across the tabs.
  const [onTable, setOnTable] = useState(false)
  // Narrows the cards shown by name and colour too: the legend's colours once there is one.
  const [query, setQuery] = useState("")
  const [domains, setDomains] = useState<string[]>([])
  const [byType, setByType] = useState(false)
  // Picking several cards to edit or delete at once. Cards are picked by their key, so a pick outlives filtering.
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  return { statuses, setStatuses, view, setView, onTable, setOnTable, query, setQuery, domains, setDomains, byType, setByType, selecting, setSelecting, picked, setPicked }
}

function DeckPane({ draft, viewOnly, pane }: { draft: DeckDraft; viewOnly?: boolean; pane: ReturnType<typeof useDeckPaneView> }) {
  const { problems } = draft.issues
  const { statuses, setStatuses, view, setView, onTable, query, setQuery, domains, setDomains, byType, setByType, selecting, setSelecting, picked, setPicked } = pane
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const domainChoices = draft.legend ? DOMAINS.filter((d) => draft.legend?.domains?.includes(d)) : DOMAINS
  const [editing, setEditing] = useState(false)
  const toggleSelecting = (on: boolean) => {
    setSelecting(on)
    setPicked([])
  }
  const everyCard = Map.groupBy(draft.lines, cardKeyOf)
  const pickedGroups = picked.flatMap((key) => (everyCard.has(key) ? [everyCard.get(key)!] : []))
  // `off`: on the table, a card the filters leave out, taken off the mat (table.tsx).
  const deckCard = (group: DraftLine[], as: DeckView, off?: boolean) => {
    const key = cardKeyOf(group[0])
    const on = picked.includes(key)
    return (
      <li key={key} data-off={off ? "" : undefined}>
        <DeckCard
          draft={draft}
          lines={group}
          view={as}
          viewOnly={viewOnly}
          select={selecting && as !== "table" ? { picked: on, toggle: () => setPicked(on ? picked.filter((k) => k !== key) : [...picked, key]) } : undefined}
        />
      </li>
    )
  }
  // `tracks`: the viewer's fitted rows and columns (FitDeck), in place of the usual grid.
  // `landscape`: battlefields, which the viewer shows three abreast on a phone (a deck's three in one row), and from sm as
  // many of at least 16rem as fit.
  const list = (groups: DraftLine[][], label: string, tracks?: React.CSSProperties, landscape?: boolean) => (
    <ul
      key={label}
      aria-label={label}
      style={tracks}
      className={
        tracks
          ? "grid shrink-0 grid-flow-col gap-2"
          : view === "list"
            ? // The viewer's one-row lines need a phone's whole width.
              viewOnly
              ? "grid gap-2 sm:grid-cols-2"
              : "grid grid-cols-2 gap-2"
            : landscape && viewOnly
              ? "grid grid-cols-3 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(16rem,1fr))]"
              : "grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-2"
      }
    >
      {groups.map((group) => deckCard(group, view))}
    </ul>
  )
  const linesIn = (zones: DeckZone[]) =>
    draft.lines.filter((l) => zones.includes(l.zone)).sort((a, b) => zones.indexOf(a.zone) - zones.indexOf(b.zone))
  // A card's lines in one zone (one per status) show as one card; the status filters keep it when any copy matches.
  const matches = (group: DraftLine[]) =>
    (!statuses.length || group.some((l) => statuses.includes(l.status))) &&
    words.every((w) => group[0].card.name.toLowerCase().includes(w)) &&
    (!domains.length || domains.some((d) => group[0].card.domains?.includes(d)))
  const groupsIn = (zones: DeckZone[]) => [...Map.groupBy(linesIn(zones), cardKeyOf).values()]
  const shownIn = (zones: DeckZone[]) => groupsIn(zones).filter(matches)
  // The main deck's and sideboard's copies over what they hold, "39/40"; other zones go uncounted in the viewer.
  const countFor = (zones: DeckZone[]) =>
    zones.includes("main") || zones.includes("side")
      ? `${linesIn(zones).reduce((sum, l) => sum + l.quantity, 0)}/${ZONES.filter((z) => zones.includes(z.zone)).reduce((sum, z) => sum + z.size, 0)}`
      : undefined
  const section = ({ label, zones }: (typeof SECTIONS)[number]) => {
    const lines = linesIn(zones)
    const shown = shownIn(zones)
    // The viewer leaves out a section with nothing to show (filtered away, or an empty sideboard), as FitDeck does.
    if (viewOnly && shown.length === 0) return null
    return (
      <section key={label} aria-label={label} className="flex flex-col gap-2">
        {/* Each zone's own count, so a shared row still says what's missing where. The viewer has a heading instead,
            counted for the main deck and sideboard; the deck's problems note names anything else missing. */}
        {viewOnly ? (
          <DeckLabel label={label} count={countFor(zones)} />
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {ZONES.filter((z) => zones.includes(z.zone)).map(({ zone, label: name, size }) => {
              const count = lines.filter((l) => l.zone === zone).reduce((sum, l) => sum + l.quantity, 0)
              return (
                <Badge key={zone} variant={count === size ? "default" : count > size ? "destructive" : "outline"}>
                  {name} {count} / {zone === "side" ? `up to ${size}` : size}
                </Badge>
              )
            })}
          </div>
        )}
        {byType && (zones.includes("main") || zones.includes("side"))
          ? // Grouped by type: units, spells and gear each get a subsection with their copies counted.
            TYPE_GROUPS.map(({ label: type, match }) => {
              const ofType = shown.filter((group) => match(group[0].card.type))
              if (ofType.length === 0) return null
              const copies = ofType.flat().reduce((sum, l) => sum + l.quantity, 0)
              return (
                <div key={type} className="flex flex-col gap-1.5">
                  {viewOnly ? (
                    <DeckLabel label={type} count={copies} sub />
                  ) : (
                    <div>
                      <Badge variant="secondary">
                        {type} {copies}
                      </Badge>
                    </div>
                  )}
                  {list(ofType, `${label}: ${type}`)}
                </div>
              )
            })
          : shown.length > 0 && list(shown, label, undefined, zones.includes("battlefield"))}
      </section>
    )
  }
  // The viewer on a wide window shows the whole deck at once (FitDeck), as cards or lines. Grouping by type splits the main
  // deck and sideboard into units, spells and gear, side by side.
  const fitted = useMinWidth(1024) && viewOnly
  const subsOf = (groups: DraftLine[][]) =>
    byType
      ? TYPE_GROUPS.map(({ label, match }) => ({ label, groups: groups.filter((g) => match(g[0].card.type)) })).filter((s) => s.groups.length > 0)
      : [{ label: undefined, groups }]
  const fitLead = { legend: shownIn(["legend"]), runes: shownIn(["rune"]), battlefields: shownIn(["battlefield"]) }
  const fitSections = [
    // The chosen champion leads the main deck (and its units), ringed in gold.
    { label: "Main deck", count: countFor(["champion", "main"]), subs: subsOf([...shownIn(["champion"]), ...shownIn(["main"])]) },
    { label: "Sideboard", count: countFor(["side"]), subs: subsOf(shownIn(["side"])) },
  ].filter((s) => s.subs.some((sub) => sub.groups.length > 0))
  // On the table, a group the filters (or the deck) leave empty is left off. The main deck lies as players sort it:
  // units, spells, gear, each by cost.
  // Every card in the deck goes on the mat; the ones the filters leave out are taken off it (data-off), so the rest close
  // up but the cards stay the size the whole deck sets.
  const matZone = (label: string, zones: DeckZone[], lie: React.ComponentProps<typeof MatZone>["lie"], perRow?: number) => {
    const all = groupsIn(zones)
    if (zones.includes("main"))
      all.sort(
        (a, b) =>
          TYPE_GROUPS.findIndex((t) => t.match(a[0].card.type)) - TYPE_GROUPS.findIndex((t) => t.match(b[0].card.type)) ||
          (a[0].card.energy ?? 99) - (b[0].card.energy ?? 99) ||
          a[0].card.name.localeCompare(b[0].card.name)
      )
    return all.length > 0 && (
      <MatZone label={label} lie={lie} perRow={perRow}>
        {all.map((group) => deckCard(group, "table", !matches(group)))}
      </MatZone>
    )
  }
  // As in a deck photo, with bare mat between the groups: the legend, champion and battlefields along the top, the main
  // deck under them on the left; the sideboard in rows of five on the right, the runes (part of neither) below it. The
  // whole deck shows at once on a real-sized mat (no scrolling); the bare mat between groups is in card widths, so it
  // keeps its proportion too.
  const table = (
    <Playmat label={labels.deckOnTable} fit className="mt-2 min-h-0 flex-1">
      <div className="flex gap-[calc(var(--card)*0.22)]">
        <div className="flex min-w-0 flex-1 flex-col gap-[calc(var(--card)*0.18)]">
          <div className="flex flex-wrap items-start gap-[calc(var(--card)*0.22)]">
            {matZone("Legend and champion", ["legend", "champion"], "apart")}
            {matZone("Battlefields", ["battlefield"], "field")}
          </div>
          {matZone("Main deck", ["main"], "grouped")}
        </div>
        <div className="flex min-w-0 flex-none flex-col gap-[calc(var(--card)*0.18)]">
          {matZone("Sideboard", ["side"], "chain", 5)}
          {matZone("Runes", ["rune"], "tight")}
        </div>
      </div>
    </Playmat>
  )
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* The viewer puts the search and the filters on one line on a wide window, leaving the cards more height. */}
      <div className={viewOnly ? "flex shrink-0 flex-col gap-3 lg:flex-row lg:items-center" : "contents"}>
      {/* Viewing on a wide window, the search is a set width so the colour, view and Select controls sit beside it on
          the left, and the status filters go to the right. */}
      <div className={cn("flex shrink-0 items-center gap-1.5", viewOnly && "min-w-0")}>
        <Field className={cn("min-w-0 flex-1", viewOnly && "lg:w-72 lg:flex-none")}>
          <FieldLabel className="sr-only">{labels.searchDeck}</FieldLabel>
          <SearchInput value={query} onValueChange={setQuery} placeholder={labels.searchDeck} />
        </Field>
        {domainChoices.map((d) => {
          const on = domains.includes(d)
          return (
            <Button
              key={d}
              size="icon-lg"
              variant={on ? "primary" : "default"}
              aria-pressed={on}
              aria-label={labels.filterDeckColour(d)}
              title={d}
              onClick={() => setDomains(on ? domains.filter((x) => x !== d) : [...domains, d])}
            >
              <DomainIcon domain={d} />
            </Button>
          )
        })}
      </div>
      <div className={cn("flex shrink-0 flex-col gap-2", viewOnly && "lg:flex-1 lg:flex-row lg:items-center")}>
      {/* The table lays the deck out its own way and is only for looking, so the grid's views, grouping and picking step
          aside; the filters stay. */}
      {!onTable && (
      <div className="flex flex-wrap items-center gap-1.5 lg:mr-auto">
        <div role="group" aria-label={labels.deckView} className="flex gap-1">
          {(["grid", "list"] as const).map((v) => (
            <Button
              key={v}
              size="icon-sm"
              variant={view === v ? "primary" : "default"}
              aria-pressed={view === v}
              aria-label={v === "grid" ? labels.deckAsGrid : labels.deckAsList}
              onClick={() => setView(v)}
            >
              {v === "grid" ? <LayoutGridIcon aria-hidden="true" /> : <ListIcon aria-hidden="true" />}
            </Button>
          ))}
        </div>
        <Button
          size="icon-sm"
          className="ml-1"
          variant={byType ? "primary" : "default"}
          aria-pressed={byType}
          aria-label={labels.groupByType}
          title={labels.groupByType}
          onClick={() => setByType(!byType)}
        >
          <ShapesIcon aria-hidden="true" />
        </Button>
        {/* Picking happens in this line, beside Select (a second click ends it and lets the picks go), so the deck below
            keeps its height. */}
        {!draft.readOnly && (
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant={selecting ? "primary" : "default"} aria-pressed={selecting} onClick={() => toggleSelecting(!selecting)}>
            <ListChecksIcon aria-hidden="true" />
            {labels.selectCards}
          </Button>
          {selecting && (
            <div role="group" aria-label={labels.selection} className="flex items-center gap-1.5">
              <Badge variant="secondary">{labels.pickedCount(pickedGroups.length)}</Badge>
              <Button size="sm" disabled={pickedGroups.length === 0} onClick={() => setEditing(true)}>
                <PencilIcon aria-hidden="true" />
                {viewOnly ? labels.setPickedStatus : labels.editPicked}
              </Button>
              {!viewOnly && (
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={pickedGroups.length === 0}
                  onClick={() => {
                    for (const [line] of pickedGroups) draft.remove(line.card, line.zone)
                    setPicked([])
                  }}
                >
                  <Trash2Icon aria-hidden="true" />
                  {labels.deletePicked}
                </Button>
              )}
            </div>
          )}
        </div>
        )}
      </div>
      )}
        {/* Six statuses don't fit by name, so each filter is its icon and the deck's copies in that status; the name shows
            on hover and to screen readers. They get a row of their own, evenly spaced (one row that scrolls sideways on a
            phone, where six may not fit), and sit beside the other controls only in the viewer on a wide window. */}
        <div
          role="group"
          aria-label={labels.statusFilters}
          className={cn("flex gap-1.5 max-sm:-m-1 max-sm:overflow-x-auto max-sm:p-1 sm:grid sm:grid-cols-6", viewOnly && "lg:flex")}
        >
        {STATUSES.map(({ status, label }) => {
          const on = statuses.includes(status)
          const copies = draft.lines.filter((l) => l.status === status).reduce((sum, l) => sum + l.quantity, 0)
          return (
            <Button
              key={status}
              size="sm"
              className="max-sm:flex-1"
              variant={on ? "primary" : "default"}
              aria-pressed={on}
              aria-label={labels.filterStatus(label)}
              title={`${label}: ${copies}`}
              onClick={() => setStatuses(on ? statuses.filter((s) => s !== status) : [...statuses, status])}
            >
              <StatusIcon status={status} />
              {copies}
            </Button>
          )
        })}
        </div>
      </div>
      </div>
      {editing && (
        <EditPicked
          draft={draft}
          groups={pickedGroups}
          viewOnly={viewOnly}
          onClose={(saved) => {
            setEditing(false)
            if (saved) setPicked([])
          }}
        />
      )}
      {onTable ? (
        table
      ) : fitted ? (
        <FitDeck lead={fitLead} sections={fitSections} list={list} lines={view === "list"} />
      ) : (
        // Scrolls inside only where it has a height (the viewer's dialog, the builder from lg up); below, a scroll box
        // would catch swipes on the cards and keep the page from scrolling.
        <div
          className={cn(
            "relative -m-1 mt-2 flex min-h-0 flex-col gap-7 p-1 lg:flex-1",
            viewOnly ? "overflow-y-auto overscroll-contain" : "lg:overflow-y-auto lg:overscroll-contain"
          )}
        >
          {SECTIONS.map(section)}
        </div>
      )}
      {problems.length > 0 && (
        <Note warn title={labels.invalidDeckTitle}>
          {/* A problem about one card starts with its name ("Lillia, Fae Fawn: at most 3 copies…"), which stands out. */}
          {problems.map((problem, i) => {
            const at = problem.indexOf(": ")
            return (
              <Fragment key={problem}>
                {i > 0 && " "}
                {at < 0 ? problem : <><strong>{problem.slice(0, at)}</strong>{problem.slice(at)}</>}.
              </Fragment>
            )
          })}
          {!viewOnly && " It saves anyway, marked invalid in your decks until it’s complete."}
        </Note>
      )}
    </div>
  )
}

/** The whole deck at once, for the viewer. A column one card wide leads: the legend, its runes (little more than
    colours) side by side beneath it, then the battlefields stacked, as wide as the legend while the height allows. The
    main deck (the chosen champion first) and sideboard follow, each filling the height in columns, the cards as large
    as still lets every one show. Every block has a heading; grouped by type, the main deck and sideboard split into
    headed subsections side by side. `lines` (the list view): the same, with lines in columns all one width, as many
    columns as stay readable (fitLines), the lead column one of them. */
function FitDeck({
  lead,
  sections,
  list,
  lines,
}: {
  lead: { legend: DraftLine[][]; runes: DraftLine[][]; battlefields: DraftLine[][] }
  sections: { label: string; count?: string; subs: { label?: string; groups: DraftLine[][] }[] }[]
  list: (groups: DraftLine[][], label: string, tracks: React.CSSProperties) => React.ReactNode
  lines: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const box = useBoxSize(ref)
  const { legend, runes, battlefields } = lead
  // A list line's height, read from the page once one shows (the kit sets it); 64px until then.
  const [lineHeight, setLineHeight] = useState(64)
  // A hard limit: if a layout still overflows (a heading or gap the sums below don't know of), the overflow comes off
  // the space and the cards shrink to fit. It holds for this space and these cards; any change starts afresh.
  const key = [
    lines,
    lineHeight,
    box.width,
    box.height,
    legend.length,
    runes.length,
    battlefields.length,
    ...sections.flatMap((s) => s.subs.map((sub) => sub.groups.length)),
  ].join()
  const [trim, setTrim] = useState({ key: "", width: 0, height: 0 })
  const cut = trim.key === key ? trim : { width: 0, height: 0 }
  useLayoutEffect(() => {
    const el = ref.current!
    const line = lines && el.querySelector("[data-card-line]")?.getBoundingClientRect().height
    if (line && Math.abs(line - lineHeight) > 0.5) return setLineHeight(line)
    const over = { width: Math.max(0, el.scrollWidth - el.clientWidth), height: Math.max(0, el.scrollHeight - el.clientHeight) }
    // Never past half the space, so a stubborn overflow can't shrink the deck away.
    if ((over.width || over.height) && cut.height + over.height < box.height / 2 && cut.width + over.width < box.width / 2)
      setTrim({ key, width: cut.width + over.width, height: cut.height + over.height })
    // `key` holds everything the layout depends on; a trim re-measures, until nothing overflows.
  }, [key, cut.width, cut.height, box.width, box.height, lines, lineHeight])
  const width = box.width - cut.width
  const height = box.height - cut.height
  // The spacing in pixels, matching the classes below: gap-2 between cards, gap-4 between subsections and between the
  // lead column's blocks, gap-10 between sections. A heading is its line (globals.css) and the gap under it.
  const [gap, subGap, sectionGap, leadGap] = [8, 16, 40, 16]
  const [labelHeight, subLabelHeight] = [20 + 8, 18 + 6]
  const hasLead = legend.length + runes.length + battlefields.length > 0
  const hasSubs = sections.some((s) => s.subs.some((sub) => sub.label))
  const cardsHeight = height - labelHeight - (hasSubs ? subLabelHeight : 0)
  const groups = [
    ...(hasLead ? [{ count: 1, ratio: PORTRAIT }] : []),
    // Subsections sit subGap apart; a new section adds the rest of sectionGap before its first.
    ...sections.flatMap((s, i) =>
      s.subs.map((sub, j) => ({ count: sub.groups.length, ratio: PORTRAIT, extra: j === 0 && (i > 0 || hasLead) ? sectionGap - subGap : 0 }))
    ),
  ]
  // No larger than a full deck's cards here: a short deck or a filter that leaves a few cards shows them that size too.
  const sized = fitCards(groups, width, cardsHeight, gap, subGap, fullDeckCardHeight(width, cardsHeight))
  // 17.5rem keeps a one-row line's name readable beside its colours, count, tags and edit key.
  const lined = fitLines(groups, width, Math.floor((cardsHeight + gap) / (lineHeight + gap)), gap, subGap, 280)
  const { rows, cardHeight: h } = lines ? { rows: lined.rows, cardHeight: lined.columnWidth } : sized
  // In the list, the lead column is one line column; its blocks' lines are those columns' width.
  const cardWidth = lines ? lined.columnWidth : h * PORTRAIT
  const lineTracks = (count: number) => ({ gridTemplateRows: `repeat(${count}, ${lineHeight}px)`, gridAutoColumns: `${lined.columnWidth}px` })
  // Two runes share the legend's width (one takes half of it, so a lone rune stays small too).
  const runeHeight = (cardWidth - gap) / 2 / PORTRAIT
  // The battlefields take what the legend and runes leave, never wider than the legend.
  const blocks = [legend, runes, battlefields].filter((b) => b.length > 0).length
  const left =
    height -
    blocks * labelHeight -
    (legend.length ? h + leadGap : 0) -
    (runes.length ? runeHeight + leadGap : 0) -
    (battlefields.length - 1) * gap
  const fieldHeight = Math.floor(Math.min(cardWidth / LANDSCAPE, left / battlefields.length))
  const tracks = (height: number, ratio: number, count = 1) => ({
    gridTemplateRows: `repeat(${count}, ${height}px)`,
    gridAutoColumns: `${height * ratio}px`,
  })
  const leadBlock = (label: string, groups: DraftLine[][], style: React.CSSProperties) => (
    <section aria-label={label} className="flex flex-col gap-2">
      <DeckLabel label={label} />
      {list(groups, label, style)}
    </section>
  )
  return (
    // -m-1 p-1: room for the picked outlines and the champion's ring, which overflow-hidden would cut.
    <div ref={ref} className="relative -m-1 mt-2 flex min-h-0 flex-1 gap-10 overflow-hidden p-1">
      {h > 0 && hasLead && (
        <div className="flex shrink-0 flex-col gap-4" style={{ width: cardWidth }}>
          {legend.length > 0 && leadBlock("Legend", legend, lines ? lineTracks(legend.length) : tracks(h, PORTRAIT))}
          {runes.length > 0 && leadBlock("Runes", runes, lines ? lineTracks(runes.length) : tracks(runeHeight, PORTRAIT))}
          {battlefields.length > 0 &&
            (lines || fieldHeight > 0) &&
            leadBlock(
              "Battlefields",
              battlefields,
              lines ? lineTracks(battlefields.length) : tracks(fieldHeight, LANDSCAPE, battlefields.length)
            )}
        </div>
      )}
      {h > 0 &&
        sections.map((s) => (
          <section key={s.label} aria-label={s.label} className="flex shrink-0 flex-col gap-2">
            <DeckLabel label={s.label} count={s.count} />
            <div className="flex gap-4">
              {s.subs.map((sub) => (
                <div key={sub.label ?? s.label} className="flex flex-col gap-1.5">
                  {sub.label && <DeckLabel label={sub.label} count={sub.groups.flat().reduce((sum, l) => sum + l.quantity, 0)} sub />}
                  {list(sub.groups, sub.label ? `${s.label}: ${sub.label}` : s.label, lines ? lineTracks(rows) : tracks(h, PORTRAIT, rows))}
                </div>
              ))}
            </div>
          </section>
        ))}
    </div>
  )
}

/** The series' colours, from the theme's chart and domain tokens (globals.css). */
const TYPE_SERIES = { Unit: { label: "Units", color: "var(--chart-unit)" }, Spell: { label: "Spells", color: "var(--chart-spell)" }, Gear: { label: "Gear", color: "var(--chart-gear)" } }
const POWER_SERIES = { copies: { label: "Copies", color: "var(--chart-power)" } }
const MIGHT_SERIES = { copies: { label: "Units", color: "var(--chart-unit)" } }
const one = (n: number) => n.toFixed(1)

type ZoneStats = { label: string; stats: DeckStatsOf<DraftLine> }
type ChartSeries = Record<string, { label: string; color: string }>

/** A bar chart whose tooltip lists the cards in the bar hovered (or focused with the arrow keys): each by name with its
    colours and copies, dotted in its type's colour. `name` titles the bar, like "3 energy". */
function CardsChart({
  data,
  categoryKey,
  config,
  stacked,
  name,
}: {
  data: ({ cards: DraftLine[] } & Record<string, unknown>)[]
  categoryKey: string
  config: ChartSeries
  stacked?: boolean
  name: (category: string) => string
}) {
  const cardsAt = new Map(data.map((row) => [String(row[categoryKey]), row.cards]))
  // A card's lines (one per status) as one card.
  const cardsIn = (category: string) =>
    [...Map.groupBy(cardsAt.get(category) ?? [], (l) => l.card._id).values()].map((lines) => ({
      card: lines[0].card,
      quantity: lines.reduce((sum, l) => sum + l.quantity, 0),
    }))
  const seriesOf = (type?: string) => (type && type in config ? type : Object.keys(config)[0])
  return (
    <Chart data={data} categoryKey={categoryKey} config={config} stacked={stacked}>
      {(state) => (
        <>
          {state.series.length > 1 && <ChartLegend />}
          <ChartYAxis />
          <ChartPlot>
            <ChartGrid />
            <ChartCursor />
            <ChartMarks />
            <ChartTooltip>
              {(tip) => {
                const cards = cardsIn(tip.title)
                return (
                  <>
                    <ChartTooltipLabel>
                      {name(tip.title)} · {labels.copies(cards.reduce((sum, c) => sum + c.quantity, 0))}
                    </ChartTooltipLabel>
                    {cards.map(({ card, quantity }) => (
                      <ChartTooltipItem key={card._id} value={seriesOf(card.type)}>
                        <span data-indicator="" />
                        <span className="flex items-center gap-1.5">
                          {baseName(card.name)}
                          {card.domains?.filter((d) => d in DOMAIN_ICONS).map((d) => <DomainIcon key={d} domain={d} size={14} />)}
                        </span>
                        <Roll text={"×" + quantity} />
                      </ChartTooltipItem>
                    ))}
                  </>
                )
              }}
            </ChartTooltip>
          </ChartPlot>
          <ChartXAxis />
        </>
      )}
    </Chart>
  )
}

/** A split of the copies as a table: a row per kind (type or colour), a column per zone, each cell its copies and share.
    A two-colour card counts in both colours, so colours can add up past 100%. */
function MixTable({
  title,
  head,
  zones,
  rows,
}: {
  title: string
  head: string
  zones: ZoneStats[]
  rows: { key: string; label: React.ReactNode; copies: (s: DeckStatsOf<DraftLine>) => number }[]
}) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-3">
      <h4 data-deck-label="">{title}</h4>
      {/* data-stats-mix: numbers right-aligned in tabular figures, shares quieter (globals.css). */}
      <Table aria-label={title} data-stats-mix="">
        <TableHeader>
          <TableRow>
            <TableHead>{head}</TableHead>
            {zones.map((z) => (
              <TableHead key={z.label}>{z.label}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.key}>
              <TableCell>{r.label}</TableCell>
              {zones.map(({ label, stats }) => {
                const n = r.copies(stats)
                return (
                  <TableCell key={label}>
                    {n === 0 ? (
                      <span data-share="">–</span>
                    ) : (
                      <>
                        {n} <span data-share="">{Math.round((n / stats.copies) * 100)}%</span>
                      </>
                    )}
                  </TableCell>
                )
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  )
}

/** A topic of the stats (costs, card mix, units): its title, then its metrics. Sections are set apart by a rule and
    space (globals.css); a metric's main deck and sideboard sit close, side by side. */
function StatsSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} data-stats-section="" className="flex flex-col gap-6">
      <h3 data-stats-title="">{title}</h3>
      {children}
    </section>
  )
}

/** One metric for each zone, the main deck beside the sideboard when the pane has room. `aside`: a figure beside the
    zone's name, like its average. */
function Metric({
  title,
  zones,
  aside,
  children,
}: {
  title: string
  zones: ZoneStats[]
  aside?: (s: DeckStatsOf<DraftLine>) => string
  children: (s: DeckStatsOf<DraftLine>) => React.ReactNode
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h4 data-deck-label="">{title}</h4>
      <div className="grid gap-x-10 gap-y-6 @2xl:grid-cols-2">
        {zones.map(({ label, stats }) => (
          <div key={label} role="group" aria-label={`${title}: ${label}`} className="flex min-w-0 flex-col gap-2">
            <p data-deck-label="sub">
              {label}
              {stats.copies > 0 && aside && <span data-deck-count="">{aside(stats)}</span>}
            </p>
            {stats.copies === 0 ? <p data-stats-about="">{labels.noStatsYet}</p> : children(stats)}
          </div>
        ))}
      </div>
    </section>
  )
}

/** The deck's numbers by topic, each metric's main deck (its chosen champion in) beside the sideboard. The viewer leaves
    out an empty sideboard, as it does in the card view. */
function DeckStats({ draft, viewOnly }: { draft: DeckDraft; viewOnly?: boolean }) {
  const linesIn = (zones: DeckZone[]) => draft.lines.filter((l) => zones.includes(l.zone))
  const zones: ZoneStats[] = [
    { label: "Main deck", stats: deckStats(linesIn(["champion", "main"])) },
    { label: "Sideboard", stats: deckStats(linesIn(["side"])) },
  ].filter((z) => !(viewOnly && z.label === "Sideboard" && z.stats.copies === 0))
  const hasUnits = zones.some((z) => z.stats.types.find((t) => t.type === "Unit")!.copies > 0)
  return (
    // data-deck-stats: the charts' height and the sections' look (globals.css). Columns follow the pane, not the window.
    <div data-deck-stats="" className={panelScroll(viewOnly)}>
      <div className="flex flex-col gap-10 pb-4">
        {zones.some((z) => z.stats.unsynced) && <Note>{labels.costsNotSynced}</Note>}
        <StatsSection title={labels.statsCosts}>
          <Metric title={labels.energyCurve} zones={zones} aside={(s) => labels.average(one(s.averageEnergy))}>
            {(s) => <CardsChart data={s.energy} categoryKey="cost" config={TYPE_SERIES} stacked name={(c) => `${c} energy`} />}
          </Metric>
          <Metric title={labels.powerCurve} zones={zones} aside={(s) => labels.average(one(s.averagePower))}>
            {(s) => <CardsChart data={s.power} categoryKey="cost" config={POWER_SERIES} name={(c) => `${c} power`} />}
          </Metric>
        </StatsSection>
        <StatsSection title={labels.statsMix}>
          {/* Two small tables side by side: comparing main deck and sideboard is a glance along a row. */}
          <div className="grid items-start gap-x-10 gap-y-8 @2xl:grid-cols-2">
            <MixTable
              title={labels.cardTypes}
              head="Type"
              zones={zones}
              rows={CARD_TYPES.map((type) => ({ key: type, label: TYPE_SERIES[type].label, copies: (s) => s.types.find((t) => t.type === type)!.copies }))}
            />
            <MixTable
              title={labels.cardColours}
              head="Colour"
              zones={zones}
              rows={[...DOMAINS, "Colorless"]
                .filter((d) => zones.some((z) => z.stats.domains.some((x) => x.domain === d)))
                .map((d) => ({
                  key: d,
                  label: (
                    <span className="flex items-center gap-2">
                      {d in DOMAIN_ICONS && <DomainIcon domain={d} />}
                      {d}
                    </span>
                  ),
                  copies: (s) => s.domains.find((x) => x.domain === d)?.copies ?? 0,
                }))}
            />
          </div>
        </StatsSection>
        {hasUnits && (
          <StatsSection title={labels.statsUnits}>
            <Metric title={labels.unitMight} zones={zones}>
              {(s) => <CardsChart data={s.might} categoryKey="value" config={MIGHT_SERIES} name={(c) => `${c} might`} />}
            </Metric>
          </StatsSection>
        )}
      </div>
    </div>
  )
}

/** The chance of seeing each main-deck card from a fresh shuffle: in the opening hand, and by `turn` at `draws` a turn.
    No mulligan counted. The chosen champion starts in its own zone, so it's never drawn. */
function FreshOdds({ main, turn, draws }: { main: DraftLine[]; turn: number; draws: number }) {
  const cards = [...Map.groupBy(main, (l) => l.card._id).values()]
    .map((lines) => ({ card: lines[0].card, copies: lines.reduce((sum, l) => sum + l.quantity, 0) }))
    .sort((a, b) => b.copies - a.copies || a.card.name.localeCompare(b.card.name))
  const deck = cards.reduce((sum, c) => sum + c.copies, 0)
  // From a fresh shuffle the odds depend only on a card's copies, so cards with as many copies share a row: the number
  // reads as what it is (per card, by copies) instead of the same figure repeated down a list.
  const groups = [...Map.groupBy(cards, (c) => c.copies)]
  return (
    <OddsTable
      label={labels.freshShuffle}
      head="Copies"
      grouped
      columns={[labels.openingHand, labels.byTurn(turn)]}
      rows={groups.map(([copies, group]) => ({
        key: String(copies),
        label: (
          <>
            <span data-odds-group="">{labels.copiesEach(copies, group.length)}</span>
            <ul aria-label={labels.copiesEach(copies, group.length)} data-odds-cards="" className="flex flex-col gap-1">
              {group.map(({ card }) => (
                <li key={card._id}>
                  <NameWithColours name={baseName(card.name)} card={card} />
                </li>
              ))}
            </ul>
          </>
        ),
        cells: [percent(chanceToDraw(deck, copies, HAND_SIZE)), percent(chanceToDraw(deck, copies, HAND_SIZE + turn * draws))],
      }))}
    />
  )
}

const percent = (p: number) => `${Math.round(p * 100)}%`

/** A table of odds or counts, in the stats' tabular look (data-stats-mix): a row per card or rune, a column per turn. */
function OddsTable({
  label,
  head,
  columns,
  rows,
  grouped,
  rowPreview,
}: {
  label: string
  head: string
  columns: string[]
  rows: { key: string; label: React.ReactNode; cells: string[] }[]
  /** Rows of several lines (a group and its cards): figures sit level with the group's first line (globals.css). */
  grouped?: boolean
  /** Resting anywhere on a row lifts its card, not only on its name (globals.css). */
  rowPreview?: boolean
}) {
  return (
    <section aria-label={label} className="flex min-w-0 flex-col gap-3">
      <h4 data-deck-label="">{label}</h4>
      <Table aria-label={label} data-stats-mix="" data-odds-grouped={grouped ? "" : undefined} data-row-preview={rowPreview ? "" : undefined}>
        <TableHeader>
          <TableRow>
            <TableHead>{head}</TableHead>
            {columns.map((c) => (
              <TableHead key={c}>{c}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.key}>
              <TableCell>{r.label}</TableCell>
              {r.cells.map((c, i) => (
                <TableCell key={i}>{c}</TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  )
}

/** A card's name with its colours, for the odds tables. */
function NameWithColours({ name, card }: { name: string; card: DraftLine["card"] }) {
  return (
    // data-odds-name: resting on the name lifts the card to the left, over the hand, never over the list (globals.css).
    // The same 320px image the deck's cards load, so it's usually cached.
    <span data-odds-name="">
      <CardArt src={card.imageUrl} preview={LARGE_PREVIEW}>
        <span className="flex items-center gap-2">
          {name}
          {card.domains?.filter((d) => d in DOMAIN_ICONS).map((d) => <DomainIcon key={d} domain={d} size={14} />)}
        </span>
      </CardArt>
    </span>
  )
}

/** An opening hand off the shuffled main deck (the chosen champion stays out, in its zone), with a mulligan of up to
    two, and the runes channelled on turn 1 off the shuffled rune deck (two going first, three on the draw). Beside them,
    the odds of drawing each card still in the deck by the next turns and the runes to expect by then. The hand's
    controls lead the hand; the draws per turn head the odds, the only thing they change. */
function SampleHand({ draft, onTable, viewOnly }: { draft: DeckDraft; onTable?: boolean; viewOnly?: boolean }) {
  const main = draft.lines.filter((l) => l.zone === "main")
  const runeDeck = draft.lines.filter((l) => l.zone === "rune")
  const hand = useSampleHand(main, runeDeck, (c) => c._id)
  const [picked, setPicked] = useState<number[]>([])
  const [onTheDraw, setOnTheDraw] = useState(false)
  // The odds for the hand dealt, or for any game from a fresh shuffle by a turn of the reader's choosing.
  const [oddsFor, setOddsFor] = useState<"hand" | "game">("hand")
  const [byTurn, setByTurn] = useState(3)
  // The runes channelled on turn 1, off the top of the shuffled rune deck.
  const firstRunes = hand.runes.slice(0, runesBy(1, onTheDraw))
  const [draws, setDraws] = useState(1)
  const odds = drawOdds(hand, draws, (c) => c._id, (c) => c.name)
  const runeLines = [...Map.groupBy(runeDeck, (l) => l.card._id).values()]
  const runeTotal = runeLines.flat().reduce((sum, l) => sum + l.quantity, 0)
  if (hand.hand.length === 0) return <EmptyNote>{labels.noHandYet}</EmptyNote>
  const toggle = (id: number) =>
    setPicked(picked.includes(id) ? picked.filter((p) => p !== id) : picked.length < MULLIGAN_MAX ? [...picked, id] : picked)
  const handCard = ({ id, card }: (typeof hand.hand)[number]) => {
    const on = picked.includes(id)
    const press = {
      checked: on,
      "aria-pressed": hand.mulliganed ? undefined : on,
      "aria-label": hand.mulliganed ? card.name : labels.pickForMulligan(card.name),
      onClick: () => !hand.mulliganed && toggle(id),
    }
    return <li key={id}>{onTable ? <TableCard card={card} seed={`hand${id}`} {...press} /> : <CardStamp card={card} large {...press} />}</li>
  }
  return (
    <DeckCardCap className={panelScroll(viewOnly)}>
      {/* One column scrolls as a whole; at two columns the panel never grows past the window, and each column (the hand,
          the draw odds) scrolls inside it. */}
      <div className="grid items-start gap-x-10 gap-y-10 pb-4 @3xl:h-full @3xl:grid-cols-[2fr_1fr] @3xl:grid-rows-[minmax(0,1fr)] @3xl:pb-0">
        <section
          aria-label={labels.openingHand}
          className="flex min-w-0 flex-col gap-4 @3xl:-m-1 @3xl:max-h-full @3xl:overflow-y-auto @3xl:overscroll-contain @3xl:p-1 @3xl:pb-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() => {
                hand.newHand()
                setPicked([])
              }}
            >
              <ShuffleIcon aria-hidden="true" />
              {/* Only the icon on a phone, so the mulligan key and the turn order still share its line. */}
              <span className="max-sm:sr-only">{labels.newHand}</span>
            </Button>
            <Button
              disabled={hand.mulliganed || picked.length === 0}
              onClick={() => {
                hand.mulligan(picked)
                setPicked([])
              }}
            >
              <RefreshCwIcon aria-hidden="true" />
              {hand.mulliganed ? labels.mulliganUsed : labels.mulligan(picked.length)}
            </Button>
            {/* Who goes first sets the runes on turn 1: the player on the draw channels one more. One of two, so a switch,
                short enough to share the line with the hand's keys on a phone. */}
            <SegmentedControl
              aria-label={labels.turnOrder}
              value={onTheDraw ? "draw" : "first"}
              onValueChange={(v) => setOnTheDraw(v === "draw")}
              className="ml-auto"
            >
              <SegmentedControlItem value="first" title={labels.goingFirst}>
                {labels.goingFirstShort}
              </SegmentedControlItem>
              <SegmentedControlItem value="draw" title={labels.onTheDraw}>
                {labels.onTheDrawShort}
              </SegmentedControlItem>
            </SegmentedControl>
          </div>
          {onTable ? (
            // Turn 1 on the table: the card drawn, then the runes channelled, set down beside the hand.
            <Playmat label={labels.handOnTable} close>
              <div className="flex flex-col gap-5">
                <MatZone label={labels.openingHand} lie="apart" deal>
                  {hand.hand.map(handCard)}
                </MatZone>
                <MatZone label={labels.firstTurn} lie="apart">
                  {[...hand.library.slice(0, draws), ...firstRunes].map(({ id, card }) => (
                    <li key={id}>
                      <TableCard card={card} seed={`turn${id}`} />
                    </li>
                  ))}
                </MatZone>
              </div>
            </Playmat>
          ) : (
            // data-sample-hand: a larger check, and a picked card rising out of the hand (globals.css). The top padding
            // keeps a risen card inside the panel.
            <ul aria-label={labels.openingHand} data-sample-hand="" className="grid grid-cols-[repeat(4,minmax(0,var(--deck-card,6.5rem)))] gap-3 pt-3">
              {hand.hand.map(handCard)}
            </ul>
          )}
          <p data-stats-about="">
            {hand.mulliganed
              ? labels.mulliganedToBottom(hand.bottom.map((c) => baseName(c.card.name)))
              : labels.pickToMulligan}
          </p>
          {/* Turn 1: the card(s) drawn off the top of the deck after the hand (and any mulligan), then the runes
              channelled, each half a hand card wide: a supporting row under the hand. Keyed by card, so a mulligan or a
              new hand deals them in again (data-turn-one, globals.css). */}
          {!onTable && <section aria-label={labels.firstTurn} className="flex flex-col gap-2">
            <h4 data-deck-label="">{labels.firstTurn}</h4>
            <ul aria-label={labels.firstTurn} data-turn-one="" className="grid grid-cols-[repeat(4,minmax(0,calc(var(--deck-card,6.5rem)/2)))] gap-3">
              {hand.library.slice(0, draws).map(({ id, card }) => (
                <li key={id} data-turn-art="" title={card.name}>
                  <CardArt src={card.imageUrl} size={112} preview={LARGE_PREVIEW} zoom={false} className="h-auto w-full" />
                  <span className="sr-only">{labels.drawnCard(card.name)}</span>
                </li>
              ))}
              {firstRunes.map(({ id, card }) => (
                <li key={id} data-turn-art="" title={card.name}>
                  <CardArt src={card.imageUrl} size={112} preview={LARGE_PREVIEW} zoom={false} className="h-auto w-full" />
                  <span className="sr-only">{card.name}</span>
                </li>
              ))}
            </ul>
          </section>}
        </section>
        <section
          aria-label={labels.drawOddsTitle}
          className="flex min-w-0 flex-col gap-5 @3xl:-m-1 @3xl:max-h-full @3xl:overflow-y-auto @3xl:overscroll-contain @3xl:p-1 @3xl:pb-4"
        >
          {/* The title and the switch share a line; the switch wraps under the title only where the panel is too narrow. */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h3 data-stats-title="">{labels.drawOddsTitle}</h3>
            <div role="group" aria-label={labels.oddsFor} className="flex gap-1">
              {(["hand", "game"] as const).map((v) => (
                <Button key={v} size="sm" variant={oddsFor === v ? "primary" : "default"} aria-pressed={oddsFor === v} onClick={() => setOddsFor(v)}>
                  {v === "hand" ? labels.oddsThisHand : labels.oddsAnyGame}
                </Button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <Copies label={labels.drawsPerTurn} value={draws} onValueChange={setDraws} min={1} max={MAX_DRAWS_PER_TURN} />
            {oddsFor === "game" && <Copies label={labels.seeByTurn} value={byTurn} onValueChange={setByTurn} min={1} max={10} />}
          </div>
          {oddsFor === "game" ? (
            <FreshOdds main={main} turn={byTurn} draws={draws} />
          ) : (
            <OddsTable
              label={labels.drawOdds}
              head="Card"
              rowPreview
              columns={TURNS.map(labels.byTurn)}
              rows={odds.map((o) => ({
                key: o.card._id,
                label: (
                  <NameWithColours name={`${baseName(o.card.name)} ×${o.copies}`} card={o.card} />
                ),
                cells: o.chances.map(percent),
              }))}
            />
          )}
          {runeTotal > 0 && (
            <OddsTable
              label={labels.expectedRunes}
              head="Rune"
              columns={TURNS.map(labels.byTurn)}
              rows={runeLines.map((lines) => {
                const copies = lines.reduce((sum, l) => sum + l.quantity, 0)
                return {
                  key: lines[0].card._id,
                  label: <NameWithColours name={`${baseName(lines[0].card.name)} ×${copies}`} card={lines[0].card} />,
                  cells: TURNS.map((t) => one(expectedRunes(runeTotal, copies, runesBy(t, onTheDraw)))),
                }
              })}
            />
          )}
        </section>
      </div>
    </DeckCardCap>
  )
}

/** A deck panel's scrolling: inside the panel where it has a height (the viewer's dialog, the builder from lg up); below
    that in the builder the page scrolls, as a scroll box there would catch swipes and keep the page still. */
const panelScroll = (viewOnly?: boolean) =>
  cn("@container -m-1 min-h-0 flex-1 p-1", viewOnly ? "overflow-y-auto overscroll-contain" : "lg:overflow-y-auto lg:overscroll-contain")

/** A deck panel whose cards stay no larger than a full deck's would in it (--deck-card, a card's width), as the
    viewer's whole-deck view sizes them. Only from lg up, where the panel has a height of its own; below, the page
    scrolls and the 6.5rem default holds. */
function DeckCardCap({ className, children }: { className: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const box = useBoxSize(ref)
  // Never under the builder's smallest deck card (5.25rem), which its narrow deck panel would otherwise go below.
  const cap = useMinWidth(1024) && box.height > 0 ? Math.max(84, fullDeckCardHeight(box.width, box.height) * PORTRAIT) : 0
  return (
    <div ref={ref} data-deck-stats="" className={className} style={cap ? ({ "--deck-card": `${cap}px` } as React.CSSProperties) : undefined}>
      {children}
    </div>
  )
}

/** Deck | Stats | Sample hand, for the builder's deck card and the viewer. "Deck", not "Cards": the builder's browser has a Cards tab. */
const DECK_TABS = [
  { value: "cards", label: "Deck" },
  { value: "stats", label: "Stats" },
  { value: "hand", label: "Sample hand" },
] as const

/** Puts the deck (and the sample hand) on the table, or back. Beside the tabs: it holds across them. */
function TableToggle({ pane }: { pane: ReturnType<typeof useDeckPaneView> }) {
  return (
    <Tip label={labels.onTheTable}>
      <Button
        size="icon-sm"
        variant={pane.onTable ? "primary" : "default"}
        aria-pressed={pane.onTable}
        aria-label={labels.onTheTable}
        onClick={() => pane.setOnTable(!pane.onTable)}
      >
        <GalleryHorizontalEndIcon aria-hidden="true" />
      </Button>
    </Tip>
  )
}

function DeckTabList() {
  return (
    <TabsList aria-label={labels.deckTabs}>
      {DECK_TABS.map((t) => (
        <TabsTab key={t.value} value={t.value}>
          {t.label}
        </TabsTab>
      ))}
    </TabsList>
  )
}

type BuilderSide = "browse" | "deck"

/** Below lg the builder shows one side at a time, the cards to add or the deck, switched by a key that stays at the top
    of the window. The deck's key counts its cards and the count swells as one goes in (data-bump, globals.css), so an
    add reads without leaving the cards. Each side keeps its own scroll, so a look at the deck doesn't lose the place. */
function useBuilderSide() {
  const [side, setSide] = useState<BuilderSide>("browse")
  const anchor = useRef<HTMLDivElement>(null)
  const scrolls = useRef<Record<BuilderSide, number>>({ browse: 0, deck: 0 })
  const page = () => anchor.current?.closest("main")
  useLayoutEffect(() => {
    const main = page()
    if (main) main.scrollTop = scrolls.current[side]
  }, [side])
  return {
    side,
    anchor,
    show(next: BuilderSide) {
      const main = page()
      if (main) scrolls.current[side] = main.scrollTop
      setSide(next)
    },
  }
}

function BuilderSwitch({ side, show, count }: { side: BuilderSide; show: (next: BuilderSide) => void; count: number }) {
  const bump = useBump<HTMLSpanElement>(count)
  return (
    <SegmentedControl aria-label={labels.builderSide} value={side} onValueChange={(v) => show(v as BuilderSide)} className="w-full">
      <SegmentedControlItem value="browse" className="flex-1">
        {labels.builderBrowse}
      </SegmentedControlItem>
      <SegmentedControlItem value="deck" className="flex-1">
        <span ref={bump} className="flex items-center gap-2">
          {labels.builderDeck}
          <Badge data-count="">
            <Roll text={String(count)} />
          </Badge>
        </span>
      </SegmentedControlItem>
    </SegmentedControl>
  )
}

/** The builder, started from the saved deck (or empty for a new one). */
function DeckBuilder({ deck }: { deck?: Deck }) {
  const draft = useDeckDraft(deck)
  const pane = useDeckPaneView()
  const router = useRouter()
  const [reviewing, setReviewing] = useState(false)
  const { side, anchor, show } = useBuilderSide()
  return (
    <>
      <PageHeader
        title={draft.title}
        rename={{ label: labels.renameDeck, value: draft.name, onChange: draft.setName }}
        actions={
          <FloatingActions>
            <ImportDialog draft={draft} />
            <Button render={<Link href="/decks" />}>
              <XIcon aria-hidden="true" className="lg:hidden" />
              <span className="max-lg:sr-only">Cancel</span>
            </Button>
            {/* Straight to saving only when every copy is available and within the collection; otherwise a look over first. */}
            <Button
              variant="primary"
              onClick={async () => (draft.toReview.length ? setReviewing(true) : (await draft.save()) && router.push("/decks"))}
            >
              {labels.saveDeck}
            </Button>
            {reviewing && (
              <ReviewStatuses
                draft={draft}
                title={labels.reviewSaveTitle}
                intro="These cards aren't all in your hands (available or borrowed), or the deck counts more copies than you have. Check each against your collection, then save."
                confirm={labels.saveDeck}
                onClose={async (deck) => {
                  setReviewing(false)
                  if (deck && (await draft.save(deck))) router.push("/decks")
                }}
              />
            )}
          </FloatingActions>
        }
      />
      <ErrorAlert message={draft.error} />
      {/* Below lg, one side at a time under the switch (useBuilderSide); the column lets the switch stick to the top while
          either side scrolls. From lg up the column steps aside (contents) and both sides show. */}
      <div ref={anchor} className="flex min-w-0 flex-col gap-4 lg:contents">
        <div className="sticky top-0 z-30 lg:hidden">
          <BuilderSwitch side={side} show={show} count={draft.lines.reduce((sum, l) => sum + l.quantity, 0)} />
        </div>
      {/* From lg up, browsing takes two thirds of the window and the deck one: they share its leftover height,
          browsing scrolls inside, and the deck's small stamps are sized to show whole. */}
      {/* minmax(0,1fr): on a phone the column is the screen's width, not the widest thing in it (the browse tabs scroll instead). */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:min-h-0 lg:grid-cols-[3fr_2fr] lg:grid-rows-[minmax(0,1fr)]">
        <Card className={cn("min-h-0", side !== "browse" && "max-lg:hidden")}>
          <CardContent className="flex min-h-0 flex-1 flex-col">
            <Browser draft={draft} />
          </CardContent>
        </Card>
        <Card className={cn("min-h-0", side !== "deck" && "max-lg:hidden")}>
          {/* contents: the tabs wrap the card's header and body without boxing them, so the card lays them out as before. */}
          <Tabs defaultValue="cards" className="contents">
            <CardHeader>
              <CardTitle>{labels.deckCards}</CardTitle>
              <CardAction className="flex items-center gap-2">
                <DeckTabList />
                <TableToggle pane={pane} />
              </CardAction>
            </CardHeader>
            <CardContent className="flex min-h-0 flex-1 flex-col">
              <TabsPanel value="cards" className="flex min-h-0 flex-1 flex-col">
                <DeckPane draft={draft} pane={pane} />
              </TabsPanel>
              <TabsPanel value="stats" className="flex min-h-0 flex-1 flex-col">
                <DeckStats draft={draft} />
              </TabsPanel>
              <TabsPanel value="hand" className="flex min-h-0 flex-1 flex-col">
                <SampleHand draft={draft} onTable={pane.onTable} />
              </TabsPanel>
            </CardContent>
          </Tabs>
        </Card>
      </div>
      </div>
      <FloatingActionsRoom />
    </>
  )
}

function SignedOut() {
  return (
    <EmptyState title="Sign in to build and keep your decks." media={<Image src={mark} alt="" width={160} height={160} priority />}>
      <SignIn />
    </EmptyState>
  )
}

/** /decks/new builds a new deck; /decks/<id> edits one of the member's own. */
export function DeckBuilderPage({ id }: { id: string }) {
  const session = useSession()
  const { loading, decks } = useMyDecks()
  if (session.loading) return <EmptyState title="Loading…" />
  if (!session.signedIn) return <SignedOut />
  if (id === "new") return <DeckBuilder />
  if (loading) return <EmptyState title="Loading…" />
  const deck = decks.find((d) => d._id === id)
  if (!deck)
    return (
      <EmptyState title="That deck isn't one of yours, or it's gone.">
        <Button render={<Link href="/decks" />}>Back to decks</Button>
      </EmptyState>
    )
  // Keyed: opening another deck starts its builder afresh.
  return <DeckBuilder key={deck._id} deck={deck} />
}

/** The open deck is in the URL (?deck=<id>), so a reload keeps it open and its link can be shared. Opening adds a
    history step, so Back closes it; closing takes that step back, or, opened from a link, just drops the deck. */
function useOpenDeck() {
  const params = useSearchParams()
  const router = useRouter()
  const pushed = useRef(false)
  const withDeck = (id: string | null) => {
    const next = new URLSearchParams(params)
    if (id) next.set("deck", id)
    else next.delete("deck")
    return `?${next}`
  }
  return {
    id: params.get("deck"),
    open: (id: string) => {
      pushed.current = true
      router.push(withDeck(id), { scroll: false })
    },
    close: () => {
      if (pushed.current) router.back()
      else router.replace(withDeck(null), { scroll: false })
      pushed.current = false
    },
  }
}

/** The deck the URL names, across the whole window, to look over: the member's own (the builder's deck pane with its
    filters and views, where cards can change status, saved straight away, but not come or go) or anyone's public one,
    only to look at. */
function DeckViewer({ deck: url }: { deck: ReturnType<typeof useOpenDeck> }) {
  // The last deck asked for stays loaded after closing, so the sheet slides away with it still in it.
  const [id, setId] = useState(url.id)
  if (url.id && url.id !== id) setId(url.id)
  const deck = useDeck(id)
  return (
    <Dialog open={url.id !== null && deck !== undefined} onOpenChange={(open) => !open && url.close()}>
      <DialogBackdrop />
      {deck ? (
        <DialogContent data-sheet="full" className="flex flex-col">
          <DialogClose variant="icon" />
          {/* Keyed: another deck starts afresh. */}
          <DeckView key={deck._id} deck={deck} title={deckTitle(deck.name, deckLines(deck))} />
        </DialogContent>
      ) : (
        <DialogContent>
          <DialogClose variant="icon" />
          <DialogHeader>
            <DialogTitle>{labels.deckNotShown}</DialogTitle>
            <DialogDescription>Its owner may have made it private. Ask them for it again.</DialogDescription>
          </DialogHeader>
        </DialogContent>
      )}
    </Dialog>
  )
}

function DeckView({ deck, title }: { deck: Deck; title: string }) {
  const draft = useDeckDraft(deck)
  const pane = useDeckPaneView()
  const [tab, setTab] = useState("cards")
  // On a phone the deck's actions are icons (named by tooltips) at the end of the tab row, leaving the title its own line.
  const roomy = useMinWidth(640)
  const edit = (
    <Button size={roomy ? "sm" : "icon-lg"} aria-label={labels.editDeck(title)} render={<Link href={`/decks/${deck._id}`} />}>
      <PencilIcon aria-hidden="true" />
      {roomy && "Edit deck"}
    </Button>
  )
  const actions = (
    <>
      <ExportDialog deck={deck} title={title} lines={draft.lines} compact={roomy ? undefined : "icon-lg"} />
      {deck.mine && (roomy ? edit : <Tip label="Edit deck">{edit}</Tip>)}
    </>
  )
  return (
    // data-deck-viewer: the viewer's larger counts and tags (globals.css).
    <div data-deck-viewer="" className="flex min-h-0 flex-1 flex-col gap-4">
      {/* The header keeps clear of the corner close key; on a wide window the title and the deck's actions share its
          line. The tabs start a line of their own under the title's left edge, the description beside them only with the
          deck showing: it's about changing cards. */}
      <Tabs value={tab} onValueChange={(v) => setTab(v as string)} className="contents">
        <DialogHeader>
          <div className="flex items-start gap-3">
            {/* data-deck-title: the page title's display face, and its offset level with the actions (globals.css). */}
            <DialogTitle data-deck-title="" className="min-w-0 flex-1">
              {title}
            </DialogTitle>
            {/* Level with the 28px close key, from 14px down. */}
            {roomy && <div className="-mt-1.5 flex shrink-0 gap-2">{actions}</div>}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-3">
            <DeckTabList />
            <TableToggle pane={pane} />
            {/* A phone has no room for it beside the cards; screen readers still get it. */}
            {!deck.mine ? (
              <DialogDescription className="max-sm:sr-only">{labels.deckBy(deck.owner)}</DialogDescription>
            ) : (
              tab === "cards" && (
                <DialogDescription className="max-sm:sr-only">
                  Change a card&apos;s status here, like marking it arrived. To add or take out cards, edit the deck.
                </DialogDescription>
              )
            )}
            {!roomy && <div className="ml-auto flex shrink-0 gap-2">{actions}</div>}
          </div>
        </DialogHeader>
        <ErrorAlert message={draft.error} />
        <TabsPanel value="cards" className="flex min-h-0 flex-1 flex-col">
          <DeckPane draft={draft} pane={pane} viewOnly />
        </TabsPanel>
        <TabsPanel value="stats" className="flex min-h-0 flex-1 flex-col">
          <DeckStats draft={draft} viewOnly />
        </TabsPanel>
        <TabsPanel value="hand" className="flex min-h-0 flex-1 flex-col">
          <SampleHand draft={draft} onTable={pane.onTable} viewOnly />
        </TabsPanel>
      </Tabs>
    </div>
  )
}

/** A deck's exports, a tab each: the sectioned list, a buy list and the deck code other deck sites read. */
const EXPORTS = [
  { value: "text", label: labels.deckList, about: "The deck as text, ready to paste into a deck tool or back into an import." },
  { value: "buyList", label: "Buy list", about: "Every card once, its copies across the whole deck (sideboard, runes and battlefields too) added up." },
  { value: "code", label: "Deck code", about: "The code Piltover Archive and other Riftbound deck sites import." },
] as const

/** `compact` (the decks list, the viewer on a phone): the key is just its icon at that size, named by a tooltip. */
function ExportDialog({ deck, title, lines, compact }: { deck: Deck; title: string; lines: DraftLine[]; compact?: "icon-sm" | "icon-lg" }) {
  // A new key each opening starts the dialog afresh: the deck list, nothing copied yet.
  const [opened, setOpened] = useState(0)
  const trigger = (
    <DialogTrigger render={<Button size={compact ?? "sm"} aria-label={labels.exportDeck(title)} />}>
      <ShareIcon aria-hidden="true" />
      {!compact && "Share"}
    </DialogTrigger>
  )
  return (
    <Dialog onOpenChange={(open: boolean) => open && setOpened((n) => n + 1)}>
      {compact ? <Tip label="Share">{trigger}</Tip> : trigger}
      <DialogBackdrop />
      <DialogContent className="flex flex-col [--dialog-width:32rem]">
        <DialogClose variant="icon" />
        <ExportFormats key={opened} title={title} lines={lines}>
          <DeckLink deck={deck} />
        </ExportFormats>
      </DialogContent>
    </Dialog>
  )
}

/** The deck's link: its owner makes the deck public (anyone with the link can view it, and it's in the community decks)
    or private again, and a public deck's link copies from here. */
function DeckLink({ deck }: { deck: Deck }) {
  const setPublic = useSetDeckPublic()
  const [copied, setCopied] = useState(false)
  const on = deck.public === true
  const copy = () =>
    navigator.clipboard.writeText(`${location.origin}/decks?deck=${deck._id}`).then(
      () => setCopied(true),
      () => setCopied(false)
    )
  return (
    <Item variant="muted" size="sm">
      <ItemMedia variant="icon">
        <GlobeIcon aria-hidden="true" />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>{on ? labels.publicDeck : labels.privateDeck}</ItemTitle>
        <ItemDescription>{labels.publicDeckAbout(on)}</ItemDescription>
      </ItemContent>
      <ItemActions>
        {deck.mine && (
          <Button size="sm" onClick={() => (setCopied(false), void setPublic(deck, !on))}>
            {on ? labels.makePrivate : labels.makePublic}
          </Button>
        )}
        {on && (
          <Button size="sm" variant="primary" onClick={copy}>
            {copied ? <CheckIcon aria-hidden="true" /> : <LinkIcon aria-hidden="true" />}
            {copied ? "Copied" : labels.copyLink}
          </Button>
        )}
      </ItemActions>
    </Item>
  )
}

/** The deck's exports, a tab each; `children` (its link) sit between the title and the tabs. */
function ExportFormats({ title, lines, children }: { title: string; lines: DraftLine[]; children?: React.ReactNode }) {
  const [format, setFormat] = useState<(typeof EXPORTS)[number]["value"]>("text")
  const [copied, setCopied] = useState(false)
  const [buyStatus, setBuyStatus] = useState<DeckStatus | "">("")
  const exports = useDeckExports(lines, buyStatus || undefined)
  const text = exports[format]
  return (
    <div className="flex flex-col gap-6">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{EXPORTS.find((e) => e.value === format)?.about}</DialogDescription>
      </DialogHeader>
      {children}
      <Tabs
        value={format}
        onValueChange={(v) => {
          setFormat(v as typeof format)
          setCopied(false)
        }}
        className="flex flex-col gap-3"
      >
        <TabsList aria-label={labels.exportFormat}>
          {EXPORTS.map((e) => (
            <TabsTab key={e.value} value={e.value}>
              {e.label}
            </TabsTab>
          ))}
        </TabsList>
        {EXPORTS.map((e) => (
          <TabsPanel key={e.value} value={e.value}>
            {e.value === "code" && exports.codeProblem ? (
              <Note warn>{exports.codeProblem}</Note>
            ) : (
              <div className="flex flex-col gap-3">
                {/* A buy list of only, say, the cards not in the collection: what's left to buy. */}
                {e.value === "buyList" && (
                  <ChoiceSelect
                    label={labels.buyStatus}
                    options={[
                      { value: "", label: "Every card" },
                      ...STATUSES.filter((s) => lines.some((l) => l.status === s.status)).map((s) => ({ value: s.status, label: s.label, icon: <StatusIcon status={s.status} /> })),
                    ]}
                    value={buyStatus}
                    onValueChange={(status) => {
                      setBuyStatus(status)
                      setCopied(false)
                    }}
                  />
                )}
                <Field>
                  <FieldLabel className="sr-only">{e.label}</FieldLabel>
                  <Textarea value={exports[e.value]} readOnly />
                </Field>
              </div>
            )}
          </TabsPanel>
        ))}
      </Tabs>
      <DialogFooter>
        <Button
          variant="primary"
          disabled={!text}
          onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => setCopied(false))}
        >
          {copied && <CheckIcon aria-hidden="true" />}
          {copied ? "Copied" : labels.copyExport(EXPORTS.find((e) => e.value === format)!.label)}
        </Button>
      </DialogFooter>
    </div>
  )
}

function DeleteDeckDialog({ title, onDelete }: { title: string; onDelete: () => void }) {
  return (
    <Dialog>
      <Tip label="Delete">
        <DialogTrigger render={<Button size="icon-sm" variant="destructive" aria-label={labels.deleteDeck(title)} />}>
          <Trash2Icon aria-hidden="true" />
        </DialogTrigger>
      </Tip>
      <DialogBackdrop />
      <DialogContent>
        <div className="flex flex-col gap-6">
          <DialogHeader>
            <DialogTitle>Delete {title}?</DialogTitle>
            <DialogDescription>The list goes for good. Your collection and loans stay as they are.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button />}>Keep it</DialogClose>
            <DialogClose render={<Button variant="destructive" onClick={onDelete} />}>Delete deck</DialogClose>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** One saved deck. A click anywhere on the row opens the viewer, except on the row's own buttons and links or inside
    a dialog (React events bubble out of portals). Without `onDelete` it's someone's public deck in the community list:
    its owner instead of where its cards are, and only viewing and exporting. */
function DeckRow({ deck, onOpen, onDelete }: { deck: Deck; onOpen: () => void; onDelete?: () => void }) {
  const lines = deckLines(deck)
  const title = deckTitle(deck.name, lines)
  const legend = lines.find((l) => l.zone === "legend")?.card
  const total = lines.filter((l) => l.zone === "main" || l.zone === "champion").reduce((sum, l) => sum + l.quantity, 0)
  const away = statusCounts(lines)
  const { problems } = deckIssues(lines)
  return (
    <TableRow
      data-clickable=""
      onClick={(event) => {
        const target = event.target as Element
        if (event.currentTarget.contains(target) && !target.closest("button, a, input")) onOpen()
      }}
    >
      <TableCell data-col="main">
        <Item className="sm:min-w-56">
          {legend && (
            <ItemMedia>
              <CardArt src={legend.imageUrl} size={32} />
            </ItemMedia>
          )}
          <ItemContent>
            <ItemTitle className="block max-w-full truncate" title={title}>
              {title}
            </ItemTitle>
            <ItemDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {!onDelete && `${deck.owner} · `}
              {total} / 40 cards · {formatDate(deck.updatedAt)}
              {/* Saved unfinished or illegal: it says so, and why on hover. */}
              {problems.length > 0 && (
                <Badge variant="destructive" title={problems.join(". ")}>
                  {labels.invalidDeck}
                </Badge>
              )}
            </ItemDescription>
          </ItemContent>
        </Item>
      </TableCell>
      <TableCell data-label="Colours">
        <Domains domains={legend?.domains} />
      </TableCell>
      {onDelete && (
      <TableCell data-label="Not in hand">
        <span className="flex flex-wrap gap-1">
          {away.size === 0 ? (
            <Badge variant="outline">All in hand</Badge>
          ) : (
            // A tag per status, its count and icon in the status's colour; the name on hover, the whole to screen readers.
            STATUSES.filter((s) => away.has(s.status)).map(({ status, label }) => {
              const Icon = STATUS_ICONS[status]
              return (
                <Tip key={status} label={label}>
                  <Badge data-status={status} role="img" aria-label={`${label}: ${away.get(status)}`}>
                    <span data-tag-count="">{away.get(status)}</span>
                    <Icon aria-hidden="true" />
                  </Badge>
                </Tip>
              )
            })
          )}
        </span>
      </TableCell>
      )}
      <TableCell data-col="end">
        <span className="flex gap-1">
          {/* A phone opens the viewer by tapping the row, which leaves the row's actions room. */}
          <Tip label="View">
            <Button size="icon-sm" variant="primary" className="max-sm:hidden" aria-label={labels.viewDeck(title)} onClick={onOpen}>
              <EyeIcon aria-hidden="true" />
            </Button>
          </Tip>
          {onDelete && (
            <Tip label="Edit">
              <Button size="icon-sm" aria-label={labels.editDeck(title)} render={<Link href={`/decks/${deck._id}`} />}>
                <PencilIcon aria-hidden="true" />
              </Button>
            </Tip>
          )}
          <ExportDialog deck={deck} title={title} lines={lines} compact="icon-sm" />
          {onDelete && <DeleteDeckDialog title={title} onDelete={onDelete} />}
        </span>
      </TableCell>
    </TableRow>
  )
}

/** A list of decks, each opening in the viewer. `onDelete`: the member's own, with where their cards are and editing. */
function DeckList({ label, decks, onOpen, onDelete }: { label: string; decks: Deck[]; onOpen: (deck: Deck) => void; onDelete?: (deck: Deck) => void }) {
  return (
    // data-labels="sr": on a phone the colours and tags speak for themselves, so their column names go to screen readers
    // only and the row's actions fit beside them, two lines in all (globals.css).
    <Table aria-label={label} data-flow="" data-labels="sr">
      <TableHeader>
        <TableRow>
          <TableHead>Deck</TableHead>
          <TableHead>Colours</TableHead>
          {onDelete && <TableHead>Not in hand</TableHead>}
          <TableHead>Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {decks.map((deck) => (
          <DeckRow key={deck._id} deck={deck} onOpen={() => onOpen(deck)} onDelete={onDelete && (() => onDelete(deck))} />
        ))}
      </TableBody>
    </Table>
  )
}

function MyDecks({ onOpen }: { onOpen: (deck: Deck) => void }) {
  const session = useSession()
  const { loading, decks, remove } = useMyDecks()
  if (!session.loading && !session.signedIn) return <SignedOut />
  if (decks.length === 0) return <EmptyNote>{loading || session.loading ? "Loading…" : "No decks yet. Build one, or import a list."}</EmptyNote>
  return <DeckList label={labels.myDecks} decks={decks} onOpen={onOpen} onDelete={remove} />
}

function CommunityDecks({ onOpen }: { onOpen: (deck: Deck) => void }) {
  const { loading, decks } = useCommunityDecks()
  if (decks.length === 0) return <EmptyNote>{loading ? "Loading…" : "No public decks yet. Make one of yours public from its viewer."}</EmptyNote>
  return <DeckList label={labels.communityDecks} decks={decks} onOpen={onOpen} />
}

/** /decks: the member's decks and the community's public ones, a tab each (?tab=community), and the deck the URL
    names (?deck=<id>) open over them. A visitor who isn't signed in starts on the community's. */
export function DecksPage() {
  const session = useSession()
  const params = useSearchParams()
  const router = useRouter()
  const deck = useOpenDeck()
  const tab = params.get("tab") ?? (session.loading || session.signedIn ? "mine" : "community")
  const open = (d: Deck) => deck.open(d._id)
  return (
    <>
      <PageHeader
        title="Decks"
        actions={
          session.signedIn && (
            <Button variant="primary" render={<Link href="/decks/new" />}>
              <PlusIcon aria-hidden="true" />
              {labels.newDeck}
            </Button>
          )
        }
      />
      <Tabs value={tab} onValueChange={(v) => router.replace(`?tab=${v}`, { scroll: false })}>
        <Card>
          <CardHeader>
            <TabsList aria-label={labels.whoseDecks}>
              <TabsTab value="mine">{labels.myDecks}</TabsTab>
              <TabsTab value="community">{labels.communityDecks}</TabsTab>
            </TabsList>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <TabsPanel value="mine">
              <MyDecks onOpen={open} />
            </TabsPanel>
            <TabsPanel value="community">
              <CommunityDecks onOpen={open} />
            </TabsPanel>
          </CardContent>
        </Card>
      </Tabs>
      <DeckViewer deck={deck} />
    </>
  )
}
