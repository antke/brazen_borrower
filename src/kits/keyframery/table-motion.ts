/* How cards come and go on the table (table.tsx), done as a person would with real cards. When a filter or an edit
   takes cards off the mat, neighbouring runs leaving together are pushed into one stack, lifted and slid off; the cards
   left slide over to close the gaps; cards coming back are set down as a stack and spread out into their runs. */

/** Where a card's run (its pile, by seed) lay, in the mat's own coordinates. */
export type Spot = { x: number; y: number }

/** Consecutive items that `pick` keeps, as runs: neighbours on the table that move as one. */
export function runsOf<T>(items: T[], pick: (item: T) => boolean): T[][] {
  const runs: T[][] = []
  let run: T[] = []
  for (const item of items) {
    if (pick(item)) run.push(item)
    else if (run.length) {
      runs.push(run)
      run = []
    }
  }
  if (run.length) runs.push(run)
  return runs
}

/** Every run on the mat now, by seed. */
export function spotsOf(mat: HTMLElement) {
  const spots = new Map<string, Spot>()
  for (const pile of mat.querySelectorAll<HTMLElement>("[data-mat-cards] > li:not([data-off]) [data-pile]"))
    spots.set(pile.dataset.seed!, onMat(pile, mat))
  return spots
}

/** Where `el` lies on the mat, in the mat's own flat coordinates: the mat is seen in perspective (globals.css), so
    where things show on the screen is foreshortened, but how far cards move and how the lamp lights them is measured
    on the mat itself. Its layout spot, without any turn or nudge. */
function onMat(el: HTMLElement, mat: HTMLElement): Spot {
  let [x, y] = [0, 0]
  for (let at: HTMLElement | null = el; at && at !== mat; at = at.offsetParent as HTMLElement | null) {
    x += at.offsetLeft
    y += at.offsetTop
  }
  return { x, y }
}

/** A standard playmat, 24 × 14 in, and a card on it, 63 × 88 mm: the proportions a player knows. */
const MAT_MM = { width: 610, height: 356 }
const CARD_MM = 63

/** Sizes the mat as a real one: the largest 24 × 14 it can be inside `frame`, never stretched to fill it (the frame
    centres it), and every card its true size on it. The cards stay that size; what gives, to fit them all on, is how
    far they overlap (--squeeze, 0 loose to 1 tight), the least that does. Measured with the filtered-out cards back on
    the mat, so a filter never changes the spacing. Only if a deck holds more cards than any mat would are they shrunk. */
export function fitMat(frame: HTMLElement, mat: HTMLElement) {
  // Let go of the old size first, so a frame sized by its content can grow as well as shrink.
  mat.style.width = mat.style.height = "0px"
  const ratio = MAT_MM.width / MAT_MM.height
  const width = Math.min(frame.clientWidth, (frame.clientHeight || Infinity) * ratio)
  if (width < 1) return
  mat.style.width = `${width}px`
  mat.style.height = `${width / ratio}px`
  // --card is the sleeve's width: the card's, and the sleeve's margins either side.
  const side = Number(getComputedStyle(mat).getPropertyValue("--sleeve-side")) || 0
  const card = (width * CARD_MM) / MAT_MM.width / (1 - 2 * side)
  const fits = () => mat.scrollHeight <= mat.clientHeight + 1 && mat.scrollWidth <= mat.clientWidth + 1
  const lay = (squeeze: number, size = card) => {
    mat.style.setProperty("--card", `${size}px`)
    mat.style.setProperty("--squeeze", squeeze.toFixed(3))
    return fits()
  }
  mat.toggleAttribute("data-measuring", true)
  if (!lay(0)) {
    if (lay(1)) {
      let [loose, tight] = [0, 1]
      while (tight - loose > 0.02) {
        const mid = (loose + tight) / 2
        if (lay(mid)) tight = mid
        else loose = mid
      }
      lay(tight)
    } else {
      let [low, high] = [20, card]
      while (high - low > 1) {
        const mid = (low + high) / 2
        if (lay(1, mid)) low = mid
        else high = mid
      }
      lay(1, low)
    }
  }
  mat.dataset.fit = fits() ? "" : "over"
  mat.toggleAttribute("data-measuring", false)
}

/** One lamp lights the whole mat (globals.css: --light and where it hangs), so each run needs to know where on the mat
    it lies to catch the light for that spot: the mat's size and every run's spot, as CSS variables. And which way, and
    how far, its shadow falls: straight away from the lamp, longer the further off it is for the lamp's height
    (--shadow-x/-y, the run's offset from below the lamp over the lamp's height above the table). */
