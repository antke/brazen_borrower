"use client"

import { ChevronDownIcon, ChevronUpIcon, PlusIcon, XIcon } from "lucide-react"
import Link from "next/link"
import { comparisonLink } from "@/core/tournament-explorer"
import { useState } from "react"
import { cardMeta } from "@/core/cards"
import { comparisonRows, useTournamentComparison, type ComparisonZone } from "@/core/deck-comparison"
import { baseName, type DeckDraft } from "@/core/decks"
import { labels } from "@/core/labels"
import { CardArt } from "./cards"
import { EmptyNote } from "./fields"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Item, ItemActions, ItemContent, ItemDescription, ItemFooter, ItemMedia, ItemTitle } from "./ui/item"
import { SegmentedControl, SegmentedControlItem } from "./ui/segmented-control"

function revealDetails(element: HTMLDivElement | null) {
  element?.scrollIntoView({ block: "nearest" })
}

const sections = { main: "Main deck", side: "Sideboard" }
const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 })

type Props = { legend: string; draft: DeckDraft; onAdd?: (cardId: string) => void }

export function TournamentComparison({ legend, draft, onAdd }: Props) {
  const { sample, zone, changeZone, withCard, setWithCard, latestEvent, failed, retry } = useTournamentComparison(legend)
  const [expanded, setExpanded] = useState<string>()
  if (failed)
    return (
      <div className="flex flex-col items-start gap-2">
        <EmptyNote>Couldn’t load tournament lists. You can still browse the catalogue.</EmptyNote>
        <Button size="sm" onClick={retry}>{labels.retryTournamentLists}</Button>
      </div>
    )
  if (!sample || draft.loading) return <EmptyNote>Loading tournament lists…</EmptyNote>
  const { total, excluded } = sample
  const rows = comparisonRows(sample, draft.results, draft.lines, zone)
  const section = sections[zone].toLowerCase()
  function filterLists(name?: string) {
    setWithCard(name)
    setExpanded(undefined)
  }
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <Item variant="muted" size="sm" className="flex-1 max-sm:basis-full">
          <ItemContent aria-live="polite">
            <ItemTitle>{legend} · {total} {total === 1 ? "list" : "lists"}</ItemTitle>
            <ItemDescription>All champions · Events through {latestEvent}</ItemDescription>
            {excluded > 0 && <ItemDescription>{excluded} {excluded === 1 ? "list" : "lists"} excluded for missing or invalid data</ItemDescription>}
            {withCard && <ItemTitle>With {withCard}</ItemTitle>}
          </ItemContent>
          {withCard && (
            <ItemActions>
              <Button size="icon-sm" aria-label={labels.clearListFilter} onClick={() => filterLists()}>
                <XIcon aria-hidden="true" />
              </Button>
            </ItemActions>
          )}
        </Item>
        <Button size="sm" render={<Link href={comparisonLink(legend, zone, withCard)} target="_blank" rel="noopener" />}>
          {labels.tournamentBrowse}
        </Button>
        <SegmentedControl
          aria-label={labels.comparisonZone}
          value={zone}
          onValueChange={(next) => {
            changeZone(next as ComparisonZone)
            setExpanded(undefined)
          }}
        >
          <SegmentedControlItem value="main">{sections.main}</SegmentedControlItem>
          <SegmentedControlItem value="side">{sections.side}</SegmentedControlItem>
        </SegmentedControl>
      </div>
      {!total ? (
        <EmptyNote>No comparable {section} lists for this legend.</EmptyNote>
      ) : !rows.length ? (
        <EmptyNote>No cards match these filters.</EmptyNote>
      ) : (
        <ul key={zone + (withCard ?? "")} aria-label={labels.browseDeckCards} className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain">
          {rows.map(({ card, included, distribution, yours }) => {
            const rate = percent.format(included / total)
            const open = expanded === card._id
            const name = baseName(card.name)
            return (
              <li key={card._id} data-browse-card={card._id} className="mx-1 first:mt-1 last:mb-1">
                <Item size="sm" variant="outline" data-picked={open ? "" : undefined} data-in-deck={yours ? "" : undefined}>
                  <ItemMedia>
                    <CardArt src={card.imageUrl} size={40} />
                  </ItemMedia>
                  <ItemContent>
                    <ItemTitle>{card.name}</ItemTitle>
                    <ItemDescription>{cardMeta(card)}</ItemDescription>
                  </ItemContent>
                  <ItemActions className="flex-wrap max-sm:basis-full max-sm:justify-between">
                    <Badge variant={yours ? "default" : "secondary"}>Yours {yours}×</Badge>
                    <Button
                      size="sm"
                      aria-label={labels.tournamentUsage(name, rate)}
                      aria-expanded={open}
                      onClick={() => setExpanded(open ? undefined : card._id)}
                    >
                      {rate}<span className="max-sm:hidden">of lists</span>
                      {open ? <ChevronUpIcon aria-hidden="true" /> : <ChevronDownIcon aria-hidden="true" />}
                    </Button>
                    <Button
                      size="icon-sm"
                      aria-label={labels.addToDeck(card.name, section)}
                      disabled={draft.room(card, zone) === 0}
                      onClick={() => {
                        draft.add(card, zone)
                        onAdd?.(card._id)
                      }}
                    >
                      <PlusIcon aria-hidden="true" />
                    </Button>
                  </ItemActions>
                  {open && (
                    <ItemFooter ref={revealDetails} className="flex-col items-start">
                      <ItemTitle>{name} in the {section} · {included} of {total} {total === 1 ? "list" : "lists"}</ItemTitle>
                      {zone === "main" && <ItemDescription>Counts exclude the chosen champion.</ItemDescription>}
                      <div className="flex flex-wrap gap-2">
                        {distribution.map((count, copies) => (
                          <Badge key={copies} variant={copies === yours ? "default" : "outline"}>
                            {copies}× · {count} {count === 1 ? "list" : "lists"}
                          </Badge>
                        ))}
                      </div>
                      {!withCard && included > 0 && included < total && (
                        <Button size="sm" onClick={() => filterLists(name)} aria-label={labels.onlyListsWith(name)}>Only these lists</Button>
                      )}
                    </ItemFooter>
                  )}
                </Item>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
