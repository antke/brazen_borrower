"use client"

/* The desk's 3D scene: a wooden table, the playmat, and sleeved cards that move as hands move them. Drawn only when
   something changes (frameloop "demand"): a still desk costs nothing. Everything is in millimetres on the table, y away
   from the player (layout.ts). The camera is a photographer's at the player's seat: a long lens, tilted a few degrees. */
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber"
import { useEffect, useMemo, useRef, type ReactNode } from "react"
import { PerspectiveCamera, Vector4, type Mesh } from "three"
import mark from "@/images/borrower_mark.png"
import { MAT, SLEEVED, THICK, wobble, type Placed } from "./layout"
import { SHADOW_MARGIN, artUrl, matMaterial, matShadowMaterial, pileMaterial, shadowMaterial, sleeveMaterial, texture, woodMaterial } from "./shaders"

/** The mat's top, above the table: cards on it lie this high. */
export const MAT_TOP = 2.2
const TILT = (6 * Math.PI) / 180
const FOV = 24

/** What the camera frames: a stretch of table `w` × `h` mm round `x`, `y`, from `tilt` degrees off straight down
    (a few, as a photographer at the player's seat; more to see things standing on the table). */
export type Framing = { x: number; y: number; w: number; h: number; tilt?: number }

/** The desk: a canvas over the whole space it's given, with the camera's grain and vignette over it (DOM, as on the
    flat table's lens: the same texture). */
