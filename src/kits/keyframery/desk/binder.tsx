"use client"

/* The binder: a zip binder of 9-pocket pages, every card in the game in it, page after page. Closed, it lies at the
   desk's left; opened, its cover swings over to the left and only its right-hand page shows, as when a player leafs
   through one beside their deck. Pages turn with a curl from the corner. Index tabs down its edge are the build's
   steps (legends, champions, cards, runes, battlefields). */
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber"
import { useEffect, useMemo, useRef } from "react"
import { DoubleSide, Plane, PlaneGeometry, ShaderMaterial, Vector3, type Group, type Mesh } from "three"
import type { Card } from "@/core/cards"
import { CARD, PER_PAGE, wobble } from "./layout"
import { HAND, INK, paperTexture, write } from "./paper"
import { COMMON, LAMP, PX, VERTEX, artUrl, texture } from "./shaders"

export const PAGE = { w: 238, h: 312 }
export const COVER = { w: 252, h: 326 }
/** How thick the binder is closed, and where its pages' top lies. */
const BLOCK = 19
const HINGE_Z = 12
/** The pockets: three by three, the page's margins (more on the spine side) and the welded seams between them. */
const MARGIN = { left: 16, right: 8, top: 9, bottom: 9 }
const SEAM = 3
const POCKET = { w: (PAGE.w - MARGIN.left - MARGIN.right - 2 * SEAM) / 3, h: (PAGE.h - MARGIN.top - MARGIN.bottom - 2 * SEAM) / 3 }

/** Where pocket `i`'s card lies on the page, from the page's top left corner (y down), and its own slight lean. */
export function pocketSpot(i: number) {
  const [col, row] = [i % 3, Math.floor(i / 3)]
  const left = MARGIN.left + col * (POCKET.w + SEAM)
  const top = MARGIN.top + row * (POCKET.h + SEAM)
  // Cards slide down to the pocket's bottom and sit a hair off centre.
  return { x: left + POCKET.w / 2 + wobble(`p${i}`, 1) * 0.8, y: top + POCKET.h - 1.6 - CARD.h / 2, rot: wobble(`p${i}`, 2) * 0.9 }
}
/** Which pocket a point on the page is in (page mm from its top left, y down), or -1 between them. */
function pocketAt(x: number, y: number) {
  const col = Math.floor((x - MARGIN.left) / (POCKET.w + SEAM))
  const row = Math.floor((y - MARGIN.top) / (POCKET.h + SEAM))
  if (col < 0 || col > 2 || row < 0 || row > 2) return -1
  const inX = x - MARGIN.left - col * (POCKET.w + SEAM) <= POCKET.w
  const inY = y - MARGIN.top - row * (POCKET.h + SEAM) <= POCKET.h
  return inX && inY ? row * 3 + col : -1
}

const POCKET_GLSL = /* glsl */ `
  const vec2 PAGE = vec2(${PAGE.w}., ${PAGE.h}.);
  const vec4 MARGIN = vec4(${MARGIN.left}., ${MARGIN.top}., ${MARGIN.right}., ${MARGIN.bottom}.);
  const vec2 POCKET = vec2(${POCKET.w.toFixed(3)}, ${POCKET.h.toFixed(3)});
  const float SEAM = ${SEAM}.;
  const vec2 CARDHALF = vec2(${CARD.w / 2}, ${CARD.h / 2});
`

/** A page's vertex: the page bends round as it's turned, from the spine (its left edge) out; `uTurn` 0 lies flat on
    the right, 1 flat over on the left. The free edge leads, as when it's lifted by its corner. */
const PAGE_VERTEX = /* glsl */ `
  uniform float uTurn;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vShade;
  void main() {
    vUv = uv;
    float s = position.x;
    float t = clamp(uTurn, 0., 1.);
    float spine = 3.14159 * smoothstep(.12, 1., t);
    float tip = 3.14159 * smoothstep(0., .82, t);
    float b = (tip - spine) / ${PAGE.w}.;
    vec3 p = position;
    if (abs(b) < 1e-5) { p.x = s * cos(spine); p.z = s * sin(spine); }
    else { p.x = (sin(spine + b * s) - sin(spine)) / b; p.z = (cos(spine) - cos(spine + b * s)) / b; }
    // How the page catches the lamp (top left) as it stands up and leans over: brighter turned towards it.
    vShade = .9 + .25 * sin(spine + b * s) * (t < .5 ? 1. : -.4);
    vec4 w = modelMatrix * vec4(p, 1.);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`

