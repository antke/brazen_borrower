"use client"

/* The desk's pages: /desk, the member's decks as deck boxes on a shelf, and /desk/<id> (or /desk/new), a deck built at
   the desk. Desktop only: on a smaller screen they point back to the decks page, which works everywhere. The 3D scene
   loads only in the browser, in its own bundle. */
import dynamic from "next/dynamic"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { ArrowLeftIcon, BookOpenIcon, ChevronLeftIcon, ChevronRightIcon, LayoutGridIcon } from "lucide-react"
import { BROWSE, baseName, useDeckDraft, useMyDecks, type Deck, type DeckDraft } from "@/core/decks"
import { useMinWidth } from "@/core/fit"
import { labels } from "@/core/labels"
import { useSession } from "@/core/people"
import { Badge } from "@/kits/keyframery/ui/badge"
import { Button } from "@/kits/keyframery/ui/button"
import { Input } from "@/kits/keyframery/ui/input"
import { ImportDialog, ReviewStatuses } from "../decks"
import { EmptyState, ErrorAlert, SearchInput, Tip } from "../fields"
import { SignIn } from "../shell"
import type { Mode } from "./desk"
import { PER_PAGE } from "./layout"

const DeskBoard = dynamic(() => import("./desk").then((m) => m.DeskBoard), { ssr: false, loading: () => <div data-desk="" /> })
const Shelf = dynamic(() => import("./shelf").then((m) => m.Shelf), { ssr: false, loading: () => <div data-desk="" /> })

/** The desk wants a desktop's room: the binder, the mat and the notepad side by side at a size cards read at. */
function useRoomy() {
  return useMinWidth(1024)
}

function NoRoom() {
  return (
    <EmptyState title={labels.deskNeedsRoom}>
      <Button render={<Link href="/decks" />}>Decks</Button>
    </EmptyState>
  )
}

/** A deck at the desk. `deck` is the member's saved deck, or none for a new one. */
export function DeskWorkspace({ deck }: { deck?: Deck }) {
  return <DeskRoom draft={useDeckDraft(deck)} deck={deck} />
}

