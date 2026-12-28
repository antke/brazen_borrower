import { act, fireEvent, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createElement } from "react"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { parseDeckCode } from "@/core/decks"
import { labels } from "@/core/labels"
import { onNotice } from "@/core/notices"
import { catalogue, members, mutations, queries, session } from "@/test/convex-mock"
import { kitCases } from "./kits"

vi.mock("convex/react", async () => (await import("@/test/convex-mock")).convexReactMock())
const push = vi.fn()
/** The URL's query, as the router changes it: push and back move through its history, replace swaps the last. */
const nav = vi.hoisted(() => {
  const history = [""]
  const listeners = new Set<() => void>()
  let params = new URLSearchParams()
  const show = () => {
    params = new URLSearchParams(history[history.length - 1].split("?")[1] ?? "")
    for (const listener of listeners) listener()
  }
  return {
    params: () => params,
    subscribe: (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener)),
    push: (to: string) => (history.push(to), show()),
    replace: (to: string) => ((history[history.length - 1] = to), show()),
    back: () => (history.length > 1 && history.pop(), show()),
    reset: (to = "") => (history.splice(0, history.length, to), show()),
  }
})
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react")
  return {
    useRouter: () => ({ push: (to: string) => (push(to), nav.push(to)), replace: nav.replace, back: nav.back }),
    useSearchParams: () => useSyncExternalStore(nav.subscribe, nav.params),
  }
})
// The real one starts a worker that downloads a recognizer.
const { readPhoto, downloadReader, readerReady } = vi.hoisted(() => ({ readPhoto: vi.fn(), downloadReader: vi.fn(), readerReady: vi.fn(async () => true) }))
vi.mock("@/core/photo/read-photo", () => ({ readPhoto, downloadReader }))
vi.mock("@/core/photo/files", () => ({ readerReady }))
vi.mock("next/link", () => ({ default: ({ href, ...props }: { href: string }) => createElement("a", { href, ...props }) }))

const legend = { ...catalogue[0], _id: "c9", name: "Riven, The Exile", type: "Legend", domains: ["Calm", "Chaos"], tags: ["Riven"] }
const champion = { ...catalogue[1], _id: "c8", name: "Riven, Broken Blade", type: "Unit", supertype: "Champion", domains: ["Chaos"], tags: ["Riven"] }
const yasuo = { ...catalogue[2], _id: "c7", name: "Yasuo, Remorseful", type: "Unit", supertype: "Champion", domains: ["Calm"], tags: ["Yasuo"] }
const unit = { ...catalogue[2], _id: "c6", name: "Calm Unit", type: "Unit", domains: ["Calm"], tags: [] }
const rune = { ...catalogue[2], _id: "c5", name: "Calm Rune", type: "Rune", supertype: "Basic", domains: ["Calm"], tags: [] }

// What a complete deck needs besides the cards above: 12 more names to fill the main deck, and 3 battlefields.
const fillers = Array.from({ length: 12 }, (_, n) => ({ ...unit, _id: `f${n}`, name: `Calm Filler ${n}` }))
const fields = [1, 2, 3].map((n) => ({ ...catalogue[2], _id: `b${n}`, name: `Field ${n}`, type: "Battlefield", domains: ["Colorless"], tags: [] }))
const deckCatalogue = [legend, champion, yasuo, unit, rune, ...fillers, ...fields]
/** A complete Riven deck: 3 Calm Unit and 3 of each filler make the 39. */
const completeList = [
  "Legend:", "1 Riven, The Exile", "", "Champion:", "1 Riven, Broken Blade", "", "MainDeck:", "3 Calm Unit",
  ...fillers.map((f) => `3 ${f.name}`), "", "Battlefields:", ...fields.map((f) => `1 ${f.name}`), "", "Rune Pool:", "12 Calm Rune",
].join("\n")
/** Pastes `list` in through the header's Import list dialog. */
/** Opens the deck's filters, on a phone (as the tests lay out) a panel behind the toolbar's Filters key. */
const openFilters = (user: ReturnType<typeof userEvent.setup>, within_: Pick<typeof screen, "getByRole"> = screen) =>
  user.click(within_.getByRole("button", { name: /^Filters/ }))

/** Moves the builder's browsing to a step: on a phone (as the tests lay out), from the steps' sheet. */
async function goToStep(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole("button", { name: /^Browse cards: / }))
  await user.click(screen.getByRole("button", { name: new RegExp(`^${name}`) }))
}

/** Turns on the builder's Track switch, in the filters panel, and closes it again. */
async function trackCards(user: ReturnType<typeof userEvent.setup>) {
  await openFilters(user)
  await user.click(screen.getByRole("switch", { name: labels.trackCards }))
  await user.keyboard("{Escape}")
}

async function importList(user: ReturnType<typeof userEvent.setup>, list: string) {
  await user.click(screen.getByRole("button", { name: labels.importDeck }))
  const dialog = screen.getByRole("dialog", { name: labels.importDeck })
  // The box keeps what was pasted after a failed import; start afresh.
  await user.clear(within(dialog).getByLabelText(labels.deckList))
  await user.paste(list)
  await user.click(within(dialog).getByRole("button", { name: labels.importConfirm }))
}
const importCompleteDeck = (user: ReturnType<typeof userEvent.setup>) => importList(user, completeList)

/** The member's collection: `copies` free of each card, unless given per card id as [free, lent]. */
const collection = (copies: number, some: Record<string, [number, number]> = {}) =>
  deckCatalogue.map((card) => {
    const [available, lent] = some[card._id] ?? [copies, 0]
    return { _id: `p${card._id}`, ownerId: "u1", owner: "Ana", cardId: card._id, card, quantity: available + lent, lent, available }
  })

beforeEach(() => {
  for (const fn of Object.values(mutations)) fn.mockClear()
  push.mockClear()
  nav.reset()
  // The open deck goes through the browser's history (useOpenDeck), which Next's router follows: here, the mock's.
  vi.spyOn(window.history, "pushState").mockImplementation((_state, _title, to) => nav.push(String(to)))
  vi.spyOn(window.history, "replaceState").mockImplementation((_state, _title, to) => nav.replace(String(to)))
  vi.spyOn(window.history, "back").mockImplementation(() => nav.back())
  session.me = members[0]
  queries["catalog:list"] = deckCatalogue
  // Enough of everything that every copy starts available; tests about the collection set their own.
  queries["pool:mine"] = collection(12)
})
afterEach(() => {
  queries["catalog:list"] = catalogue
  queries["decks:mine"] = []
  queries["decks:community"] = []
  queries["pool:mine"] = []
})

