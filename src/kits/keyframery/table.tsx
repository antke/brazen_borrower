"use client"

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import type { Card } from "@/core/cards"
import mark from "@/images/borrower_mark.png"
import { Item } from "@/kits/keyframery/ui/item"
import { CardArt, LARGE_PREVIEW, isLandscape } from "./cards"
import { choreograph, fitKey, fitMat, light, spotsOf, type Spot } from "./table-motion"

/* The table: a deck laid out on a playmat, the way players photograph one. Sleeved cards set down by hand in chains,
   each card over the one before so only its left edge (cost, colour, name) shows, every copy a card of its own. Its
   look is in globals.css ([data-mat], [data-pile]). */

/** A number in -1..1 from `seed` and `salt`, the same every render: a card stays where it was set down. */
function wobble(seed: string, salt: number) {
  let h = 2166136261 ^ salt
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  return ((h >>> 0) % 2001) / 1000 - 1
}

/** The surface the cards lie on, photographed from where the player sits: every card on it is the same size. `fit`: a
    real 24 × 14 mat with its cards true to size on it, as large as the space allows and centred in it, never stretched
    (table-motion.ts fitMat); give it a height (flex-1 in a column). It also moves its cards as hands would when they
    come and go. Otherwise the cards size with its width; `close`: a few cards (a hand), shot from nearer, so larger. */
export function Playmat({
  label,
  close,
  fit,
  children,
  className,
}: {
  label: string
  close?: boolean
  fit?: boolean
  children: ReactNode
  className?: string
}) {
  const frame = useRef<HTMLDivElement>(null)
  const ref = useRef<HTMLDivElement>(null)
  const [, resized] = useState(0)
  // Where every run lay after the last render, and at what card size.
  const laid = useRef<{ card: string; spots: Map<string, Spot> }>(null)
  // What the last fit was for (table-motion.ts fitKey).
  const fitted = useRef("")
  // When the cards on their way have arrived and take the light of where they lie.
  const relight = useRef<ReturnType<typeof setTimeout>>(undefined)
  // A resize refits the cards and relights them. A fitted mat sizes itself, so it's the space round it that's watched.
  useEffect(() => {
    const observer = new ResizeObserver(() => resized((n) => n + 1))
    observer.observe((fit ? frame : ref).current!)
    return () => observer.disconnect()
  }, [fit])
  // After every render (cards in or out, a filter) and every resize.
  useLayoutEffect(() => {
    const mat = ref.current
    if (!mat) return
    if (!fit) return light(mat, spotsOf(mat))
    // Refit only when the room or the cards changed. A filter, or any other render, leaves the size and spacing as they
    // were, and refitting anyway repaints every card on the mat (about a quarter of a second for a whole deck).
    if (fitKey(frame.current!, mat) !== fitted.current) {
      fitMat(frame.current!, mat)
      fitted.current = fitKey(frame.current!, mat)
    }
    // Then the moves from where the cards lay to where they lie now: none on first showing, when the cards changed size
    // (a resize; they'd only drift), or where motion is unwanted.
    const card = mat.style.getPropertyValue("--card")
    const spots = spotsOf(mat)
    const before = laid.current
    laid.current = { card, spots }
    const moves =
      before?.card === card && "animate" in mat && !matchMedia("(prefers-reduced-motion: reduce)").matches
        ? choreograph(mat, before.spots, spots)
        : undefined
    // The lamp's light is worked out for where a card lies, so a card on its way keeps the light it had, dimmed
    // (data-relight, globals.css), and only takes the light of its new spot once it's there, fading back in: the card
    // moves under the light, not the light under the card.
    // Cards still on their way from an earlier move keep waiting too.
    light(mat, spots, [...(moves?.piles ?? []), ...mat.querySelectorAll<HTMLElement>("[data-relight]")])
    if (moves?.piles.length) {
      for (const pile of moves.piles) pile.toggleAttribute("data-relight", true)
      clearTimeout(relight.current)
      relight.current = setTimeout(() => {
        for (const pile of mat.querySelectorAll("[data-relight]")) pile.removeAttribute("data-relight")
        light(mat, spotsOf(mat))
      }, moves.settled)
    }
  })
  useEffect(() => () => clearTimeout(relight.current), [])
  const mat = (
    <div
      ref={ref}
      data-mat={close ? "close" : ""}
      role="region"
      aria-label={label}
      className={fit ? undefined : className}
      style={{ "--mat-print": `url(${mark.src})` } as CSSProperties}
    >
      {/* The mat as a photo of one is made up (globals.css): its print, the cloth it's printed on, the fibres poking
          through the ink and the lamp's light on them, under the cards; the camera's grain and vignette over everything. */}
      <span data-mat-art="" aria-hidden="true" />
      <span data-mat-cloth="" aria-hidden="true" />
      <span data-mat-fibres="" aria-hidden="true" />
      <span data-mat-light="" aria-hidden="true" />
      {children}
      <span data-mat-lens="" aria-hidden="true" />
    </div>
  )
  return fit ? (
    <div ref={frame} data-mat-frame="" className={className}>
      {mat}
    </div>
  ) : (
    mat
  )
}

/** A group of cards on the mat, unlabelled as on a real one (its name goes to screen readers). Give it `<li>`s. `lie`:
    in a chain, each card over the one before (the sideboard); in a chain with each card's copies gathered close, so
    the top copy shows more of its art (the main deck); a tighter chain (runes); a chain of
    battlefields on their side; or apart, side by side (the legend and champion, a hand). `deal`: the cards come in a
    beat apart, as dealt. `perRow`: a chain wraps after about that many cards, as a sideboard lies in rows of five. */