/** A 9-pocket page: black backing, the cards in their clear pockets, welded seams pricked with holes, the film's glare
    from the lamp. Its back, as it turns over, is the next page's backing. */
function pageMaterial() {
  const uniforms: Record<string, { value: unknown }> = {
    ...LAMP,
    uTurn: { value: 0 },
    uGrain: { value: texture("/textures/sleeve-grain.png") },
    uScuffs: { value: texture("/textures/sleeve-scuffs.png") },
    uFill: { value: new Array(9).fill(0) },
    uLand: { value: new Array(9).fill(0) },
    uLoaded: { value: new Array(9).fill(0) },
    uMarks: { value: null },
  }
  for (let i = 0; i < 9; i++) uniforms[`uC${i}`] = { value: null }
  return new ShaderMaterial({
    uniforms,
    vertexShader: PAGE_VERTEX,
    fragmentShader: /* glsl */ `
      ${COMMON}
      ${POCKET_GLSL}
      uniform sampler2D uC0, uC1, uC2, uC3, uC4, uC5, uC6, uC7, uC8, uGrain, uScuffs, uMarks;
      uniform float uFill[9];
      uniform float uLand[9];
      uniform float uLoaded[9];
      varying vec2 vUv;
      varying vec3 vWorld;
      varying float vShade;
      vec3 art(int k, vec2 uv) {
        if (k == 0) return texture2D(uC0, uv).rgb; if (k == 1) return texture2D(uC1, uv).rgb; if (k == 2) return texture2D(uC2, uv).rgb;
        if (k == 3) return texture2D(uC3, uv).rgb; if (k == 4) return texture2D(uC4, uv).rgb; if (k == 5) return texture2D(uC5, uv).rgb;
        if (k == 6) return texture2D(uC6, uv).rgb; if (k == 7) return texture2D(uC7, uv).rgb; return texture2D(uC8, uv).rgb;
      }
      float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      void main() {
        vec2 q = vec2(vUv.x, 1. - vUv.y) * PAGE;
        float px = fwidth(q.x);
        float L = uLight;
        // The backing: black PVC with a faint grain.
        vec4 grain = texture2D(uGrain, q / (120. * ${PX.toFixed(4)}));
        vec3 c = over(vec3(.035, .035, .04), grain.rgb, grain.a * .8);
        vec2 g = (q - MARGIN.xy) / (POCKET + SEAM);
        vec2 cell = floor(g);
        vec2 inCell = (q - MARGIN.xy) - cell * (POCKET + SEAM);
        bool inGrid = cell.x >= 0. && cell.x <= 2. && cell.y >= 0. && cell.y <= 2.;
        bool front = gl_FrontFacing;
        if (inGrid && front && inCell.x <= POCKET.x && inCell.y <= POCKET.y) {
          int k = int(cell.y) * 3 + int(cell.x);
          float fill = uFill[k];
          // The card: at the pocket's bottom, a hair off true.
          float seed = float(k);
          vec2 centre = vec2(POCKET.x / 2. + (hash(vec2(seed, 1.)) - .5) * 1.6, POCKET.y - 1.6 - CARDHALF.y);
          float r = (hash(vec2(seed, 2.)) - .5) * .03;
          vec2 cq = mat2(cos(r), sin(r), -sin(r), cos(r)) * (inCell - centre);
          bool land = uLand[k] > .5;
          vec2 half_ = land ? CARDHALF.yx * (CARDHALF.x / CARDHALF.y) : CARDHALF;
          float card = roundBox(cq, half_, vec4(3.));
          if (fill > .5) {
            c = over(c, vec3(0.), .55 * blurred(card - .4, 1.4));
            vec2 uv = vec2(cq.x / (half_.x * 2.) + .5, .5 - cq.y / (half_.y * 2.));
            // Until its art is in: a plain card, its back's slate grey with a lighter border.
            vec3 a = uLoaded[k] > .5 ? art(k, uv) : mix(vec3(.2, .21, .26), vec3(.3, .31, .36), 1. - smoothstep(-2.2, -1.8, card));
            a = (a - .5) * .95 + .5;
            c = mix(c, a, 1. - smoothstep(-px * .5, px * .5, card));
          }
          // The pocket's open top: the film's cut edge, a fine bright line.
          float lip = abs(inCell.y - 5.);
          c = over(c, vec3(1.), .1 * (1. - smoothstep(0., px * 1.2, lip)));
        } else if (inGrid || q.x > MARGIN.x - SEAM) {
          // The welded seams, frosted where the film was pressed, pricked with a row of holes.
          vec2 near = abs(inCell - clamp(inCell, vec2(0.), POCKET));
          float onSeam = step(.001, max(near.x, near.y));
          float along = near.x > near.y ? q.y : q.x;
          float hole = 1. - smoothstep(.25, .25 + px, length(vec2(fract(along / 1.6) - .5, (max(near.x, near.y) - SEAM / 2.) / 1.6) * 1.6));
          c = over(c, vec3(.5), onSeam * (.06 + .1 * hole));
        }
        // The film over all of it: its milky veil, the lamp's glare in it and its falloff. Dimmer on the back.
        c = over(c, vec3(.95), .035 + .02 * L);
        float gd = length(vWorld.xy - uGlare) / (.34 * uSpread);
        c = over(c, vec3(1.), gd < .35 ? mix(.4, .15, gd / .35) * L : mix(.15, 0., clamp((gd - .35) / .65, 0., 1.)) * L);
        // Fine scuffs in the film, at the size they are on a sleeve.
        vec4 scuff = texture2D(uScuffs, q / 64.);
        c = over(c, scuff.rgb, scuff.a * .12 * L);
        c = over(c, vec3(0.), falloff(vWorld.xy));
        // Pencilled marks on the page (its number, in the bottom corner).
        vec4 marks = texture2D(uMarks, vUv);
        if (front) c = over(c, marks.rgb, marks.a);
        c *= vShade * (front ? 1. : .55);
        // The page's edge.
        float edge = min(min(q.x, PAGE.x - q.x), min(q.y, PAGE.y - q.y));
        c = over(c, vec3(.4), .25 * (1. - smoothstep(0., px * 1.5, edge)));
        gl_FragColor = vec4(c, 1.);
      }
    `,
    side: DoubleSide,
  })
}