/** The desk round a deck being built: the scene, its controls over the top edge, and the save. */
export function DeskRoom({ draft, deck }: { draft: DeckDraft; deck?: Deck }) {
  const router = useRouter()
  // A new deck starts with the binder open at its legends; a saved one laid out on the mat.
  const [mode, setMode] = useState<Mode>(deck ? "view" : "build")
  const [reviewing, setReviewing] = useState(false)
  const search = useRef<HTMLDivElement>(null)
  // The binder's page. A new step or a new search opens it at its first page.
  const pages = Math.max(1, Math.ceil(draft.results.length / PER_PAGE))
  const [wanted, setPage] = useState(0)
  const resultsKey = `${draft.browse}|${draft.filters.query}|${draft.filters.domains.join()}|${draft.filters.type}`
  const [shownKey, setShownKey] = useState(resultsKey)
  if (shownKey !== resultsKey) {
    setShownKey(resultsKey)
    setPage(0)
  }
  const page = Math.min(wanted, pages - 1)
  const focusSearch = () => search.current?.querySelector("input")?.focus()

  // Building, typing anywhere writes on the search post-it: the first key goes into the search, which then has focus.
  useEffect(() => {
    if (mode !== "build") return
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (e.metaKey || e.ctrlKey || e.altKey || target.closest("input, textarea, [contenteditable], [role=dialog]")) return
      if (e.key.length !== 1 || e.key === " ") return
      e.preventDefault()
      draft.setFilters({ query: draft.filters.query + e.key })
      focusSearch()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [mode, draft])

  const save = async () => {
    if (draft.toReview.length) return setReviewing(true)
    if (await draft.save()) router.push("/desk")
  }

  return (
    <div className="relative h-full">
      <DeskBoard draft={draft} mode={mode} onMode={setMode} search={{ focus: focusSearch }} binder={{ page, pages, onPage: setPage }} />
      {/* The desk's controls: kit controls over the top edge of the picture, out of the cards' way. */}
      <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-3">
        <div className="pointer-events-auto flex items-center gap-2">
          <Button render={<Link href="/desk" />}>
            <ArrowLeftIcon aria-hidden="true" />
            Decks
          </Button>
          <Input aria-label={labels.deckName} value={draft.name} placeholder={draft.title} onValueChange={draft.setName} className="w-64" />
        </div>
        <div className="pointer-events-auto flex items-center gap-2">
          {/* The binder's pages also turn by scrolling over it, the arrow keys, its bottom right corner (on) and its open cover (back). */}
          {mode === "build" && (
            <div className="flex items-center gap-1">
              <Tip label={labels.previousPage}>
                <Button size="icon" aria-label={labels.previousPage} aria-disabled={page === 0} onClick={() => page > 0 && setPage(page - 1)}>
                  <ChevronLeftIcon aria-hidden="true" />
                </Button>
              </Tip>
              <Badge variant="secondary">
                <span aria-hidden="true">
                  {page + 1} / {pages}
                </span>
                <span className="sr-only">{labels.binderPage(page + 1, pages)}</span>
              </Badge>
              <Tip label={labels.nextPage}>
                <Button size="icon" aria-label={labels.nextPage} aria-disabled={page >= pages - 1} onClick={() => page < pages - 1 && setPage(page + 1)}>
                  <ChevronRightIcon aria-hidden="true" />
                </Button>
              </Tip>
            </div>
          )}
          <Button onClick={() => setMode(mode === "build" ? "view" : "build")} aria-pressed={mode === "build"}>
            <BookOpenIcon aria-hidden="true" />
            {mode === "build" ? labels.closeBinder : labels.openBinder}
          </Button>
          <ImportDialog draft={draft} />
          {deck && (
            <Button render={<Link href={`/decks/${deck._id}`} />}>
              <LayoutGridIcon aria-hidden="true" />
              {labels.flatView}
            </Button>
          )}
          <Button variant="primary" onClick={save}>
            {labels.saveDeck}
          </Button>
        </div>
      </div>
      <div className="pointer-events-auto absolute inset-x-3 bottom-3">
        <ErrorAlert message={draft.error} />
      </div>
      {/* The search the post-it shows: a real field, for screen readers and the keyboard, out of sight. */}
      <div ref={search} className="sr-only">
        <SearchInput value={draft.filters.query} onValueChange={(query) => draft.setFilters({ query })} placeholder={labels.searchDeckCards} />
      </div>
      <DeskKeys draft={draft} mode={mode} />
      {reviewing && (
        <ReviewStatuses
          draft={draft}
          title={labels.reviewSaveTitle}
          intro="These cards aren't all in your hands (available or borrowed), or the deck counts more copies than you have. Check each against your collection, then save."
          confirm={labels.saveDeck}
          onClose={async (lines) => {
            setReviewing(false)
            if (lines && (await draft.save(lines, true))) router.push("/desk")
          }}
          onSkip={async () => {
            setReviewing(false)
            if (await draft.save(undefined, false)) router.push("/desk")
          }}
        />
      )}
    </div>
  )
}

/** Everything the desk does by pointer, as plain kit controls for the keyboard and screen readers: the binder's
    dividers and its cards, and the deck's cards. Out of sight until something in it has focus, then a panel. */
function DeskKeys({ draft, mode }: { draft: DeckDraft; mode: Mode }) {
  const zone = ({ legend: "legend", champion: "champion", cards: "main", rune: "rune", battlefield: "battlefield" } as const)[draft.browse]
  const groups = [...Map.groupBy(draft.lines, (l) => l.zone + baseName(l.card.name)).values()]
  return (
    <section aria-label={labels.desk} className="sr-only focus-within:not-sr-only focus-within:absolute focus-within:bottom-3 focus-within:left-3 focus-within:max-h-[60vh] focus-within:w-96 focus-within:overflow-y-auto">
      {mode === "build" && (
        <div role="group" aria-label={labels.binderSteps} className="flex flex-wrap gap-2 p-2">
          {BROWSE.map((b) => (
            <Button key={b.value} size="sm" aria-pressed={draft.browse === b.value} onClick={() => draft.setBrowse(b.value)}>
              {b.label}
            </Button>
          ))}
          {draft.results.slice(0, 30).map((card) => (
            <Button key={card._id} size="sm" disabled={draft.room(card, zone) === 0} onClick={() => draft.add(card, zone)}>
              {labels.addToDeck(baseName(card.name), zone === "main" ? "the main deck" : zone)}
            </Button>
          ))}
        </div>
      )}
      <div role="group" aria-label={labels.deckOnDesk} className="flex flex-wrap gap-2 p-2">
        {groups.map((g) => {
          const card = g[0].card
          const n = g.reduce((sum, l) => sum + l.quantity, 0)
          return (
            <Button key={g[0].zone + card._id} size="sm" onClick={() => draft.removeOne(g[g.length - 1])}>
              {labels.oneLess(baseName(card.name))} ({n})
            </Button>
          )
        })}
      </div>
    </section>
  )
}

function SignedOut() {
  return (
    <EmptyState title="Sign in to build and keep your decks.">
      <SignIn />
    </EmptyState>
  )
}

/** /desk/new builds a new deck at the desk; /desk/<id> one of the member's own. */
export function DeskPage({ id }: { id: string }) {
  const session = useSession()
  const { loading, decks } = useMyDecks()
  const roomy = useRoomy()
  if (!roomy) return <NoRoom />
  if (session.loading) return <EmptyState title="Loading…" />
  if (!session.signedIn) return <SignedOut />
  if (id === "new") return <DeskWorkspace />
  if (loading) return <EmptyState title="Loading…" />
  const deck = decks.find((d) => d._id === id)
  if (!deck)
    return (
      <EmptyState title="That deck isn't one of yours, or it's gone.">
        <Button render={<Link href="/desk" />}>Back to the desk</Button>
      </EmptyState>
    )
  return <DeskWorkspace key={deck._id} deck={deck} />
}

/** /desk: the member's decks as deck boxes on the table, a new empty box to start one. */
export function DeskShelfPage() {
  const session = useSession()
  const { loading, decks } = useMyDecks()
  const router = useRouter()
  const roomy = useRoomy()
  if (!roomy) return <NoRoom />
  if (session.loading || (session.signedIn && loading)) return <EmptyState title="Loading…" />
  if (!session.signedIn) return <SignedOut />
  return (
    <div className="relative h-full">
      <Shelf decks={decks} onOpen={(id) => router.push(`/desk/${id}`)} />
      <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-3">
        <div className="pointer-events-auto flex items-center gap-2">
          <Button render={<Link href="/decks" />}>
            <ArrowLeftIcon aria-hidden="true" />
            {labels.flatView}
          </Button>
        </div>
        <div className="pointer-events-auto flex items-center gap-2">
          <Button variant="primary" render={<Link href="/desk/new" />}>
            {labels.newDeck}
          </Button>
        </div>
      </div>
      {/* The boxes as links, for the keyboard and screen readers. */}
      <nav aria-label={labels.deskShelf} className="sr-only focus-within:not-sr-only focus-within:absolute focus-within:bottom-3 focus-within:left-3 focus-within:flex focus-within:flex-wrap focus-within:gap-2">
        {decks.map((d) => (
          <Button key={d._id} size="sm" render={<Link href={`/desk/${d._id}`} />}>
            {d.name || "Untitled deck"}
          </Button>
        ))}
      </nav>
    </div>
  )
}
