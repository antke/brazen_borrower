/** Counts the copies in overlapping stacks of cards on a photo. The recognizer names a stack's front card, but a copy
    tucked behind it shows only a sliver, which looks like the same edge of the front card. So each front card is
    straightened from its four corners, with the table around it, and its edges are looked for one step further out. */

export type Point = readonly [number, number]
/** A card's corners in the photo, clockwise, a short edge first. */
export type Quad = readonly [Point, Point, Point, Point]
/** A card the recognizer named: how sure the detector is of the box, and how much the art looks like that card's. */
export type SeenCard = { id: string; score: number; similarity: number; quad: Quad }
export type Pixels = { data: Uint8ClampedArray; width: number; height: number }

// A straightened card, in pixels.
const W = 100
const H = 140
/** Cards a deck holds more of than this are runes: a long fan, laid apart from the other stacks and spaced its own way. */
const LONG = 3
/** The table kept around a card, as shares of it: enough for the copies behind it, or for a long fan. */
const MARGIN = 0.72
const LONG_MARGIN = 3
/** How deep an edge strip is compared, and how far inside the card it starts: past the sleeve and most of the frame,
    which all cards share. */
const STRIP = 15
const INSET = 5
/** How far apart two copies in a stack can lie, as shares of the card. */
const STEP = [0.1, 0.62] as const
/** How alike (-1 to 1) an edge and a sliver must look; less where the photo's other stacks say a copy should be. */
const ALIKE = 0.34
const ALIKE_WHERE_EXPECTED = 0.24
/** A match this good is sure enough to say how the photo's stacks are fanned. */
const SURE = 0.5
/** A sliver named with less similarity than this is as often another card's name as its own. */
const SURE_NAME = 0.72
type Projection = (x: number, y: number) => Point

/** The projective map taking the four `from` corners to the four `to` corners; null when they're flat. */
function projection(from: Quad, to: Quad): Projection | null {
  const rows = from.flatMap(([x, y], i) => {
    const [u, v] = to[i]
    return [
      [x, y, 1, 0, 0, 0, -u * x, -u * y, u],
      [0, 0, 0, x, y, 1, -v * x, -v * y, v],
    ]
  })
  for (let c = 0; c < 8; c++) {
    let pivot = c
    for (let r = c + 1; r < 8; r++) if (Math.abs(rows[r][c]) > Math.abs(rows[pivot][c])) pivot = r
    if (Math.abs(rows[pivot][c]) < 1e-9) return null
    ;[rows[c], rows[pivot]] = [rows[pivot], rows[c]]
    for (let r = 0; r < 8; r++) {
      if (r === c) continue
      const k = rows[r][c] / rows[c][c]
      for (let j = c; j < 9; j++) rows[r][j] -= k * rows[c][j]
    }
  }
  const [a, b, c, d, e, f, g, h] = rows.map((row, i) => row[8] / row[i])
  return (x, y) => {
    const w = g * x + h * y + 1
    return [(a * x + b * y + c) / w, (d * x + e * y + f) / w]
  }
}

const CARD: Quad = [[0, 0], [W, 0], [W, H], [0, H]]

type Straight = { across: Float32Array; down: Float32Array; padX: number; padY: number; cols: number; rows: number }

/** The card and the table around it, straightened, as which way brightness changes at each point, not how much: that
    evens out shade and glare, and a frame's strong lines count no more than the art. NaN outside the photo. */