export function DeskCanvas({ framing, children, label, onMissed }: { framing: Framing; children: ReactNode; label: string; onMissed?: () => void }) {
  return (
    <div data-desk="" role="img" aria-label={label}>
      <Canvas
        frameloop="demand"
        dpr={[1, 2]}
        flat
        linear
        gl={{ antialias: true, powerPreference: "high-performance" }}
        camera={{ fov: FOV, near: 100, far: 20000, position: [0, -400, 3000] }}
        onPointerMissed={onMissed}
      >
        <CameraRig framing={framing} />
        <Wood />
        {children}
      </Canvas>
      <span data-desk-lens="" aria-hidden="true" />
    </div>
  )
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/** Glides the camera to `framing`, as a photographer steps back or leans in: eased, never a cut. */
function CameraRig({ framing }: { framing: Framing }) {
  const { camera, size, invalidate } = useThree()
  const from = useRef<number[] | null>(null)
  const start = useRef(0)
  const goal = useMemo(() => {
    const cam = camera as PerspectiveCamera
    const v = Math.tan(((cam.fov / 2) * Math.PI) / 180)
    const aspect = size.width / Math.max(1, size.height)
    const d = Math.max(framing.h / 2 / v, framing.w / 2 / (v * aspect))
    const tilt = framing.tilt === undefined ? TILT : (framing.tilt * Math.PI) / 180
    return [framing.x, framing.y - d * Math.sin(tilt), d * Math.cos(tilt), framing.x, framing.y]
  }, [framing, size, camera])
  const now = useRef<number[]>(goal)
  useEffect(() => {
    from.current = now.current
    start.current = performance.now()
    invalidate()
  }, [goal, invalidate])
  useFrame(() => {
    const t = from.current ? Math.min(1, (performance.now() - start.current) / 900) : 1
    const k = ease(t)
    const at = from.current ? from.current.map((v, i) => v + (goal[i] - v) * k) : goal
    now.current = at
    camera.position.set(at[0], at[1], at[2])
    camera.lookAt(at[3], at[4], 0)
    if (t < 1) invalidate()
    else from.current = null
  })
  return null
}

function Wood() {
  const material = useMemo(() => woodMaterial(), [])
  return (
    <mesh material={material}>
      <planeGeometry args={[6000, 4000]} />
    </mesh>
  )
}

/** The playmat, real size, at `x`, `y` on the table, with its rubber base and shadow under it. */
export function Mat({ x = 0, y = 0 }: { x?: number; y?: number }) {
  const material = useMemo(() => matMaterial(texture(mark.src, false), mark.width / mark.height), [])
  const shadow = useMemo(() => matShadowMaterial(), [])
  return (
    <group position={[x, y, 0]}>
      <mesh material={shadow} position={[0, 0, 0.05]}>
        <planeGeometry args={[MAT.w + 60, MAT.h + 60]} />
      </mesh>
      <mesh material={material} position={[0, 0, MAT_TOP]}>
        <planeGeometry args={[MAT.w, MAT.h]} />
      </mesh>
    </group>
  )
}

/** Where a copy is (or is going): on the table, turned `rot` degrees. */
export type Spot = { x: number; y: number; z: number; rot: number }

/** A copy's own lie, seeded by its key (table.tsx TableCard): how worn and where, how it bows, how it slipped into its
    sleeve, its corners, a corner bent in on about one in five. */
function sleeveParams(key: string) {
  const at = (salt: number, by: number) => wobble(key, salt) * by
  const bend = at(80, 1)
  const corner = (salt: number) => 0.004 + 0.02 * at(salt, 1) ** 2
  const folded = at(95, 1) > 0.6
  const corners = new Vector4(corner(91), corner(92), corner(90), corner(93))
  return {
    wear: 0.55 + 0.45 * Math.abs(at(70, 1)),
    wearAt: [at(71, 70), at(72, 70)] as [number, number],
    rub: [0.5 + at(73, 0.32), 0.5 + at(74, 0.34), 0] as [number, number, number],
    rubSize: [0.48 + at(75, 0.18), 0.38 + at(76, 0.14)] as [number, number],
    bend: bend * bend,
    bendAngle: (at(81, 1) > 0 ? 0 : 90) + (bend > 0 ? 0 : 180) + at(82, 15),
    slip: [at(40, 0.006), at(50, 0.0045), at(60, 0.3)] as [number, number, number],
    corners,
    fold: folded ? (1.6 + 2.4 * Math.abs(at(96, 1))) / 100 : 0,
    foldAngle: [135, 225, 315, 45][Math.floor((at(97, 1) + 1) * 1.999)],
    glint: at(98, 0.12),
  }
}

/** How long a card's trip takes: a base, more the further it goes, never long. */
const DURATION = { base: 260, perMm: 0.9, max: 720 }

/** One sleeved copy on the table. When its spot changes it's picked up, carried and set down: lifted a few mm (more
    for a longer trip), slid over with the ease of a hand, the shadow growing and softening as it rises. `delay` (ms)
    staggers a move, as cards picked up one after another. `dim`: set aside by a filter. */
export function SleevedCard({
  item,
  spot,
  from,
  delay = 0,
  dim,
  focused,
  hoverable,
  onClick,
  onHold,
}: {
  item: Placed
  spot: Spot
  /** Where a copy new on the table comes from (a pocket it was picked from); otherwise it's just there. */
  from?: Spot
  delay?: number
  dim?: boolean
  focused?: boolean
  /** Whether the pointer shows it can be clicked. */
  hoverable?: boolean
  onClick?: (e: ThreeEvent<MouseEvent>) => void
  /** Pressed and held (true) to look at it, and let go (false). */
  onHold?: (on: boolean) => void
}) {
  const invalidate = useThree((s) => s.invalidate)
  const group = useRef<Mesh>(null)
  const params = useMemo(() => sleeveParams(item.key), [item.key])
  const art = useMemo(() => texture(artUrl(item.card.imageUrl), false, item.card.imageUrl), [item.card.imageUrl])
  const material = useMemo(() => sleeveMaterial(art, item.landscape, params), [art, item.landscape, params])
  const shadow = useMemo(() => shadowMaterial(item.landscape, params.corners), [item.landscape, params.corners])
  useEffect(() => () => (material.dispose(), shadow.dispose()), [material, shadow])
  // Where it is now and where it's going; a move starts from wherever it was, even mid-flight.
  const now = useRef<Spot>(from ?? spot)
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; held: boolean } | null>(null)
  const move = useRef<{ from: Spot; to: Spot; start: number; duration: number; lift: number } | null>(null)
  useEffect(() => {
    const from = { ...now.current }
    const dist = Math.hypot(spot.x - from.x, spot.y - from.y)
    if (dist < 0.01 && Math.abs(spot.z - from.z) < 0.01 && Math.abs(spot.rot - from.rot) < 0.01) return
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches
    move.current = {
      from,
      to: spot,
      start: performance.now() + (reduced ? 0 : delay),
      duration: reduced ? 1 : Math.min(DURATION.max, DURATION.base + dist * DURATION.perMm),
      lift: dist < 2 ? 0 : Math.min(14, 2.5 + dist * 0.035),
    }
    invalidate()
  }, [spot, delay, invalidate])
  useEffect(() => {
    ;(material.uniforms.uDim.value = dim ? 0.42 : 1), (material.uniforms.uFocus.value = focused ? 1 : 0)
    invalidate()
  }, [dim, focused, material, invalidate])
  useFrame(() => {
    material.uniforms.uHasArt.value = art.image ? 1 : 0
    const m = move.current
    let at = now.current
    let air = 0
    if (m) {
      const t = Math.max(0, Math.min(1, (performance.now() - m.start) / m.duration))
      const k = ease(t)
      air = Math.sin(Math.PI * Math.min(1, t * 1.15)) * m.lift
      at = {
        x: m.from.x + (m.to.x - m.from.x) * k,
        y: m.from.y + (m.to.y - m.from.y) * k,
        z: m.from.z + (m.to.z - m.from.z) * k,
        rot: m.from.rot + (m.to.rot - m.from.rot) * k,
      }
      now.current = at
      if (t < 1) invalidate()
      else move.current = null
    }
    const g = group.current
    if (!g) return
    g.position.set(at.x, at.y, at.z + air)
    g.rotation.z = (at.rot * Math.PI) / 180
    shadow.uniforms.uLift.value = air
  })
  const [w, h] = item.landscape ? [SLEEVED.h, SLEEVED.w] : [SLEEVED.w, SLEEVED.h]
  return (
    <group ref={group as never}>
      <mesh material={shadow} position={[0, 0, -0.012]} renderOrder={1}>
        <planeGeometry args={[w + 2 * SHADOW_MARGIN, h + 2 * SHADOW_MARGIN]} />
      </mesh>
      <mesh
        material={material}
        onClick={(e) => {
          // A press held to look at the card isn't also a click.
          if (press.current?.held) return void (press.current = null)
          onClick?.(e)
        }}
        onPointerDown={
          onHold &&
          ((e) => {
            e.stopPropagation()
            press.current = { held: false, timer: setTimeout(() => press.current && ((press.current.held = true), onHold(true)), 320) }
          })
        }
        onPointerUp={() => {
          if (!press.current) return
          clearTimeout(press.current.timer)
          if (press.current.held) onHold?.(false)
          else press.current = null
        }}
        onPointerOver={(e) => hoverable && (e.stopPropagation(), (document.body.style.cursor = "pointer"))}
        onPointerOut={() => {
          document.body.style.cursor = ""
          if (press.current?.held) onHold?.(false)
          if (press.current) clearTimeout(press.current.timer)
          press.current = null
        }}
      >
        <planeGeometry args={[w, h]} />
      </mesh>
    </group>
  )
}


/** A pile's body under its top card: the stacked sleeves' edges, a fine line for each, black plastic catching the
    lamp along the edge that faces it. `n` cards, a sleeve's thickness each, a hair inside the cards so their own
    rough squaring shows over it. */
export function PileBody({ x, y, n, landscape }: { x: number; y: number; n: number; landscape: boolean }) {
  const material = useMemo(() => pileMaterial(), [])
  const [w, h] = landscape ? [SLEEVED.h, SLEEVED.w] : [SLEEVED.w, SLEEVED.h]
  const tall = n * THICK
  useEffect(() => {
    material.uniforms.uCards.value = n
  }, [n, material])
  if (n < 2) return null
  return (
    <mesh material={material} position={[x, y, MAT_TOP + tall / 2]}>
      <boxGeometry args={[w - 1.2, h - 1.2, tall]} />
    </mesh>
  )
}