export function light(mat: HTMLElement, spots: Map<string, Spot>, skip?: HTMLElement[]) {
  const css = getComputedStyle(mat)
  const [w, h] = [mat.clientWidth, mat.clientHeight]
  const lamp = { x: Number(css.getPropertyValue("--light-x")) * w, y: Number(css.getPropertyValue("--light-y")) * h }
  // --light-height 1 hangs the lamp half the mat's width above it.
  const above = Math.max(1, Number(css.getPropertyValue("--light-height")) * w * 0.5)
  // Where the lamp shows in the sleeves, and how far its reflection reaches: a run's --lit (0.15 to 1) says how much of
  // it the run catches, which the sleeves' wear shows by (globals.css [data-copy]::before).
  const glare = { x: Number(css.getPropertyValue("--glare-x")) * w, y: Number(css.getPropertyValue("--glare-y")) * h }
  const reach = Math.max(1, Number(css.getPropertyValue("--light-height")) * w * 0.45)
  set(mat, "--mat-w", `${w}px`)
  set(mat, "--mat-h", `${h}px`)
  // Every run's size read first, then every value written: reading after a write has the browser lay the mat out
  // again, once per run.
  const piles = [...mat.querySelectorAll<HTMLElement>("[data-mat-cards] [data-pile]")].flatMap((pile) => {
    const spot = spots.get(pile.dataset.seed!)
    // A run on its way keeps the light of where it was until it gets there (table.tsx).
    return spot && !skip?.includes(pile) ? [{ pile, spot, cx: spot.x + pile.offsetWidth / 2, cy: spot.y + pile.offsetHeight / 2 }] : []
  })
  for (const { pile, spot, cx, cy } of piles) {
    set(pile, "--at-x", `${spot.x}px`)
    set(pile, "--at-y", `${spot.y}px`)
    set(pile, "--shadow-x", ((cx - lamp.x) / above).toFixed(3))
    set(pile, "--shadow-y", ((cy - lamp.y) / above).toFixed(3))
    const d = Math.hypot(cx - glare.x, cy - glare.y) / reach
    set(pile, "--lit", (d < 0.6 ? 1 - (0.65 * d) / 0.6 : Math.max(0.15, 0.35 - (0.2 * (d - 0.6)) / 0.4)).toFixed(2))
  }
}

/** Sets a style variable only when it changes: any write, even of the same value, has the browser repaint the card. */
function set(el: HTMLElement, name: string, value: string) {
  if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value)
}

/** What the fit depends on: the room the mat has, and how many cards (and copies) lie in each group, every card counted,
    including those a filter took off. Unchanged, the fit is too. */
export function fitKey(frame: HTMLElement, mat: HTMLElement) {
  const groups = [...mat.querySelectorAll("[data-mat-cards]")].map((list) => `${list.children.length}/${list.querySelectorAll("[data-copy]").length}`)
  return `${frame.clientWidth}x${frame.clientHeight}:${groups.join()}`
}

/** The house easing (globals.css --ease-house), which the Web Animations API can't read from a variable. */
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)"

const centre = (el: HTMLElement, mat: HTMLElement) => {
  const at = onMat(el, mat)
  return { x: at.x + el.offsetWidth / 2, y: at.y + el.offsetHeight / 2 }
}

/** The moves from where the runs lay (`was`) to where they lie now (`now`). The mat's DOM is already in its new state;
    leaving runs are played by clones at their old spots, in a layer over the cards. Returns the runs that move or come
    back, and when the last of them has settled (ms), for their lighting to follow them there. */