export function MatZone({
  label,
  lie = "chain",
  deal,
  perRow,
  children,
}: {
  label: string
  lie?: "chain" | "grouped" | "tight" | "field" | "apart"
  deal?: boolean
  perRow?: number
  children: ReactNode
}) {
  return (
    <section
      aria-label={label}
      data-mat-zone={lie}
      data-deal={deal ? "" : undefined}
      data-per-row={perRow ? "" : undefined}
      style={perRow ? ({ "--per-row": perRow } as CSSProperties) : undefined}
    >
      <h3 className="sr-only">{label}</h3>
      <ul aria-label={label} data-mat-cards="">
        {children}
      </ul>
    </section>
  )
}

/** One card's `copies` on the table, each a sleeved card laid over the one before. Cards on a table just lie there:
    nothing rises or pops up under the pointer, and nothing is drawn on them. With `onClick` (a hand's mulligan pick) the
    whole run is one button (give it an `aria-label`), and `checked` slides it up out of line. `seed` (the card's key)
    sets how each copy lies, the same each time. */
export function TableCard({
  card,
  seed,
  copies = 1,
  checked,
  ...props
}: {
  card: Card
  seed: string
  copies?: number
  checked?: boolean
  onClick?: () => void
  role?: string
  "aria-label"?: string
  "aria-pressed"?: boolean
}) {
  const landscape = isLandscape(card)
  const at = (salt: number, by: number) => wobble(seed, salt) * by
  const laid = Array.from({ length: copies }, (_, i) => {
    // Each copy turned and shifted its own way, as a hand sets them down; and the card inside each sleeve slipped a
    // little off true, as cards go in by hand (--slip, in % of the card, staying inside the sleeve's margin).
    // --i: its place in the run, which tells the lighting how far along the run it lies. --wear: how scuffed its
    // sleeve is from handling; --rub-*: the patch where most of that friction was, its own place and size on each
    // sleeve. --bend: how far the card bows from being handled, mostly hardly at all (squared), along its length or
    // its width. --c-*: each corner of the sleeve worn round its own amount, mostly barely (squared). --fold: about
    // one sleeve in five has a corner bent in a little (--fold-a picks which).
    const bend = at(80 + i, 1)
    const corner = (salt: number) => (0.004 + 0.02 * at(salt, 1) ** 2).toFixed(4)
    const folded = at(95 + i, 1) > 0.6
    const lie = {
      "--i": i,
      "--wear": (0.55 + 0.45 * Math.abs(at(70 + i, 1))).toFixed(2),
      "--wear-x": `${Math.round(at(71 + i, 120))}px`,
      "--wear-y": `${Math.round(at(72 + i, 120))}px`,
      "--rub-x": `${Math.round(50 + at(73 + i, 32))}%`,
      "--rub-y": `${Math.round(50 + at(74 + i, 34))}%`,
      "--rub-w": `${Math.round(48 + at(75 + i, 18))}%`,
      "--rub-h": `${Math.round(38 + at(76 + i, 14))}%`,
      "--bend": (bend * bend).toFixed(2),
      "--bend-a": `${(at(81 + i, 1) > 0 ? 0 : 90) + (bend > 0 ? 0 : 180) + Math.round(at(82 + i, 15))}deg`,
      "--tilt": `${at(10 + i, 1.2)}deg`,
      "--dx": `${at(20 + i, 2)}px`,
      "--dy": `${at(30 + i, 0.6)}px`,
      "--slip-x": `${at(40 + i, 0.6)}%`,
      "--slip-y": `${at(50 + i, 0.45)}%`,
      "--slip-r": `${at(60 + i, 0.3)}deg`,
      "--c-tl": corner(90 + i),
      "--c-tr": corner(91 + i),
      "--c-br": corner(92 + i),
      "--c-bl": corner(93 + i),
      "--fold": folded ? `${(1.6 + 2.4 * Math.abs(at(96 + i, 1))).toFixed(1)}%` : "0%",
      "--fold-on": folded ? 1 : 0,
      "--fold-a": `${[135, 225, 315, 45][Math.floor((at(97 + i, 1) + 1) * 1.999)]}deg`,
      // How far this sleeve's slight angle shifts the lamp's glare on it, in card widths: no two lie quite flat alike.
      "--glint": at(98 + i, 0.12).toFixed(3),
    } as CSSProperties
    return (
      <span key={i} data-copy="" style={lie}>
        <CardArt src={card.imageUrl} size={160} preview={LARGE_PREVIEW} zoom={false} landscape={landscape} className="h-auto w-full" />
        <span data-sleeve-edge="" aria-hidden="true" />
      </span>
    )
  })
  return (
    <div data-pile="" data-seed={seed} data-landscape={landscape ? "" : undefined} data-picked={checked ? "" : undefined} style={{ "--copies": copies, "--nudge-y": `${at(1, 0.5)}px` } as CSSProperties}>
      {/* Only a card to pick (a hand's mulligan) is a kit control; the rest just lie there, a plain element with none of a
          control's hover tracking or entrance. */}
      {props.onClick ? (
        <Item render={<button type="button" />} data-table-card="" title={card.name} {...props}>
          {laid}
        </Item>
      ) : (
        <div data-table-card="" title={card.name} {...props}>
          {laid}
        </div>
      )}
    </div>
  )
}