function straighten({ data, width, height }: Pixels, toPhoto: Projection, margin: number): Straight {
  const padX = Math.round(W * margin)
  const padY = Math.round(H * margin)
  const cols = W + 2 * padX
  const rows = H + 2 * padY
  const light = new Float32Array(cols * rows).fill(NaN)
  const luma = (x: number, y: number) => {
    const i = (y * width + x) * 4
    return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
  }
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const [x, y] = toPhoto(col - padX, row - padY)
      const left = Math.floor(x)
      const top = Math.floor(y)
      if (!(left >= 0 && top >= 0 && left + 1 < width && top + 1 < height)) continue
      const fx = x - left
      const fy = y - top
      const upper = luma(left, top) * (1 - fx) + luma(left + 1, top) * fx
      const lower = luma(left, top + 1) * (1 - fx) + luma(left + 1, top + 1) * fx
      light[row * cols + col] = Math.log(upper * (1 - fy) + lower * fy + 16)
    }
  const across = new Float32Array(cols * rows).fill(NaN)
  const down = new Float32Array(cols * rows).fill(NaN)
  for (let row = 1; row + 1 < rows; row++)
    for (let col = 1; col + 1 < cols; col++) {
      const i = row * cols + col
      const gx = light[i + 1] - light[i - 1]
      const gy = light[i + cols] - light[i - cols]
      const size = Math.hypot(gx, gy) + 0.06
      across[i] = gx / size
      down[i] = gy / size
    }
  return { across, down, padX, padY, cols, rows }
}

type Strip = { x: number; y: number; w: number; h: number }

/** How alike the strip and the equal one at (bx, by) look, over the points inside the photo: 1 the same, 0 unrelated. */
function alike({ across, down, cols, rows }: Straight, a: Strip, bx: number, by: number) {
  if (bx < 0 || by < 0 || bx + a.w > cols || by + a.h > rows) return -1
  let n = 0, ax = 0, ay = 0, bX = 0, bY = 0, aa = 0, bb = 0, ab = 0
  for (let row = 0; row < a.h; row++)
    for (let col = 0; col < a.w; col++) {
      const i = (a.y + row) * cols + a.x + col
      const j = (by + row) * cols + bx + col
      const px = across[i], py = down[i], qx = across[j], qy = down[j]
      if (Number.isNaN(px + py + qx + qy)) continue
      n++
      ax += px; ay += py; bX += qx; bY += qy
      aa += px * px + py * py; bb += qx * qx + qy * qy; ab += px * qx + py * qy
    }
  // A copy half off the photo still counts; one with less in view can't be told.
  if (n < a.w * a.h * 0.4) return -1
  return (ab - (ax * bX + ay * bY) / n) / Math.sqrt((aa - (ax * ax + ay * ay) / n) * (bb - (bX * bX + bY * bY) / n) + 1e-12)
}

type Copy = { score: number; x: number; y: number; step: number }

/** The next copy out from the one at `from`, `near` to `far` away: the nearest place about as alike as the best one,
    since the copy after it matches just as well. */
function nextCopy(card: Straight, front: Strip, from: Strip, [sx, sy]: Point, near: number, far: number): Copy {
  const steps: Copy[] = []
  for (let step = near; step <= far; step++) {
    let best: Copy = { score: -1, x: 0, y: 0, step }
    for (let slip = -5; slip <= 5; slip++) {
      const x = from.x + (sx ? sx * step : slip)
      const y = from.y + (sy ? sy * step : slip)
      const score = Math.max(alike(card, front, x, y), from === front ? -1 : alike(card, from, x, y))
      if (score > best.score) best = { score, x, y, step }
    }
    steps.push(best)
  }
  const top = Math.max(...steps.map((s) => s.score))
  const isPeak = (s: Copy, i: number) => steps.slice(Math.max(0, i - 3), i + 4).every((other) => other.score <= s.score)
  return steps.find((s, i) => s.score >= 0.65 * top && isPeak(s, i)) ?? steps[0]
}

const SIDES: Point[] = [[-1, 0], [1, 0], [0, -1], [0, 1]]

/** The front card's edge on one side, as the strip to look for. */
const edge = ({ padX, padY }: Straight, [sx, sy]: Point): Strip =>
  sx
    ? { x: padX + (sx < 0 ? INSET : W - STRIP - INSET), y: padY + 6, w: STRIP, h: H - 12 }
    : { x: padX + 6, y: padY + (sy < 0 ? INSET : H - STRIP - INSET), w: W - 12, h: STRIP }