export function choreograph(mat: HTMLElement, was: Map<string, Spot>, now: Map<string, Spot>) {
  const speed = Number(getComputedStyle(mat).getPropertyValue("--kf-speed")) || 1
  const ms = (n: number) => n * speed
  const leaving: HTMLElement[][] = []
  const entering: HTMLElement[][] = []
  for (const list of mat.querySelectorAll<HTMLElement>("[data-mat-cards]")) {
    const items = [...list.children].flatMap((li) => {
      const pile = li.querySelector<HTMLElement>("[data-pile]")
      return pile ? [{ li: li as HTMLElement, pile, was: was.has(pile.dataset.seed!), on: !li.hasAttribute("data-off") }] : []
    })
    // Neighbours among the cards that were on the mat (cards already off it don't part them), leaving together.
    for (const run of runsOf(items.filter((i) => i.was), (i) => !i.on)) leaving.push(run.map((i) => ghostOf(mat, i.li, i.pile, was)))
    for (const run of runsOf(items.filter((i) => i.on), (i) => !i.was)) entering.push(run.map((i) => i.pile))
  }
  const moving = [...now].flatMap(([seed, spot]) => {
    const from = was.get(seed)
    const pile = from && mat.querySelector<HTMLElement>(`[data-pile][data-seed="${CSS.escape(seed)}"]`)
    return pile && (Math.abs(from.x - spot.x) > 0.5 || Math.abs(from.y - spot.y) > 0.5) ? [{ pile, dx: from.x - spot.x, dy: from.y - spot.y }] : []
  })

  // 1. Gather each leaving run into one stack on its last card, then pick it up: lift it and draw it off towards the
  // player, gone before the rest move in under it.
  for (const ghosts of leaving) {
    gather(mat, ghosts.flatMap((g) => [...g.querySelectorAll<HTMLElement>("[data-copy]")]), ms(200), 0, "out")
    for (const ghost of ghosts) {
      const off = ghost.animate(
        [
          { transform: "none", opacity: 1 },
          { transform: "translateY(-4px) scale(1.03)", opacity: 1, offset: 0.25 },
          { transform: "translateY(30%) scale(1.03)", opacity: 0, offset: 0.8 },
          { transform: "translateY(30%) scale(1.03)", opacity: 0 },
        ],
        { duration: ms(320), delay: ms(200), easing: "ease-in", fill: "both" }
      )
      off.finished.then(
        () => ghost.remove(),
        () => ghost.remove()
      )
    }
  }
  // 2. The cards left slide over into the room made, once the leaving ones are picked up.
  const slideAt = leaving.length ? ms(400) : 0
  for (const { pile, dx, dy } of moving)
    pile.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: ms(420), delay: slideAt, easing: EASE, fill: "backwards" })
  // 3. Cards coming back are set down as one stack, then spread into their runs.
  const enterAt = slideAt + (moving.length ? ms(220) : 0)
  for (const piles of entering) gather(mat, piles.flatMap((p) => [...p.querySelectorAll<HTMLElement>("[data-copy]")]), ms(600), enterAt, "in")
  return {
    piles: [...moving.map((m) => m.pile), ...entering.flat()],
    settled: Math.max(moving.length ? slideAt + ms(420) : 0, entering.length ? enterAt + ms(600) : 0),
  }
}

/** Copies pushed together onto the last of them ("out"), or set down there and spread back to their places ("in"). */
function gather(mat: HTMLElement, copies: HTMLElement[], duration: number, delay: number, way: "in" | "out") {
  const target = centre(copies[copies.length - 1], mat)
  for (const copy of copies) {
    const c = centre(copy, mat)
    const onStack = `translate(${target.x - c.x}px, ${target.y - c.y}px)`
    copy.animate(
      way === "out"
        ? [{ transform: "none" }, { transform: onStack }]
        : [
            { transform: `${onStack} translateY(24px)`, opacity: 0 },
            { transform: onStack, opacity: 1, offset: 0.4 },
            { transform: "none", opacity: 1 },
          ],
      { duration, delay, easing: EASE, fill: way === "out" ? "forwards" : "backwards" }
    )
  }
}

/** A stand-in for a run that's left the mat, at its old spot: its pile copied, with the sizes its group gave it. */
function ghostOf(mat: HTMLElement, li: HTMLElement, pile: HTMLElement, was: Map<string, Spot>) {
  let layer = mat.querySelector<HTMLElement>(":scope > [data-mat-ghosts]")
  if (!layer) {
    layer = document.createElement("div")
    layer.dataset.matGhosts = ""
    layer.setAttribute("aria-hidden", "true")
    layer.inert = true
    mat.append(layer)
  }
  const ghost = pile.cloneNode(true) as HTMLElement
  ghost.querySelector("[data-stamp-action]")?.remove()
  const zone = getComputedStyle(li.closest("[data-mat-zone]")!)
  for (const name of ["--pile", "--step", "--copy-step"]) ghost.style.setProperty(name, zone.getPropertyValue(name))
  const spot = was.get(pile.dataset.seed!)!
  // Its layout spot: its own nudge (copied with it) puts it exactly where it lay.
  Object.assign(ghost.style, { position: "absolute", left: `${spot.x}px`, top: `${spot.y}px` })
  layer.append(ghost)
  return ghost
}