/** The binder's cover: black ballistic nylon, its weave catching the lamp; a zip all round its three open sides and a
    line of stitching inside it. Its inside, seen when open, is a darker felt. */
function coverMaterial() {
  return new ShaderMaterial({
    uniforms: { ...LAMP, uGrain: { value: texture("/textures/sleeve-grain.png") } },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform sampler2D uGrain;
      varying vec2 vUv;
      varying vec3 vWorld;
      const vec2 SIZE = vec2(${COVER.w}., ${COVER.h}.);
      void main() {
        vec2 q = vec2(vUv.x, 1. - vUv.y) * SIZE;
        float px = fwidth(q.x);
        float L = uLight;
        float corner = roundBox(q - SIZE / 2., SIZE / 2., vec4(9.));
        if (corner > 0.) discard;
        // Nylon: a tight basket weave, two threads over two under.
        vec2 w = q / .55;
        float weave = (sin(w.x * 3.14159) * sin(w.y * 3.14159 + step(.5, fract(floor(w.x) / 2.)) * 3.14159)) * .5 + .5;
        vec3 c = mix(vec3(.028, .028, .032), vec3(.07, .07, .078), weave * .7);
        vec4 grain = texture2D(uGrain, q / 60.);
        c = over(c, grain.rgb, grain.a * .5);
        if (!gl_FrontFacing) c = vec3(.02, .02, .024) + grain.a * .02;
        // The zip, round the open sides, and the stitching just inside it.
        float inside = -corner;
        if (gl_FrontFacing) {
          float zip = 1. - smoothstep(5.5, 5.5 + px, inside);
          float teeth = step(.5, fract(dot(q, vec2(1.)) / 1.2));
          c = mix(c, mix(vec3(.05), vec3(.16, .16, .17), teeth), zip * step(1.2, inside));
          float stitch = (1. - smoothstep(.25, .25 + px, abs(inside - 9.))) * step(.45, fract((q.x + q.y) / 3.2));
          c = over(c, vec3(.17, .17, .18), stitch * .8);
        }
        // A broad, dull sheen near the lamp, the falloff away from it.
        c = over(c, vec3(1.), radial(vWorld.xy, uGlare, .45 * uSpread, .09 * L));
        c = over(c, vec3(0.), falloff(vWorld.xy));
        gl_FragColor = vec4(c, 1.);
      }
    `,
    side: DoubleSide,
  })
}

/** The pages under the top one, seen at their edge: black, a fine line for each. */
function blockMaterial() {
  return new ShaderMaterial({
    uniforms: { ...LAMP },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      ${COMMON}
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        float lines = step(.6, fract(vUv.y * 60.));
        vec3 c = mix(vec3(.03), vec3(.12), lines * .5);
        c = over(c, vec3(0.), falloff(vWorld.xy));
        gl_FragColor = vec4(c, 1.);
      }
    `,
  })
}