/** One side of a front card: which way it faces on the photo (0 right, 1 down, 2 left, 3 up), and the likeliest copy there. */
type Side = { side: Point; facing: number; first: Copy }
type Front = { id: string; toCard: Projection; card: Straight; sides: Side[] }

function lookAt(card: Straight, toPhoto: Projection, side: Point): Side {
  const [ax, ay] = toPhoto(W / 2, H / 2)
  const [bx, by] = toPhoto(W / 2 + side[0] * 20, H / 2 + side[1] * 20)
  const size = side[0] ? W : H
  const strip = edge(card, side)
  return {
    side,
    facing: (Math.round(Math.atan2(by - ay, bx - ax) / (Math.PI / 2)) + 4) % 4,
    first: nextCopy(card, strip, strip, side, Math.round(size * STEP[0]), Math.round(size * STEP[1])),
  }
}

const likeliest = (sides: Side[]) => sides.reduce((a, b) => (b.first.score > a.first.score ? b : a))
/** Where to look for a copy when the ones before lie `step` apart: people fan a stack evenly. */
const around = (step: number) => [Math.max(8, Math.round(step * 0.6)), Math.round(step * 1.4)] as const

type Fan = { facing: number; step: number }

/** How the photo's stacks are fanned, when at least three clear ones mostly agree. */
function usualFan(fronts: Front[]): Fan | null {
  const sure = fronts.map((f) => likeliest(f.sides)).filter((s) => s.first.score >= SURE)
  const [most] = [...Map.groupBy(sure, (s) => s.facing).values()].sort((a, b) => b.length - a.length)
  if (!most || most.length < 3 || most.length < sure.length * 0.7) return null
  const steps = most.map((s) => s.first.step).sort((a, b) => a - b)
  return { facing: most[0].facing, step: steps[steps.length >> 1] }
}

/** Copies in one stack, the front card included, up to `limit`. */
function stackSize({ card, sides }: Front, fan: Fan | null, limit: number) {
  const usual = fan && sides.find((s) => s.facing === fan.facing)
  const { side, first } = usual ?? likeliest(sides)
  const front = edge(card, side)
  let copy = fan && usual ? nextCopy(card, front, front, side, ...around(fan.step)) : first
  const least = usual || limit > LONG ? ALIKE_WHERE_EXPECTED : ALIKE
  let copies = 1
  while (copy.score >= least && copies < limit) {
    copies++
    copy = nextCopy(card, front, { ...front, x: copy.x, y: copy.y }, side, ...around(copy.step))
  }
  return copies
}

/** Copies of each card by its id: every front card in view and the copies tucked behind it. `limit` is the most of a
    card there can be, which keeps a stack from running on into the one beside it. */
export function countCopies(photo: Pixels, cards: SeenCard[], limit: (id: string) => number) {
  const fronts: Front[] = []
  for (const { id, quad, similarity } of cards.toSorted((a, b) => b.score - a.score)) {
    const toCard = projection(quad, CARD)
    const toPhoto = projection(CARD, quad)
    if (!toCard || !toPhoto) continue
    // A tucked copy the recognizer also named is counted with its front card. One named as some other card, unsurely,
    // is most likely that same copy misread.
    const [cx, cy] = toPhoto(W / 2, H / 2)
    const tucked = fronts.some((front) => {
      const [x, y] = front.toCard(cx, cy)
      return (front.id === id || similarity < SURE_NAME) && Math.abs(x / W - 0.5) < STEP[1] && Math.abs(y / H - 0.5) < STEP[1]
    })
    if (tucked) continue
    const card = straighten(photo, toPhoto, limit(id) > LONG ? LONG_MARGIN : MARGIN)
    fronts.push({ id, toCard, card, sides: SIDES.map((side) => lookAt(card, toPhoto, side)) })
  }
  const fan = usualFan(fronts)
  const counts = new Map<string, number>()
  for (const front of fronts) {
    const most = limit(front.id)
    counts.set(front.id, Math.min(most, (counts.get(front.id) ?? 0) + stackSize(front, most > LONG ? null : fan, most)))
  }
  return counts
}