describe.each(kitCases)("%s kit: decks", (_, { DecksPage, DeckBuilderPage }) => {
  test("the decks page lists the member's decks, named by legend and champion until named, and exports them as text", async () => {
    queries["decks:mine"] = [
      {
        _id: "d1", ownerId: "u1", name: "", updatedAt: Date.UTC(2026, 10, 3),
        cards: [
          { cardId: "c9", quantity: 1, zone: "legend", status: "available", card: legend },
          { cardId: "c8", quantity: 1, zone: "champion", status: "posted", card: champion },
        ],
      },
    ]
    const user = userEvent.setup()
    render(<DecksPage />)
    const table = screen.getByRole("table", { name: labels.myDecks })
    const title = "Riven, The Exile + Riven, Broken Blade"
    expect(table.textContent).toContain(title)
    // A status tag: its count and icon, named for screen readers.
    expect(within(table).getByRole("img", { name: "Posted: 1" })).toBeTruthy()
    // Saved with only a legend and champion: it's in the list, marked invalid, with why on hover.
    expect(within(table).getByText(labels.invalidDeck).getAttribute("title")).toContain("Main deck: 0 of 39")
    // On a phone (as the tests lay out) every action is in the row's menu.
    const more = screen.getByRole("button", { name: labels.deckActions(title) })
    await user.click(more)
    expect(screen.getByRole("menuitem", { name: labels.editDeck(title) }).getAttribute("href")).toBe("/decks/d1")
    await user.click(screen.getByRole("menuitem", { name: labels.exportDeck(title) }))
    expect((screen.getByRole("textbox", { name: labels.deckList }) as HTMLTextAreaElement).value).toBe(
      "Legend:\n1 Riven, The Exile\n\nChampion:\n1 Riven, Broken Blade\n"
    )
    await user.click(screen.getByRole("tab", { name: "Buy list" }))
    expect((screen.getByRole("textbox", { name: "Buy list" }) as HTMLTextAreaElement).value).toBe("1 Riven, Broken Blade\n1 Riven, The Exile\n")
    await user.click(screen.getByRole("tab", { name: "Deck code" }))
    const code = (screen.getByRole("textbox", { name: "Deck code" }) as HTMLTextAreaElement).value
    expect(parseDeckCode(code)).toEqual([
      { name: `${legend.set}-${legend.number}`, quantity: 1 },
      { name: `${champion.set}-${champion.number}`, quantity: 1, zone: "champion" },
    ])
    // The dialog sits inside the row: neither its text nor a drag let go outside it opens the deck; the row itself does.
    await user.click(screen.getByRole("heading", { name: title }))
    fireEvent.click(more.parentElement!)
    expect(nav.params().get("deck")).toBeNull()
    await user.keyboard("{Escape}")
    await user.click(within(table).getByText(title))
    expect(nav.params().get("deck")).toBe("d1")
  })

  test("a deck is duplicated or, once confirmed, deleted from its row's menu, without opening it", async () => {
    queries["decks:mine"] = [{ _id: "d1", ownerId: "u1", owner: "Alice", mine: true, name: "Exile", updatedAt: 1, cards: [{ cardId: "c9", quantity: 1, zone: "legend", status: "available", card: legend }] }]
    const notices: string[] = []
    const stop = onNotice((n) => notices.push(n.title))
    const user = userEvent.setup()
    render(<DecksPage />)
    const choose = async (name: string) => {
      await user.click(screen.getByRole("button", { name: labels.deckActions("Exile") }))
      await user.click(screen.getByRole("menuitem", { name }))
    }
    await choose(labels.duplicateDeck("Exile"))
    expect(mutations["decks:duplicate"]).toHaveBeenCalledExactlyOnceWith({ id: "d1" })
    mutations["decks:duplicate"].mockRejectedValueOnce(new Error("Offline"))
    await choose(labels.duplicateDeck("Exile"))
    expect(notices).toEqual([labels.deckDuplicated("Exile"), labels.deckNotDuplicated("Exile")])

    await choose(labels.deleteDeck("Exile"))
    expect(mutations["decks:remove"]).not.toHaveBeenCalled()
    await user.click(within(screen.getByRole("dialog", { name: "Delete Exile?" })).getByRole("button", { name: "Delete deck" }))
    expect(mutations["decks:remove"]).toHaveBeenCalledExactlyOnceWith({ id: "d1" })
    expect(nav.params().get("deck")).toBeNull()
    stop()
  })

  test("a deck is built step by step: a legend, then only its champions and colours, then saved with each card's status", async () => {
    const user = userEvent.setup()
    render(<DeckBuilderPage id="new" />)
    await trackCards(user)
    await user.click(screen.getByRole("button", { name: labels.addToDeck("Riven, The Exile", "legend") }))
    // Each pick moves on to the next step.
    expect(screen.getByRole("button", { name: labels.browseStep("Champions") })).toBeTruthy()
    expect(screen.queryByRole("button", { name: labels.addToDeck("Yasuo, Remorseful", "chosen champion") })).toBeNull()
    await user.click(screen.getByRole("button", { name: labels.addToDeck("Riven, Broken Blade", "chosen champion") }))
    expect(screen.getByRole("button", { name: labels.browseStep("Cards") })).toBeTruthy()
    // Riven is Calm and Chaos, so only those colours are left to filter by (a phone's card filters panel).
    await user.click(screen.getByRole("button", { name: labels.cardFilters(0) }))
    expect(screen.getAllByRole("button", { name: /^Only .* cards$/ }).map((b) => b.getAttribute("aria-label"))).toEqual([
      labels.filterColour("Calm"),
      labels.filterColour("Chaos"),
    ])
    await user.keyboard("{Escape}")
    // An unfinished deck still saves; the warning, folded behind its key, counts what each zone still needs.
    expect(screen.getByRole("button", { name: labels.saveDeck }).hasAttribute("disabled")).toBe(false)
    await user.click(screen.getByRole("button", { name: labels.invalidDeckTitle }))
    expect(screen.getByText("Main deck", { selector: "strong" }).parentElement?.textContent).toContain("Main deck: 0 of 39. Runes: 0 of 12. Battlefields: 0 of 3.")

    await importCompleteDeck(user)
    expect(screen.queryByText(labels.invalidDeckTitle)).toBeNull()
    await user.click(screen.getByRole("button", { name: labels.deckCard("Riven, Broken Blade", "chosen champion") }))
    await user.click(screen.getByRole("combobox", { name: labels.cardStatus }))
    await user.click(screen.getByRole("option", { name: "Posted" }))
    await user.click(screen.getByRole("button", { name: "Done" }))
    await user.click(screen.getByRole("button", { name: labels.renameDeck }))
    await user.type(screen.getByLabelText(labels.renameDeck), "Exile")
    await user.click(screen.getByRole("button", { name: labels.saveDeck }))
    // A posted copy isn't available, so the save stops to show it first; only the champion needs a look.
    const review = screen.getByRole("dialog", { name: labels.reviewSaveTitle })
    expect(within(within(review).getByRole("list", { name: labels.cardsToReview })).getAllByRole("listitem")).toHaveLength(1)
    expect(within(review).getByText(/Chosen champion · yours: 12 free, 0 lent/)).toBeTruthy()
    expect(mutations["decks:save"]).not.toHaveBeenCalled()
    await user.click(within(review).getByRole("button", { name: labels.saveDeck }))
    const saved = mutations["decks:save"].mock.calls[0][0]
    expect(saved).toMatchObject({ id: undefined, name: "Exile" })
    expect(saved.cards).toContainEqual({ cardId: "c9", quantity: 1, zone: "legend", status: "available" })
    expect(saved.cards).toContainEqual({ cardId: "c8", quantity: 1, zone: "champion", status: "posted" })
    expect(push).toHaveBeenCalledWith("/decks")
  })

  test("statuses come from the collection: an import shows what's lent or missing, and saving checks it again", async () => {
    // Calm Unit: 1 free and 1 lent, for the 3 the list wants. Everything else: plenty.
    queries["pool:mine"] = collection(12, { c6: [1, 1] })
    const user = userEvent.setup()
    render(<DeckBuilderPage id="new" />)
    await importCompleteDeck(user)
    const review = screen.getByRole("dialog", { name: labels.reviewImportTitle })
    expect(within(review).getByText("Calm Unit")).toBeTruthy()
    expect(within(review).getByText(/Main deck · yours: 1 free, 1 lent/)).toBeTruthy()
    const chips = within(review).getByRole("group", { name: labels.cardStatuses("Calm Unit") })
    // 1 available, 1 lent, 1 not in collection: each chip says how many.
    expect(within(chips).getByRole("button", { name: labels.oneMoreAs("Calm Unit", "Lent", 1) })).toBeTruthy()
    expect(within(chips).getByRole("button", { name: labels.oneMoreAs("Calm Unit", "Not in collection", 1) })).toBeTruthy()
    // The chips are icons and counts; resting on one names it within a moment.
    await user.hover(within(chips).getByRole("button", { name: labels.oneMoreAs("Calm Unit", "Posted", 0) }))
    expect(await screen.findByText("Posted: 0. Click to add one", {}, { timeout: 400 })).toBeTruthy()
    // The missing one is really in the post: a click on Posted moves it over, keeping the card's 3 copies.
    await user.click(within(chips).getByRole("button", { name: labels.oneMoreAs("Calm Unit", "Posted", 0) }))
    expect(within(chips).getByRole("button", { name: labels.oneMoreAs("Calm Unit", "Not in collection", 0) })).toBeTruthy()
    // A − sends a copy back to not in collection, and a click brings it back.
    await user.click(within(chips).getByRole("button", { name: labels.oneFewerAs("Calm Unit", "Posted") }))
    expect(within(chips).getByRole("button", { name: labels.oneMoreAs("Calm Unit", "Not in collection", 1) })).toBeTruthy()
    await user.click(within(chips).getByRole("button", { name: labels.oneMoreAs("Calm Unit", "Posted", 0) }))
    await user.click(within(review).getByRole("button", { name: labels.reviewDone }))
    const stamp = screen.getByRole("button", { name: labels.removeOneFromDeck("Calm Unit", "main deck") })
    for (const tag of ["1 available", "1 posted", "1 lent"]) expect(within(stamp).getByTitle(tag)).toBeTruthy()

    // Saving checks again, as the card still isn't all available.
    await user.click(screen.getByRole("button", { name: labels.renameDeck }))
    await user.type(screen.getByLabelText(labels.renameDeck), "Lent")
    await user.click(screen.getByRole("button", { name: labels.saveDeck }))
    await user.click(within(screen.getByRole("dialog", { name: labels.reviewSaveTitle })).getByRole("button", { name: labels.saveDeck }))
    const { cards } = mutations["decks:save"].mock.calls[0][0]
    expect(cards.filter((c: { cardId: string }) => c.cardId === "c6")).toEqual([
      { cardId: "c6", quantity: 1, zone: "main", status: "available" },
      { cardId: "c6", quantity: 1, zone: "main", status: "posted" },
      { cardId: "c6", quantity: 1, zone: "main", status: "lent" },
    ])
  })

  test("a deck can skip statuses: the check step's Skip saves it untracked, and its viewer's switch turns them on", async () => {
    queries["pool:mine"] = collection(12, { c6: [1, 1] })
    const user = userEvent.setup()
    const { unmount } = render(<DeckBuilderPage id="new" />)
    // A new deck shows no statuses until it's asked to: its filters have the switch off and no status filters.
    await openFilters(user)
    expect(screen.getByRole("switch", { name: labels.trackCards }).getAttribute("aria-checked")).toBe("false")
    expect(screen.queryByRole("group", { name: labels.statusFilters })).toBeNull()
    await user.keyboard("{Escape}")
    await importCompleteDeck(user)
    await user.click(within(screen.getByRole("dialog", { name: labels.reviewImportTitle })).getByRole("button", { name: labels.skipTracking }))
    expect(within(screen.getByRole("button", { name: labels.removeOneFromDeck("Calm Unit", "main deck") })).queryByTitle("1 lent")).toBeNull()
    // Skipped once, saving doesn't check again.
    await user.click(screen.getByRole("button", { name: labels.saveDeck }))
    expect(screen.queryByRole("dialog", { name: labels.reviewSaveTitle })).toBeNull()
    expect(mutations["decks:save"].mock.calls[0][0].tracking).toBe(false)
    unmount()

    queries["decks:mine"] = [{ _id: "d1", ownerId: "u1", owner: "Alice", mine: true, tracking: false, name: "Exile", updatedAt: 1, cards: [{ cardId: "c9", quantity: 1, zone: "legend", status: "lent", card: legend }] }]
    nav.reset("?deck=d1")
    render(<DecksPage />)
    await openFilters(user, within(screen.getByRole("dialog", { name: "Exile" })))
    expect(screen.queryByRole("group", { name: labels.statusFilters })).toBeNull()
    await user.click(screen.getByRole("switch", { name: labels.trackCards }))
    expect(mutations["decks:setTracking"]).toHaveBeenCalledWith({ id: "d1", tracking: true })
    expect(screen.getByRole("group", { name: labels.statusFilters })).toBeTruthy()
  })

  test("editing a deck starts at the first pick it still needs: its cards once the legend and champion are in", async () => {
    const line = (card: typeof legend, zone: string) => ({ cardId: card._id, quantity: 1, zone, status: "available", card })
    const deck = (_id: string, cards: object[]) => ({ _id, ownerId: "u1", owner: "Alice", mine: true, name: _id, updatedAt: 1, cards })
    queries["decks:mine"] = [
      deck("d1", [line(legend, "legend"), line(champion, "champion")]),
      deck("d2", [line(legend, "legend")]),
      deck("d3", [line(champion, "champion")]),
    ]
    for (const [id, step] of [["d1", "Cards"], ["d2", "Champions"], ["d3", "Legends"], ["new", "Legends"]]) {
      const { unmount } = render(<DeckBuilderPage id={id} />)
      expect(screen.getByRole("button", { name: labels.browseStep(step) })).toBeTruthy()
      unmount()
    }
  })

  test("the Import list dialog closes on a clean import, says which cards a partial one left out, and changes nothing on a failed one", async () => {
    const user = userEvent.setup()
    render(<DeckBuilderPage id="new" />)
    // The steps are just the five browse tabs now.
    expect(screen.queryByRole("tab", { name: "Import" })).toBeNull()

    await importList(user, "Nothing to see")
    expect(within(screen.getByRole("dialog", { name: labels.importDeck })).getByText(/lines look like/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: labels.removeOneFromDeck("Calm Unit", "main deck") })).toBeNull()
    await user.click(screen.getByRole("button", { name: "Cancel" }))

    await importList(user, "MainDeck:\n2 Calm Unit\n1 No Such Card")
    const dialog = screen.getByRole("dialog", { name: labels.importDeck })
    expect(within(dialog).getByText("Imported. Not found, so left out: No Such Card.")).toBeTruthy()
    expect(screen.getByRole("button", { name: labels.removeOneFromDeck("Calm Unit", "main deck") }).textContent).toContain("2x")
    await user.click(within(dialog).getByRole("button", { name: "Done" }))
    expect(screen.queryByRole("dialog", { name: labels.importDeck })).toBeNull()

    await importCompleteDeck(user)
    expect(screen.queryByRole("dialog", { name: labels.importDeck })).toBeNull()
    expect(screen.getByRole("button", { name: labels.removeOneFromDeck("Calm Unit", "main deck") }).textContent).toContain("3x")
  })

  test("a photo fills the Import list dialog's box to check before importing, says why when it can't, and stops when closed", async () => {
    const user = userEvent.setup()
    render(<DeckBuilderPage id="new" />)
    await user.click(screen.getByRole("button", { name: labels.importDeck }))
    const dialog = screen.getByRole("dialog", { name: labels.importDeck })
    const list = within(dialog).getByLabelText<HTMLTextAreaElement>(labels.deckList)
    const confirm = within(dialog).getByRole<HTMLButtonElement>("button", { name: labels.importConfirm })
    const pick = () => {
      const pickers = dialog.querySelectorAll('input[type="file"]')
      fireEvent.change(pickers[pickers.length - 1], { target: { files: [new File(["photo"], "deck.jpg", { type: "image/jpeg" })] } })
    }

    await user.type(list, "1 Calm Rune")
    readPhoto.mockRejectedValueOnce(new Error("This photo can't be opened."))
    pick()
    expect(await within(dialog).findByText("This photo can't be opened.")).toBeTruthy()
    expect(list.value).toBe("1 Calm Rune")

    let finish: (cards: { code: string; name: string; quantity: number }[]) => void = () => {}
    readPhoto.mockImplementationOnce((_photo, _limits, onStep) => (onStep("reading"), new Promise((resolve) => (finish = resolve))))
    pick()
    expect(await within(dialog).findByText(/Reading the cards/)).toBeTruthy()
    expect(confirm.disabled).toBe(true)
    await act(async () => finish([{ code: "ZZZ-001", name: "Calm Unit", quantity: 2 }]))
    expect(list.value).toContain("2 Calm Unit")
    expect(within(dialog).getByText(/Found 2 cards/)).toBeTruthy()
    // Nothing is in the deck until the list is imported.
    expect(screen.queryByRole("button", { name: labels.removeOneFromDeck("Calm Unit", "main deck"), hidden: true })).toBeNull()
    await user.click(confirm)
    expect(screen.getByRole("button", { name: labels.removeOneFromDeck("Calm Unit", "main deck") }).textContent).toContain("2x")

    await user.click(screen.getByRole("button", { name: labels.importDeck }))
    readPhoto.mockImplementationOnce(() => new Promise(() => {}))
    const again = screen.getByRole("dialog", { name: labels.importDeck })
    fireEvent.change(again.querySelector('input[type="file"]')!, { target: { files: [new File(["photo"], "deck.jpg", { type: "image/jpeg" })] } })
    await user.click(within(again).getByRole("button", { name: "Cancel" }))
    expect(readPhoto.mock.lastCall?.[3].aborted).toBe(true)
  })

  test("the deck list's Import image opens a new deck on its import dialog", async () => {
    const user = userEvent.setup()
    const { unmount } = render(<DecksPage />)
    const href = screen.getByRole("link", { name: labels.importImage }).getAttribute("href")!
    unmount()
    nav.reset(href)
    render(<DeckBuilderPage id="new" />)
    const dialog = screen.getByRole("dialog", { name: labels.importDeck })
    expect((await within(dialog).findByRole<HTMLButtonElement>("button", { name: labels.choosePhoto })).disabled).toBe(false)
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }))
    expect(screen.queryByRole("dialog", { name: labels.importDeck })).toBeNull()
  })

  test("photos wait for the card reader's download, which outlives the dialog and can be tried again", async () => {
    const user = userEvent.setup()
    const isDisabled = (button: HTMLElement) => button.matches(":disabled, [aria-disabled=true]")
    const choose = () => screen.getByRole("button", { name: labels.choosePhoto })
    readerReady.mockResolvedValue(false)
    render(<DeckBuilderPage id="new" />)
    await user.click(screen.getByRole("button", { name: labels.importDeck }))
    const get = await screen.findByRole("button", { name: labels.getReader })
    expect(isDisabled(choose())).toBe(true)
    expect(downloadReader).not.toHaveBeenCalled()

    downloadReader.mockRejectedValueOnce(new Error("No connection"))
    await user.click(get)
    expect(await screen.findByText("No connection")).toBeTruthy()
    expect(isDisabled(choose())).toBe(true)

    let finish = () => {}
    downloadReader.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)))
    await user.click(get)
    await user.click(screen.getByRole("button", { name: "Cancel" }))
    await user.click(screen.getByRole("button", { name: labels.importDeck }))
    // Still on its way: no starting it twice.
    expect(screen.getByText(/Downloading/)).toBeTruthy()
    await user.click(screen.getByRole("button", { name: labels.getReader }))
    expect(downloadReader).toHaveBeenCalledTimes(2)
    expect(downloadReader.mock.lastCall?.[0].aborted).toBe(false)

    await act(async () => finish())
    expect(isDisabled(choose())).toBe(false)
    expect(screen.queryByRole("button", { name: labels.getReader })).toBeNull()
    readerReady.mockResolvedValue(true)
  })

  test("adding copies past the collection marks them lent, then not in collection", async () => {
    queries["pool:mine"] = collection(12, { c6: [1, 1] })
    const user = userEvent.setup()
    render(<DeckBuilderPage id="new" />)
    await trackCards(user)
    await goToStep(user, "Cards")
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole("button", { name: labels.addToDeck("Calm Unit", "main deck") }))
    const stamp = screen.getByRole("button", { name: labels.removeOneFromDeck("Calm Unit", "main deck") })
    for (const tag of ["1 available", "1 lent", "1 not in collection"]) expect(within(stamp).getByTitle(tag)).toBeTruthy()
  })

  test("a deck card's − and + take a copy out and put one in, + stopping at the copy limit", async () => {
    const user = userEvent.setup()
    render(<DeckBuilderPage id="new" />)
    await goToStep(user, "Cards")
    await user.click(screen.getByRole("button", { name: labels.addToDeck("Calm Unit", "main deck") }))
    const stamp = () => screen.getByRole("button", { name: labels.removeOneFromDeck("Calm Unit", "main deck") })
    const more = () => screen.getByRole("button", { name: labels.oneMoreInDeck("Calm Unit", "main deck") }) as HTMLButtonElement
    await user.click(more())
    await user.click(more())
    expect(stamp().textContent).toContain("3x")
    expect(more().disabled).toBe(true)
    await user.click(screen.getByRole("button", { name: labels.oneFewerInDeck("Calm Unit", "main deck") }))
    expect(stamp().textContent).toContain("2x")
  })

  test("a deck card reacts when a copy goes in or out, not just its count", async () => {
    const user = userEvent.setup()
    render(<DeckBuilderPage id="new" />)
    await goToStep(user, "Cards")
    const add = screen.getByRole("button", { name: labels.addToDeck("Calm Unit", "main deck") })
    await user.click(add)
    await user.click(add)
    const stamp = () => screen.getByRole("button", { name: labels.removeOneFromDeck("Calm Unit", "main deck") })
    const frame = () => stamp().closest("[data-stamp-frame]")!
    expect(frame().getAttribute("data-bump")).toBe("up")
    // The browse tile it came from reacts too.
    expect(add.closest("[data-card-tile]")!.getAttribute("data-bump")).toBe("up")
    await user.click(stamp())
    expect(stamp().textContent).toContain("1x")
    expect(frame().getAttribute("data-bump")).toBe("down")
  })

  test("a card's printings show as one tile; its dialog picks the printing, and the art follows", async () => {
    const alt = { ...unit, _id: "c4", name: "Calm Unit (Alternate Art)", number: "006a", imageUrl: "https://example.com/alt.png" }
    queries["catalog:list"] = [...deckCatalogue, alt]
    const user = userEvent.setup()
    render(<DeckBuilderPage id="new" />)
    await goToStep(user, "Cards")
    expect(screen.queryByRole("button", { name: labels.addToDeck("Calm Unit (Alternate Art)", "main deck") })).toBeNull()
    expect(screen.getByTitle("2 printings")).toBeTruthy()
    await importCompleteDeck(user)
    // One copy out (the deck's 3 Calm Units become 2), to add back once the printing has changed.
    await user.click(screen.getByRole("button", { name: labels.removeOneFromDeck("Calm Unit", "main deck") }))
    await user.click(screen.getByRole("button", { name: labels.deckCard("Calm Unit", "main deck") }))
    await user.click(screen.getByRole("combobox", { name: labels.cardPrinting }))
    await user.click(screen.getByRole("option", { name: /Alternate Art/ }))
    // The dialog stays open on the new printing, its art swapped.
    expect(screen.getByRole("heading", { name: "Calm Unit (Alternate Art)" })).toBeTruthy()
    expect(screen.getByRole("dialog").querySelector("img")?.getAttribute("src")).toContain("alt.png")
    await user.click(screen.getByRole("button", { name: "Done" }))
    // Another copy of the card joins the printing already in the deck.
    await goToStep(user, "Cards")
    await user.click(screen.getByRole("button", { name: labels.addToDeck("Calm Unit", "main deck") }))
    await user.click(screen.getByRole("button", { name: labels.renameDeck }))
    await user.type(screen.getByLabelText(labels.renameDeck), "Alt")
    await user.click(screen.getByRole("button", { name: labels.saveDeck }))
    const { cards } = mutations["decks:save"].mock.calls[0][0]
    expect(cards).toContainEqual({ cardId: "c4", quantity: 3, zone: "main", status: "available" })
    expect(cards.some((c: { cardId: string }) => c.cardId === "c6")).toBe(false)
  })

  test("swapping the legend and back leaves the deck as it was: the champion stays, a problem only meanwhile", async () => {
    queries["catalog:list"] = [...deckCatalogue, { ...legend, _id: "c10", name: "Yasuo, Unforgiven", domains: ["Calm", "Body"], tags: ["Yasuo"] }]
    const user = userEvent.setup()
    render(<DeckBuilderPage id="new" />)
    await importCompleteDeck(user)
    const legendTab = () => goToStep(user, "Legends")
    await legendTab()
    await user.click(screen.getByRole("button", { name: labels.addToDeck("Yasuo, Unforgiven", "legend") }))
    await user.click(screen.getByRole("button", { name: labels.invalidDeckTitle }))
    expect(screen.getByText("Riven, Broken Blade", { selector: "strong" })).toBeTruthy()
    await legendTab()
    await user.click(screen.getByRole("button", { name: labels.addToDeck("Riven, The Exile", "legend") }))
    expect(screen.queryByRole("button", { name: labels.invalidDeckTitle })).toBeNull()
  })

  test("a card in hand in any printing, or borrowed, counts as the member's when browsing", async () => {
    const alt = { ...unit, _id: "c4", name: "Calm Unit (Alternate Art)", number: "006a" }
    queries["catalog:list"] = [...deckCatalogue, alt]
    const row = (card: typeof unit, available: number) => ({ _id: `p${card._id}`, ownerId: "u1", owner: "Ana", cardId: card._id, card, quantity: available, onLoan: 0, lent: 0, posted: 0, awaiting: 0, available })
    queries["pool:mine"] = [row(unit, 1), row(alt, 1)]
    queries["loans:mine"] = [
      { _id: "l9", lender: { userId: "u2", name: "Bob" }, borrower: { userId: "u1", name: "Alice" }, lentAt: 0, items: [{ cardId: "f0", quantity: 1, card: fillers[0] }] },
    ]
    const user = userEvent.setup()
    render(<DeckBuilderPage id="new" />)
    await trackCards(user)
    await goToStep(user, "Cards")
    await user.click(screen.getByRole("button", { name: labels.cardFilters(0) }))
    await user.click(screen.getByRole("button", { name: labels.ownedOnly }))
    await user.keyboard("{Escape}")
    const tiles = [...screen.getByRole("list", { name: labels.browseDeckCards }).querySelectorAll("li")].map((li) => li.textContent)
    // One copy of each printing makes two of the card; the borrowed filler is in hand too; the other fillers aren't.
    expect(tiles.find((t) => t?.includes("Calm Unit"))).toContain("2 free")
    expect(tiles.find((t) => t?.includes("Calm Filler 0"))).toContain("1 free")
    expect(tiles.some((t) => t?.includes("Calm Filler 1"))).toBe(false)
    queries["loans:mine"] = []
  })

  test("the card dialog moves copies between statuses freely and changes the deck only on Done", async () => {
    const user = userEvent.setup()
    render(<DeckBuilderPage id="new" />)
    await trackCards(user)
    await goToStep(user, "Cards")
    const main = screen.getByRole("button", { name: labels.addToDeck("Calm Unit", "main deck") })
    await user.click(main)
    await user.click(main)
    const step = (dir: "Increase" | "Decrease", status: string) =>
      user.click(screen.getByRole("button", { name: `${dir} ${labels.statusCopies(status, "Calm Unit", "main deck")}` }))
    const open = () => user.click(screen.getByRole("button", { name: labels.deckCard("Calm Unit", "main deck") }))
    const stamp = () => screen.getByRole("button", { name: labels.removeOneFromDeck("Calm Unit", "main deck") })

    // Both available copies go to posted, one step at a time, with the available count reaching 0 on the way.
    await open()
    await step("Decrease", "Available")
    await step("Increase", "Posted")
    await step("Decrease", "Available")
    await step("Increase", "Posted")
    expect(screen.getByRole("dialog")).toBeTruthy()
    // Nothing in the deck changes until Done.
    expect(within(stamp()).getByTitle("Available")).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "Done" }))
    expect(within(stamp()).getByTitle("Posted")).toBeTruthy()
    expect(stamp().textContent).toContain("2x")

    // Closing without Done keeps the deck as it was.
    await open()
    await step("Decrease", "Posted")
    await user.click(screen.getByRole("button", { name: "Close" }))
    expect(stamp().textContent).toContain("2x")
  })

  test("viewing a deck shows it whole and changes only statuses, saving each change", async () => {
    queries["decks:mine"] = [
      {
        _id: "d1", ownerId: "u1", name: "Exile", updatedAt: Date.UTC(2026, 10, 3),
        cards: [
          { cardId: "c9", quantity: 1, zone: "legend", status: "available", card: legend },
          { cardId: "c6", quantity: 2, zone: "main", status: "posted", card: unit },
          { cardId: "c5", quantity: 12, zone: "rune", status: "available", card: rune },
        ],
      },
    ]
    const user = userEvent.setup()
    render(<DecksPage />)
    // A click on the deck's row (its name) opens the viewer, as its View button does.
    await user.click(within(screen.getByRole("table", { name: labels.myDecks })).getByText("Exile"))
    expect(screen.getByRole("dialog", { name: "Exile" })).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "Close" }))
    await user.click(screen.getByRole("button", { name: labels.viewDeck("Exile") }))
    const viewer = screen.getByRole("dialog", { name: "Exile" })
    // The builder's filters and views, but no way to take a card out.
    expect(within(viewer).getByRole("button", { name: labels.deckAsList })).toBeTruthy()
    expect(within(viewer).queryByRole("button", { name: labels.removeOneFromDeck("Calm Unit", "main deck") })).toBeNull()
    // Export sits beside Edit, as on the deck's row.
    expect(within(viewer).getByRole("button", { name: labels.exportDeck("Exile") })).toBeTruthy()

    // One posted copy arrives: its chips move it to available, keeping the 2 copies, and Done saves.
    await user.click(within(viewer).getByRole("button", { name: labels.deckCard("Calm Unit", "main deck") }))
    const card = screen.getByRole("dialog", { name: "Calm Unit" })
    expect(within(card).queryByRole("button", { name: /Remove/ })).toBeNull()
    // + moves a copy in (from posted), − sends it to not in collection, and + brings that one back.
    await user.click(within(card).getByRole("button", { name: labels.plusOneAs("Calm Unit", "Available") }))
    await user.click(within(card).getByRole("button", { name: labels.oneFewerAs("Calm Unit", "Available") }))
    expect(within(card).getByRole("button", { name: labels.oneMoreAs("Calm Unit", "Not in collection", 1) })).toBeTruthy()
    await user.click(within(card).getByRole("button", { name: labels.plusOneAs("Calm Unit", "Available") }))
    expect(within(card).getByRole("button", { name: labels.oneMoreAs("Calm Unit", "Posted", 1) })).toBeTruthy()
    await user.click(within(card).getByRole("button", { name: "Done" }))
    expect(mutations["decks:save"].mock.calls[0][0]).toMatchObject({ id: "d1", name: "Exile" })
    const saved = mutations["decks:save"].mock.calls[0][0].cards
    expect(saved).toContainEqual({ cardId: "c6", quantity: 1, zone: "main", status: "available" })
    expect(saved).toContainEqual({ cardId: "c6", quantity: 1, zone: "main", status: "posted" })
    expect(saved).toHaveLength(4)

    // Picking cards sets one status for them all, with no copies to change and no delete.
    await user.click(within(viewer).getByRole("button", { name: labels.selectCards }))
    const panel = within(viewer).getByRole("group", { name: labels.selection })
    expect(within(panel).queryByRole("button", { name: labels.deletePicked })).toBeNull()
    await user.click(within(viewer).getByRole("button", { name: labels.pickDeckCard("Calm Unit", "main deck") }))
    await user.click(within(panel).getByRole("button", { name: labels.setPickedStatus }))
    const picked = screen.getByRole("dialog", { name: labels.setPickedStatusTitle("1 card") })
    expect(within(picked).queryByRole("button", { name: `Decrease ${labels.deckCopies("Calm Unit", "main deck")}` })).toBeNull()
    expect(within(picked).getByRole("button", { name: labels.savePicked }).hasAttribute("disabled")).toBe(true)
    await user.click(within(picked).getByRole("button", { name: "Available" }))
    await user.click(within(picked).getByRole("button", { name: labels.savePicked }))
    expect(mutations["decks:save"].mock.calls[1][0].cards).toContainEqual({ cardId: "c6", quantity: 2, zone: "main", status: "available" })
  })

  test("picking several cards edits their copies and status at once, or deletes them", async () => {
    const spell = { ...unit, _id: "c3", name: "Calm Spell", type: "Spell" }
    queries["catalog:list"] = [legend, champion, unit, spell, rune]
    const user = userEvent.setup()
    render(<DeckBuilderPage id="new" />)
    await trackCards(user)
    await goToStep(user, "Cards")
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole("button", { name: labels.addToDeck("Calm Unit", "main deck") }))
    await user.click(screen.getByRole("button", { name: labels.addToDeck("Calm Spell", "main deck") }))
    await goToStep(user, "Runes")
    await user.click(screen.getByRole("button", { name: labels.addToDeck("Calm Rune", "runes") }))

    await user.click(screen.getByRole("button", { name: labels.selectCards }))
    const panel = screen.getByRole("group", { name: labels.selection })
    expect(within(panel).getByRole("button", { name: labels.editPicked }).hasAttribute("disabled")).toBe(true)
    // Picking a card checks it and leaves it in the deck; its edit button is gone while picking.
    const pick = (card: string, zone: string) => user.click(screen.getByRole("button", { name: labels.pickDeckCard(card, zone) }))
    await pick("Calm Unit", "main deck")
    await pick("Calm Spell", "main deck")
    await pick("Calm Rune", "runes")
    await pick("Calm Rune", "runes")
    expect(screen.getByRole("button", { name: labels.pickDeckCard("Calm Unit", "main deck") }).getAttribute("aria-pressed")).toBe("true")
    expect(screen.queryByRole("button", { name: labels.deckCard("Calm Unit", "main deck") })).toBeNull()
    expect(within(panel).getByText(labels.pickedCount(2))).toBeTruthy()

    // Edit: 3 Calm Units down to 2, every copy of both not in collection.
    await user.click(within(panel).getByRole("button", { name: labels.editPicked }))
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByText("This updates 2 cards in one go.")).toBeTruthy()
    await user.click(within(dialog).getByRole("button", { name: `Decrease ${labels.deckCopies("Calm Unit", "main deck")}` }))
    await user.click(within(dialog).getByRole("button", { name: "Not in collection" }))
    await user.click(within(dialog).getByRole("button", { name: labels.savePicked }))
    expect(screen.queryByRole("dialog")).toBeNull()
    const unit3 = screen.getByRole("button", { name: labels.pickDeckCard("Calm Unit", "main deck") })
    expect(unit3.textContent).toContain("2x")
    expect(within(unit3).getByTitle("Not in collection")).toBeTruthy()
    expect(within(screen.getByRole("button", { name: labels.pickDeckCard("Calm Rune", "runes") })).getByTitle("Available")).toBeTruthy()

    // Delete takes the picked cards out of the deck.
    await pick("Calm Spell", "main deck")
    await user.click(within(panel).getByRole("button", { name: labels.deletePicked }))
    expect(screen.queryByRole("button", { name: labels.pickDeckCard("Calm Spell", "main deck") })).toBeNull()
    expect(screen.getByRole("button", { name: labels.pickDeckCard("Calm Unit", "main deck") })).toBeTruthy()

    // Select again ends picking: its controls go and a click on a card takes a copy out again.
    await pick("Calm Unit", "main deck")
    await user.click(screen.getByRole("button", { name: labels.selectCards }))
    expect(screen.queryByRole("group", { name: labels.selection })).toBeNull()
    expect(screen.getByRole("button", { name: labels.selectCards }).getAttribute("aria-pressed")).toBe("false")
    expect(screen.getByRole("button", { name: labels.removeOneFromDeck("Calm Unit", "main deck") })).toBeTruthy()
    // Starting again starts with nothing picked.
    await user.click(screen.getByRole("button", { name: labels.selectCards }))
    expect(within(screen.getByRole("group", { name: labels.selection })).getByText(labels.pickedCount(0))).toBeTruthy()
  })

  test("grouping by type splits the main deck into units, spells and gear", async () => {
    const spell = { ...unit, _id: "c3", name: "Calm Spell", type: "Spell" }
    queries["catalog:list"] = [legend, champion, unit, spell, rune]
    const user = userEvent.setup()
    render(<DeckBuilderPage id="new" />)
    await goToStep(user, "Cards")
    await user.click(screen.getByRole("button", { name: labels.addToDeck("Calm Unit", "main deck") }))
    await user.click(screen.getByRole("button", { name: labels.addToDeck("Calm Unit", "main deck") }))
    await user.click(screen.getByRole("button", { name: labels.addToDeck("Calm Spell", "main deck") }))
    expect(screen.queryByRole("list", { name: "Main deck: Units" })).toBeNull()
    await user.click(screen.getByRole("button", { name: labels.groupByType }))
    expect(within(screen.getByRole("list", { name: "Main deck: Units" })).getByRole("button", { name: labels.removeOneFromDeck("Calm Unit", "main deck") })).toBeTruthy()
    expect(within(screen.getByRole("list", { name: "Main deck: Spells" })).getByRole("button", { name: labels.removeOneFromDeck("Calm Spell", "main deck") })).toBeTruthy()
    expect(screen.getByText("Units 2")).toBeTruthy()
    expect(screen.queryByRole("list", { name: "Main deck: Gear" })).toBeNull()
  })

  test("the Stats tab counts the main deck's copies and keeps the deck's filters when switching back", async () => {
    queries["catalog:list"] = [legend, champion, { ...unit, energy: 2 }, rune]
    const user = userEvent.setup()
    render(<DeckBuilderPage id="new" />)
    await goToStep(user, "Cards")
    await user.click(screen.getByRole("button", { name: labels.addToDeck("Calm Unit", "main deck") }))
    await user.click(screen.getByRole("button", { name: labels.groupByType }))
    await user.click(screen.getByRole("tab", { name: "Stats" }))
    // By topic, each metric's main deck beside the (empty, in the builder) sideboard.
    const costs = screen.getByRole("region", { name: labels.statsCosts })
    expect(within(costs).getByRole("group", { name: `${labels.energyCurve}: Main deck` })).toBeTruthy()
    expect(within(costs).getByRole("group", { name: `${labels.energyCurve}: Sideboard` }).textContent).toContain(labels.noStatsYet)
    // The card mix is a table: a row per type, a column per zone.
    const types = screen.getByRole("table", { name: labels.cardTypes })
    expect(within(types).getByRole("row", { name: /Units/ }).textContent).toContain("100%")
    await user.click(screen.getByRole("tab", { name: "Deck" }))
    expect(screen.getByRole("button", { name: labels.groupByType }).getAttribute("aria-pressed")).toBe("true")
  })

  test("the open deck is in the URL: a reload keeps it open, and closing takes it out", async () => {
    queries["decks:mine"] = [{ _id: "d1", ownerId: "u1", owner: "Alice", name: "Exile", updatedAt: 1, cards: [{ cardId: "c9", quantity: 1, zone: "legend", status: "available", card: legend }] }]
    const user = userEvent.setup()
    // Opened from its row: the deck goes in the URL, and closing takes the step back.
    const { unmount } = render(<DecksPage />)
    await user.click(screen.getByRole("button", { name: labels.viewDeck("Exile") }))
    expect(nav.params().get("deck")).toBe("d1")
    unmount()
    // A reload (or the link) opens it straight away.
    render(<DecksPage />)
    expect(screen.getByRole("dialog", { name: "Exile" })).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "Close" }))
    expect(nav.params().get("deck")).toBeNull()
    expect(screen.getByRole("button", { name: labels.viewDeck("Exile") }).closest("tr")?.hasAttribute("data-selected")).toBe(true)
    // A link to a deck that's private (or gone) says so.
    act(() => nav.reset("?deck=d9"))
    expect(screen.getByRole("dialog", { name: labels.deckNotShown })).toBeTruthy()
  })

  test("a deck goes public from its viewer; the community's decks are only to look at", async () => {
    queries["decks:mine"] = [{ _id: "d1", ownerId: "u1", owner: "Alice", name: "Exile", updatedAt: 1, cards: [{ cardId: "c9", quantity: 1, zone: "legend", status: "available", card: legend }] }]
    queries["decks:community"] = [
      {
        _id: "d2", ownerId: "u2", owner: "Bob", mine: false, public: true, name: "Bob's Riven", updatedAt: 2,
        cards: [
          { cardId: "c9", quantity: 1, zone: "legend", status: "available", card: legend },
          { cardId: "c6", quantity: 2, zone: "main", status: "posted", card: unit },
        ],
      },
    ]
    const user = userEvent.setup()
    nav.reset("?deck=d1")
    render(<DecksPage />)
    // From its Share dialog, beside the exports; a private deck has no link to copy yet.
    await user.click(within(screen.getByRole("dialog", { name: "Exile" })).getByRole("button", { name: labels.exportDeck("Exile") }))
    const share = screen.getAllByRole("dialog", { name: "Exile" }).at(-1)!
    expect(within(share).queryByRole("button", { name: labels.copyLink })).toBeNull()
    await user.click(within(share).getByRole("button", { name: labels.makePublic }))
    expect(mutations["decks:setPublic"]).toHaveBeenCalledWith({ id: "d1", public: true })
    await user.keyboard("{Escape}")
    await user.click(screen.getByRole("button", { name: "Close" }))

    await user.click(screen.getByRole("tab", { name: labels.communityDecks }))
    const table = screen.getByRole("table", { name: labels.communityDecks })
    expect(table.textContent).toContain("Bob")
    await user.click(within(table).getByRole("button", { name: labels.viewDeck("Bob's Riven") }))
    const viewer = screen.getByRole("dialog", { name: "Bob's Riven" })
    // No editing, no going public, no picking cards; Export stays, to build one's own from it.
    for (const name of [labels.editDeck("Bob's Riven"), labels.selectCards]) expect(within(viewer).queryByRole("button", { name })).toBeNull()
    await user.click(within(viewer).getByRole("button", { name: labels.exportDeck("Bob's Riven") }))
    const theirs = screen.getAllByRole("dialog", { name: "Bob's Riven" }).at(-1)!
    expect(within(theirs).getByRole("button", { name: labels.copyLink })).toBeTruthy()
    expect(within(theirs).queryByRole("button", { name: labels.makePublic })).toBeNull()
    expect(within(theirs).queryByRole("button", { name: labels.makePrivate })).toBeNull()
    await user.keyboard("{Escape}")
    // A card opens larger, with no statuses to change, and Done saves nothing.
    await user.click(within(viewer).getByRole("button", { name: labels.deckCard("Calm Unit", "main deck") }))
    const card = screen.getByRole("dialog", { name: "Calm Unit" })
    expect(within(card).queryByRole("group", { name: labels.cardStatuses("Calm Unit") })).toBeNull()
    await user.click(within(card).getByRole("button", { name: "Done" }))
    expect(mutations["decks:save"]).not.toHaveBeenCalled()
  })

  test("on the table, the viewer lays the deck out in zones and the hand on the mat", async () => {
    queries["decks:mine"] = [
      {
        _id: "d1", ownerId: "u1", name: "Exile", updatedAt: Date.UTC(2026, 10, 3),
        cards: [
          { cardId: "c9", quantity: 1, zone: "legend", status: "available", card: legend },
          { cardId: "c6", quantity: 3, zone: "main", status: "available", card: unit },
          { cardId: "c5", quantity: 12, zone: "rune", status: "available", card: rune },
        ],
      },
    ]
    const user = userEvent.setup()
    render(<DecksPage />)
    await user.click(screen.getByRole("button", { name: labels.viewDeck("Exile") }))
    await user.click(screen.getByRole("button", { name: labels.onTheTable }))
    const mat = screen.getByRole("region", { name: labels.deckOnTable })
    // The grid's own views step aside; an empty sideboard isn't printed on the mat.
    expect(screen.queryByRole("button", { name: labels.deckAsList })).toBeNull()
    expect(within(mat).queryByRole("region", { name: "Sideboard" })).toBeNull()
    // Every copy lies on the table as a card of its own, in one run: three of the unit, twelve runes.
    const main = within(mat).getByRole("list", { name: "Main deck" })
    expect(main.querySelectorAll("[data-copy]")).toHaveLength(3)
    expect(within(mat).getByRole("list", { name: "Runes" }).querySelectorAll("[data-copy]")).toHaveLength(12)
    // A filter takes cards off the mat but leaves them in place for its measuring: the cards keep their size. (On a
    // phone the search opens from its key.)
    await user.click(within(screen.getByRole("dialog", { name: "Exile" })).getByRole("button", { name: labels.searchDeck }))
    await user.type(within(screen.getByRole("dialog", { name: "Exile" })).getByPlaceholderText(labels.searchDeck), "Rune")
    expect(main.querySelector("li")!.hasAttribute("data-off")).toBe(true)
    await user.clear(within(screen.getByRole("dialog", { name: "Exile" })).getByPlaceholderText(labels.searchDeck))
    expect(main.querySelector("li")!.hasAttribute("data-off")).toBe(false)
    // The table is only to look at: a card names itself and its copies but isn't a button, and there's no picking.
    expect(within(main).getByRole("img", { name: "3 × Calm Unit: Available" })).toBeTruthy()
    expect(within(mat).queryByRole("button")).toBeNull()
    // Nor does anything pop up over it under the pointer.
    expect(main.querySelector<HTMLElement>("[data-slot='card-art']")!.dataset.preview).toBe("none")
    expect(screen.queryByRole("button", { name: labels.selectCards })).toBeNull()
    // The mode holds across tabs: the sample hand is dealt onto the mat.
    await user.click(screen.getByRole("tab", { name: "Sample hand" }))
    const hand = within(screen.getByRole("region", { name: labels.handOnTable })).getByRole("list", { name: labels.openingHand })
    expect(within(hand).getAllByRole("button", { name: labels.pickForMulligan("Calm Unit") })).toHaveLength(3)
  })

  test("the Sample hand tab deals the main deck and mulligans a picked card once", async () => {
    const user = userEvent.setup()
    render(<DeckBuilderPage id="new" />)
    await goToStep(user, "Cards")
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole("button", { name: labels.addToDeck("Calm Unit", "main deck") }))
    await goToStep(user, "Runes")
    for (let i = 0; i < 4; i++) await user.click(screen.getByRole("button", { name: labels.addToDeck("Calm Rune", "runes") }))
    await user.click(screen.getByRole("tab", { name: "Sample hand" }))
    // Two runes on turn 1 going first, three on the draw.
    // Turn 1: the card drawn after the hand (none left here: all three are in hand), then the runes.
    const runes = screen.getByRole("list", { name: labels.firstTurn })
    expect(within(runes).getAllByText("Calm Rune")).toHaveLength(2)
    await user.click(screen.getByRole("radio", { name: labels.onTheDrawShort }))
    expect(within(runes).getAllByText("Calm Rune")).toHaveLength(3)
    // Three copies in the deck: all three in hand, none left to draw.
    const hand = screen.getByRole("list", { name: labels.openingHand })
    expect(within(hand).getAllByRole("listitem")).toHaveLength(3)
    expect(screen.getByRole("button", { name: labels.mulligan }).hasAttribute("disabled")).toBe(true)
    await user.click(within(hand).getAllByRole("button", { name: labels.pickForMulligan("Calm Unit") })[0])
    await user.click(screen.getByRole("button", { name: labels.mulligan }))
    // One mulligan a game: the key stays off until a new hand.
    expect(screen.getByRole("button", { name: labels.mulligan }).hasAttribute("disabled")).toBe(true)
    expect(screen.getByText(labels.mulliganedToBottom(["Calm Unit"]))).toBeTruthy()
    expect(screen.getByRole("table", { name: labels.drawOdds })).toBeTruthy()
    // Any game: from a fresh shuffle, a three-card deck always opens with its card.
    await user.click(screen.getByRole("button", { name: labels.oddsAnyGame }))
    const fresh = screen.getByRole("table", { name: labels.freshShuffle })
    // Grouped by copies: one row for the 3-ofs, listing their cards.
    const threes = within(fresh).getByRole("row", { name: new RegExp(labels.copiesEach(3, 1)) })
    expect(threes.textContent).toContain("Calm Unit")
    expect(threes.textContent).toContain("100%")
  })

  test("the deck is searched by name and filtered by the legend's colours", async () => {
    const user = userEvent.setup()
    render(<DeckBuilderPage id="new" />)
    await user.click(screen.getByRole("button", { name: labels.addToDeck("Riven, The Exile", "legend") }))
    await goToStep(user, "Champions")
    await user.click(screen.getByRole("button", { name: labels.addToDeck("Riven, Broken Blade", "chosen champion") }))
    await goToStep(user, "Cards")
    await user.click(screen.getByRole("button", { name: labels.addToDeck("Calm Unit", "main deck") }))
    const inDeck = (card: string, zone: string) => screen.queryByRole("button", { name: labels.removeOneFromDeck(card, zone) })
    // Only Riven's colours, Calm and Chaos, are offered, in the filters (a phone's panel).
    await openFilters(user)
    expect(screen.queryByRole("button", { name: labels.filterDeckColour("Fury") })).toBeNull()
    await user.click(screen.getByRole("button", { name: labels.filterDeckColour("Chaos") }))
    expect(inDeck("Calm Unit", "main deck")).toBeNull()
    expect(inDeck("Riven, Broken Blade", "chosen champion")).toBeTruthy()
    await user.click(screen.getByRole("button", { name: labels.filterDeckColour("Chaos") }))
    // By type: only spells leaves out the units, the champion among them.
    await user.click(screen.getByRole("button", { name: "Spells" }))
    expect(inDeck("Calm Unit", "main deck")).toBeNull()
    expect(inDeck("Riven, Broken Blade", "chosen champion")).toBeNull()
    await user.click(screen.getByRole("button", { name: "Units" }))
    expect(inDeck("Calm Unit", "main deck")).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "Units" }))
    await user.click(screen.getByRole("button", { name: "Spells" }))
    await user.keyboard("{Escape}")
    // On a phone the search opens from its key, in the toolbar's place.
    await user.click(screen.getByRole("button", { name: labels.searchDeck }))
    await user.type(screen.getByRole("textbox", { name: labels.searchDeck }), "calm")
    expect(inDeck("Calm Unit", "main deck")).toBeTruthy()
    expect(inDeck("Riven, Broken Blade", "chosen champion")).toBeNull()
    // The search's clear button empties it in one go.
    const deckSearch = screen.getByRole("textbox", { name: labels.searchDeck }).closest("[data-slot]")!.parentElement!
    await user.click(within(deckSearch).getByRole("button", { name: labels.clearSearch }))
    expect((screen.getByRole("textbox", { name: labels.searchDeck }) as HTMLInputElement).value).toBe("")
    expect(inDeck("Riven, Broken Blade", "chosen champion")).toBeTruthy()
    // Closing it gives the toolbar back.
    await user.click(screen.getByRole("button", { name: labels.closeSearch }))
    expect(screen.queryByRole("textbox", { name: labels.searchDeck })).toBeNull()
    expect(screen.getByRole("button", { name: labels.selectCards })).toBeTruthy()
  })

  test("searching a champion's name or legend title in the builder finds their signature card", async () => {
    queries["catalog:list"] = [...deckCatalogue, { ...unit, _id: "c4", name: "Shattered Blade", type: "Spell", supertype: "Signature", tags: ["Riven"] }]
    const user = userEvent.setup()
    render(<DeckBuilderPage id="new" />)
    await goToStep(user, "Cards")
    await user.click(screen.getByRole("button", { name: labels.searchDeckCards }))
    await user.type(screen.getByRole("textbox", { name: labels.searchDeckCards }), "riven")
    const offered = (name: string) => screen.queryByRole("button", { name: labels.addToDeck(name, "main deck") }) !== null
    expect([offered("Shattered Blade"), offered("Calm Unit")]).toEqual([true, false])
    await user.clear(screen.getByRole("textbox", { name: labels.searchDeckCards }))
    await user.type(screen.getByRole("textbox", { name: labels.searchDeckCards }), "the exile")
    expect([offered("Shattered Blade"), offered("Calm Unit")]).toEqual([true, false])
  })

  test("clicking a card's art adds it to the main deck once the legend and chosen champion are in", async () => {
    const user = userEvent.setup()
    const { container } = render(<DeckBuilderPage id="new" />)
    const art = (name: string) => container.querySelector(`[data-card-tile]:has([title="${name}"]) [data-tile-art]`) as HTMLElement
    await goToStep(user, "Cards")
    await user.click(art("Calm Unit"))
    expect(screen.queryByRole("button", { name: labels.removeOneFromDeck("Calm Unit", "main deck") })).toBeNull()
    await goToStep(user, "Legends")
    await user.click(art("Riven, The Exile"))
    await goToStep(user, "Champions")
    await user.click(art("Riven, Broken Blade"))
    await goToStep(user, "Cards")
    await user.click(art("Calm Unit"))
    await user.click(art("Calm Unit"))
    expect(screen.getByRole("button", { name: labels.removeOneFromDeck("Calm Unit", "main deck") }).textContent).toContain("2x")
  })

  test("a card stops at 3 copies across main deck and sideboard; runes go past 3; clicking a deck card takes one out", async () => {
    const user = userEvent.setup()
    render(<DeckBuilderPage id="new" />)
    await trackCards(user)
    await goToStep(user, "Cards")
    const main = screen.getByRole("button", { name: labels.addToDeck("Calm Unit", "main deck") })
    await user.click(main)
    await user.click(main)
    await user.click(screen.getByRole("button", { name: labels.addToDeck("Calm Unit", "sideboard") }))
    expect(main.hasAttribute("disabled")).toBe(true)
    // The browsing tile counts the copies in the deck on its art: 2 in the main deck and 1 in the sideboard.
    expect(screen.getByText("3x")).toBeTruthy()
    expect(screen.getByRole("button", { name: labels.addToDeck("Calm Unit", "sideboard") }).hasAttribute("disabled")).toBe(true)
    // The deck shows each card as a stamp of its art; opening it gives its copies in each status, and removal.
    await user.click(screen.getByRole("button", { name: labels.deckCard("Calm Unit", "main deck") }))
    const statusCopies = (status: string) => `Increase ${labels.statusCopies(status, "Calm Unit", "main deck")}`
    expect(screen.getByRole("button", { name: statusCopies("Available") }).hasAttribute("disabled")).toBe(true)
    // At the cap, one more awaiting postage moves a copy over from available: 1 of each, still 2 in the main deck.
    await user.click(screen.getByRole("button", { name: statusCopies("Awaiting postage") }))
    await user.click(screen.getByRole("button", { name: "Done" }))
    const stamp = screen.getByRole("button", { name: labels.removeOneFromDeck("Calm Unit", "main deck") })
    expect(within(stamp).getByTitle("1 available").textContent).toContain("1")
    expect(within(stamp).getByTitle("1 awaiting postage")).toBeTruthy()
    expect(stamp.textContent).toContain("2x")
    // On a phone the status filters are in the filters panel.
    await openFilters(user)
    await user.click(screen.getByRole("button", { name: labels.filterStatus("Awaiting postage") }))
    expect(screen.getByRole("button", { name: labels.removeOneFromDeck("Calm Unit", "main deck") })).toBeTruthy()
    await user.click(screen.getByRole("button", { name: labels.filterStatus("Awaiting postage") }))
    await user.keyboard("{Escape}")

    await goToStep(user, "Runes")
    const addRune = screen.getByRole("button", { name: labels.addToDeck("Calm Rune", "runes") })
    for (let i = 0; i < 4; i++) await user.click(addRune)
    expect(screen.getByRole("button", { name: labels.removeOneFromDeck("Calm Rune", "runes") }).textContent).toContain("4x")
    // The list view shows the same card as a line, with its count, status and the same menu.
    await user.click(screen.getByRole("button", { name: labels.deckAsList }))
    const runes = screen.getByRole("list", { name: "Legend, chosen champion and runes" })
    expect(runes.textContent).toContain("Calm Rune")
    expect(runes.textContent).toContain("4x")
    expect(within(runes).getByRole("button", { name: labels.deckCard("Calm Rune", "runes") })).toBeTruthy()
    await user.click(screen.getByRole("button", { name: labels.deckAsGrid }))
    // A click on a card in the deck takes one copy out; the last click takes the card out.
    await user.click(screen.getByRole("button", { name: labels.removeOneFromDeck("Calm Rune", "runes") }))
    expect(screen.getByRole("button", { name: labels.removeOneFromDeck("Calm Rune", "runes") }).textContent).toContain("3x")
    // Each deck card carries its status; the status filters narrow the cards shown.
    expect(within(screen.getByRole("button", { name: labels.removeOneFromDeck("Calm Rune", "runes") })).getByTitle("Available")).toBeTruthy()
    await openFilters(user)
    await user.click(screen.getByRole("button", { name: labels.filterStatus("Lent") }))
    expect(screen.queryByRole("button", { name: labels.removeOneFromDeck("Calm Rune", "runes") })).toBeNull()
    await user.click(screen.getByRole("button", { name: labels.filterStatus("Lent") }))
    await user.keyboard("{Escape}")
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole("button", { name: labels.removeOneFromDeck("Calm Rune", "runes") }))
    expect(screen.queryByRole("button", { name: labels.removeOneFromDeck("Calm Rune", "runes") })).toBeNull()
  })
})