/** A soft shadow under the binder, onto the table. */
function binderShadow(w: number, h: number) {
  return new ShaderMaterial({
    uniforms: {},
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      ${COMMON}
      varying vec2 vUv;
      void main() {
        vec2 size = vec2(${w}., ${h}.);
        vec2 q = (vUv - .5) * (size + 60.);
        float a = .6 * blurred(roundBox(q - vec2(4., -5.), size / 2., vec4(9.)), 12.);
        gl_FragColor = vec4(vec3(.01), a);
      }
    `,
    transparent: true,
    depthWrite: false,
  })
}

/** One of the index tabs down the binder's edge: a coloured plastic tab with its step written on it. */
function useTab(label: string, colour: string) {
  const paper = useMemo(() => paperTexture(30, 14, 10), [])
  useEffect(() => {
    paper.draw((ctx) => {
      ctx.fillStyle = colour
      ctx.fillRect(0, 0, 30, 14)
      ctx.fillStyle = "rgba(255,255,255,0.18)"
      ctx.fillRect(0, 0, 30, 2)
      write(ctx, label, 3.5, 9.6, { size: 6.2, ink: INK.black, font: HAND, weight: 700 })
    })
  }, [paper, label, colour])
  return paper.texture
}

export type BinderTab = { value: string; label: string; colour: string }

function Tab({ tab, index, active, onPick }: { tab: BinderTab; index: number; active: boolean; onPick: () => void }) {
  const map = useTab(tab.label, tab.colour)
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: { ...LAMP, uMap: { value: map }, uActive: { value: 0 } },
        vertexShader: VERTEX,
        fragmentShader: /* glsl */ `
          ${COMMON}
          uniform sampler2D uMap;
          uniform float uActive;
          varying vec2 vUv;
          varying vec3 vWorld;
          void main() {
            vec3 c = texture2D(uMap, vUv).rgb;
            c = mix(c * .72, c, uActive);
            c = over(c, vec3(1.), radial(vWorld.xy, uGlare, .4 * uSpread, .18 * uLight));
            c = over(c, vec3(0.), falloff(vWorld.xy));
            gl_FragColor = vec4(c, 1.);
          }
        `,
      }),
    [map]
  )
  useEffect(() => {
    material.uniforms.uActive.value = active ? 1 : 0
  }, [active, material])
  // Down the right edge, each a step lower, turned to read along it; the open one pulled out further.
  const y = PAGE.h / 2 - 36 - index * 48
  return (
    <mesh
      material={material}
      position={[PAGE.w / 2 + (active ? 9 : 5), y, BLOCK + 0.2]}
      rotation={[0, 0, -Math.PI / 2]}
      onClick={(e) => (e.stopPropagation(), onPick())}
      onPointerOver={() => (document.body.style.cursor = "pointer")}
      onPointerOut={() => (document.body.style.cursor = "")}
    >
      <planeGeometry args={[30, 14]} />
    </mesh>
  )
}


/** The binder at `x`, `y`, `open` or not, at page `page` of `cards` (9 a page). A click on a pocket picks its card
    (`onPick`, with where it lay on the table); pressing and holding one takes it out to look at (`onInspect`, released
    with `onRelease`). `onPage` turns a page (the corner of the page, or a scroll over the binder). */
export function Binder({
  x,
  y,
  open,
  cards,
  page,
  pages,
  tabs,
  tab,
  onTab,
  onPage,
  onPick,
  onInspect,
  onOpen,
}: {
  x: number
  y: number
  open: boolean
  cards: Card[]
  page: number
  pages: number
  tabs: BinderTab[]
  tab: string
  onTab: (value: string) => void
  onPage: (page: number) => void
  onPick: (card: Card, at: { x: number; y: number; z: number; rot: number }) => void
  onInspect: (card: Card | null, at?: { x: number; y: number; z: number }) => void
  onOpen: () => void
}) {
  const invalidate = useThree((s) => s.invalidate)
  const root = useRef<Group>(null)
  const cover = useRef<Group>(null)
  const turning = useRef<Mesh>(null)
  const staticPage = useMemo(() => pageMaterial(), [])
  const turnPage = useMemo(() => pageMaterial(), [])
  const coverMat = useMemo(() => coverMaterial(), [])
  const block = useMemo(() => blockMaterial(), [])
  const shadow = useMemo(() => binderShadow(COVER.w, COVER.h), [])
  // Built from its spine (left edge) out, so it turns about it.
  const pageGeometry = useMemo(() => new PlaneGeometry(PAGE.w, PAGE.h, 48, 1).translate(PAGE.w / 2, 0, 0), [])
  const marks = useMemo(() => [paperTexture(PAGE.w, PAGE.h, 3), paperTexture(PAGE.w, PAGE.h, 3)], [])

  /** A page's cards into a page material: each pocket's art, whether it holds a card, and which lie on their side. */
  const fill = (material: ShaderMaterial, n: number, mark: (typeof marks)[number]) => {
    const on = cards.slice(n * PER_PAGE, n * PER_PAGE + PER_PAGE)
    for (let i = 0; i < 9; i++) {
      const card = on[i]
      material.uniforms[`uC${i}`].value = card ? texture(artUrl(card.imageUrl), false, card.imageUrl) : null
      ;(material.uniforms.uFill.value as number[])[i] = card ? 1 : 0
      ;(material.uniforms.uLand.value as number[])[i] = card?.type === "Battlefield" ? 1 : 0
    }
    mark.draw((ctx) => write(ctx, `${n + 1}`, PAGE.w - 14, PAGE.h - 3.2, { size: 5, ink: "rgba(225,225,225,0.55)" }))
    material.uniforms.uMarks.value = mark.texture
  }

  // The sheet being turned: `over` is the page on it (-1, none), `under` the page lying beneath, and `u` how far it's
  // over, 0 flat on the right to 1 flat on the left. A turn, a drag and the lift as a hand reaches for the edge all
  // move the same sheet.
  const sheet = useRef({ over: -1, under: -1, u: 0 })
  // `turn`: a page turning over (not the edge's lift), which a hand waits for before taking the next.
  const anim = useRef<{ u0: number; u1: number; start: number; duration: number; then?: () => void; turn?: boolean } | null>(null)
  const shown = useRef(page)
  const lay = (over: number, under: number) => {
    const s = sheet.current
    if (over >= 0 && s.over !== over) fill(turnPage, over, marks[1])
    if (s.under !== under) fill(staticPage, under, marks[0])
    s.over = over
    s.under = under
  }
  const animate = (u1: number, then?: () => void, turn = false) => {
    const u0 = sheet.current.u
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches
    anim.current = { u0, u1, start: performance.now(), duration: reduced ? 1 : 140 + 480 * Math.abs(u1 - u0), then, turn }
    invalidate()
  }
  // At rest: no sheet in the air, the shown page lying open.
  const rest = () => {
    sheet.current.u = 0
    sheet.current.over = -1
    lay(-1, shown.current)
  }

  // A new set of cards fills the pages afresh; a page asked for (by the toolbar, a key, a scroll) is turned to.
  const filled = useRef(cards)
  useEffect(() => {
    if (filled.current !== cards) {
      filled.current = cards
      sheet.current.over = sheet.current.under = -2
    }
    if (page === shown.current) {
      if (!anim.current && !drag.current?.dir) rest()
      invalidate()
      return
    }
    const forward = page > shown.current
    if (forward) lay(shown.current, page)
    else lay(page, shown.current)
    sheet.current.u = forward ? 0 : 1
    shown.current = page
    animate(forward ? 1 : 0, rest, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refilled when the cards or page change, nothing else
  }, [page, cards])

  // Where it lies and how far open, eased towards where it's asked to be.
  const pose = useRef({ x, y, open: open ? 1 : 0 })
  useFrame(() => {
    // Whether each pocket's art has come in yet (a texture's image arrives when it loads).
    for (const m of [staticPage, turnPage])
      for (let i = 0; i < 9; i++) (m.uniforms.uLoaded.value as number[])[i] = (m.uniforms["uC" + i].value as { image?: unknown } | null)?.image ? 1 : 0
    const p = pose.current
    const k = 0.14
    const goal = { x, y, open: open ? 1 : 0 }
    let moving = false
    for (const key of ["x", "y", "open"] as const) {
      const d = goal[key] - p[key]
      if (Math.abs(d) > (key === "open" ? 0.001 : 0.05)) {
        p[key] += d * k
        moving = true
      } else p[key] = goal[key]
    }
    root.current?.position.set(p.x, p.y, 0)
    // The cover swings over its hinge, the spine, and lies open to the left.
    if (cover.current) cover.current.rotation.y = -Math.PI * (1 - (1 - p.open) ** 2.2)
    const a = anim.current
    if (a) {
      const t = Math.min(1, (performance.now() - a.start) / a.duration)
      sheet.current.u = a.u0 + (a.u1 - a.u0) * (1 - (1 - t) ** 2)
      moving = true
      if (t >= 1) {
        anim.current = null
        a.then?.()
      }
    }
    turnPage.uniforms.uTurn.value = sheet.current.u
    if (turning.current) turning.current.visible = sheet.current.over >= 0
    if (moving) invalidate()
  })

  // A press and hold takes a card out to look at; a click picks it. A press that drags sideways takes the page by its
  // edge instead: left turns it over, right brings the last one back; let go past a third of the way and it goes.
  const press = useRef<{ i: number; timer: ReturnType<typeof setTimeout>; held: boolean } | null>(null)
  const drag = useRef<{ x0: number; dir: 0 | 1 | -1 } | null>(null)
  const peek = useRef(false)
  const pocketOf = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    const uv = e.uv
    if (!uv) return -1
    const i = pocketAt(uv.x * PAGE.w, (1 - uv.y) * PAGE.h)
    return i >= 0 && cards[page * PER_PAGE + i] ? i : -1
  }
  const worldOf = (i: number) => {
    const s = pocketSpot(i)
    const p = pose.current
    return { x: p.x - PAGE.w / 2 + s.x, y: p.y + PAGE.h / 2 - s.y, z: BLOCK + 0.6, rot: s.rot }
  }
  // Where the pointer is across the page (mm from the spine), wherever it's gone: the ray's crossing of the page's plane.
  const across = (e: ThreeEvent<PointerEvent>) => {
    const hit = e.ray.intersectPlane(new Plane(new Vector3(0, 0, 1), -BLOCK), new Vector3())
    return hit ? hit.x - (pose.current.x - PAGE.w / 2) : null
  }
  /** The page's outer edge, where a hand takes it to turn. */
  const atEdge = (mm: number) => mm > PAGE.w - 34
  const cancelPress = () => {
    clearTimeout(press.current?.timer)
    if (press.current?.held) onInspect(null)
    press.current = null
  }
  useEffect(() => () => clearTimeout(press.current?.timer), [])

  return (
    <group ref={root}>
      <mesh material={shadow} position={[0, 0, 0.06]}>
        <planeGeometry args={[COVER.w + 60, COVER.h + 60]} />
      </mesh>
      {/* The back cover, the pages' block, and the open page. */}
      <mesh material={coverMat} position={[0, 0, 1.5]}>
        <planeGeometry args={[COVER.w, COVER.h]} />
      </mesh>
      <mesh material={block} position={[0, -PAGE.h / 2, BLOCK / 2]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[PAGE.w, BLOCK - 2]} />
      </mesh>
      <mesh material={block} position={[PAGE.w / 2, 0, BLOCK / 2]} rotation={[Math.PI / 2, Math.PI / 2, 0]}>
        <planeGeometry args={[PAGE.h, BLOCK - 2]} />
      </mesh>
      <mesh
        material={staticPage}
        geometry={pageGeometry}
        position={[-PAGE.w / 2, 0, BLOCK]}
        onPointerDown={(e) => {
          if (!open || anim.current?.turn) return
          e.stopPropagation()
          ;(e.target as unknown as Element).setPointerCapture(e.pointerId)
          const mm = across(e)
          if (mm !== null) drag.current = { x0: mm, dir: 0 }
          const i = pocketOf(e)
          if (i < 0) return
          const timer = setTimeout(() => {
            if (!press.current) return
            press.current.held = true
            onInspect(cards[page * PER_PAGE + i], worldOf(i))
          }, 320)
          press.current = { i, timer, held: false }
        }}
        onPointerMove={(e) => {
          if (!open) return
          const mm = across(e)
          if (mm === null) return
          const d = drag.current
          if (d) {
            const dx = mm - d.x0
            if (!d.dir && Math.abs(dx) > 6 && !press.current?.held) {
              const dir = dx < 0 ? 1 : -1
              if ((dir === 1 && page >= pages - 1) || (dir === -1 && page <= 0)) return
              cancelPress()
              d.dir = dir
              peek.current = false
              anim.current = null
              if (dir === 1) lay(page, page + 1)
              else lay(page - 1, page)
              document.body.style.cursor = "grabbing"
            }
            if (d.dir) {
              const reach = PAGE.w * 0.85
              sheet.current.u = d.dir === 1 ? Math.min(1, Math.max(0, -dx / reach)) : Math.min(1, Math.max(0, 1 - dx / reach))
              invalidate()
            }
            return
          }
          // Reaching for the outer edge lifts it a little, ready to be taken.
          const edge = atEdge(mm) && page < pages - 1 && !anim.current?.turn
          if (edge !== peek.current) {
            peek.current = edge
            if (edge) {
              lay(page, page + 1)
              animate(0.09)
            } else animate(0, rest)
          }
          document.body.style.cursor = pocketOf(e) >= 0 ? "pointer" : edge ? "grab" : ""
        }}
        onPointerUp={(e) => {
          const d = drag.current
          drag.current = null
          if (d?.dir) {
            document.body.style.cursor = ""
            const goes = d.dir === 1 ? sheet.current.u > 0.3 : sheet.current.u < 0.7
            if (goes) {
              const to = page + d.dir
              shown.current = to
              animate(d.dir === 1 ? 1 : 0, rest, true)
              onPage(to)
            } else animate(d.dir === 1 ? 0 : 1, rest, true)
            return
          }
          const p = press.current
          press.current = null
          if (p) {
            clearTimeout(p.timer)
            if (p.held) return onInspect(null)
            if (pocketOf(e) === p.i) onPick(cards[page * PER_PAGE + p.i], worldOf(p.i))
            return
          }
          // A click on the outer edge, off the cards, turns it too.
          const mm = across(e)
          if (mm !== null && atEdge(mm) && page < pages - 1) onPage(page + 1)
        }}
        onPointerOut={() => {
          if (drag.current) return
          document.body.style.cursor = ""
          if (press.current) cancelPress()
          if (peek.current) {
            peek.current = false
            animate(0, rest)
          }
        }}
        onWheel={(e) => {
          if (!open || anim.current?.turn || drag.current?.dir) return
          const next = Math.max(0, Math.min(pages - 1, page + Math.sign(e.deltaY)))
          if (next !== page) onPage(next)
        }}
      />
      <mesh ref={turning} material={turnPage} geometry={pageGeometry} position={[-PAGE.w / 2, 0, BLOCK + 0.3]} visible={false} />
      {tabs.map((t, i) => (
        <Tab key={t.value} tab={t} index={i} active={t.value === tab} onPick={() => onTab(t.value)} />
      ))}
      {/* The front cover, hinged on the spine: closed over the pages, or open flat to the left. A click on it opens it. */}
      <group ref={cover} position={[-COVER.w / 2, 0, HINGE_Z]}>
        <mesh
          material={coverMat}
          position={[COVER.w / 2, 0, BLOCK + 2.5 - HINGE_Z]}
          // Closed, a click opens it; open, its inside is where turned pages go, so a click turns one back.
          onClick={(e) => (e.stopPropagation(), open ? page > 0 && onPage(page - 1) : onOpen())}
          onPointerOver={() => (!open || page > 0) && (document.body.style.cursor = "pointer")}
          onPointerOut={() => (document.body.style.cursor = "")}
        >
          <planeGeometry args={[COVER.w, COVER.h]} />
        </mesh>
      </group>
    </group>
  )
}

export const BINDER_TOP = BLOCK
