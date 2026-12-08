"use client"

/* Paper on the desk: post-it notes stuck down where a popover would open, a pad of graph paper with the deck's numbers
   on it, and dice as counters. All written by hand (paper.ts). */
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber"
import { useEffect, useMemo, useRef, type ReactNode } from "react"
import { PlaneGeometry, Quaternion, ShaderMaterial, Vector3, type Group } from "three"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import { wobble } from "./layout"
import { paperTexture } from "./paper"
import { COMMON, LAMP, VERTEX, texture } from "./shaders"

/** A region of a note that does something when clicked, in the note's mm from its top left corner. */
export type Hit = { x: number; y: number; w: number; h: number; onClick: () => void }

const PAPER_VERTEX = /* glsl */ `
  uniform float uCurl;
  uniform float uPeel;
  uniform vec2 uSize;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vLift;
  void main() {
    vUv = uv;
    vec3 p = position;
    // A post-it's free end lifts off the desk a little, curling from where its glue ends.
    float free = clamp((.72 - uv.y) / .72, 0., 1.);
    p.z += uCurl * free * free;
    // Peeled off: lifted from its bottom edge, the glued top coming away last.
    float peel = uPeel * (1. - uv.y);
    p.z += peel * uSize.y * .9;
    p.y += peel * uSize.y * .25;
    vLift = free * free * uCurl + peel * 20.;
    vec4 w = modelMatrix * vec4(p, 1.);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`

/** Paper: its colour, a faint fibre, darker where it lifts away from the lamp; what's written on it from `uInk`. */
function paperMaterial(ink: THREE_Texture, colour: [number, number, number], { grid = false, curl = 0 } = {}) {
  return new ShaderMaterial({
    uniforms: {
      ...LAMP,
      uInk: { value: ink },
      uFibres: { value: texture("/textures/mat-fibres.jpg") },
      uColour: { value: colour },
      uGrid: { value: grid ? 1 : 0 },
      uCurl: { value: curl },
      uPeel: { value: 0 },
      uSize: { value: [0, 0] },
      uOpacity: { value: 1 },
    },
    vertexShader: PAPER_VERTEX,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform sampler2D uInk, uFibres;
      uniform vec3 uColour;
      uniform float uGrid, uOpacity;
      uniform vec2 uSize;
      varying vec2 vUv;
      varying vec3 vWorld;
      varying float vLift;
      void main() {
        vec2 q = vec2(vUv.x, 1. - vUv.y) * uSize;
        float px = fwidth(q.x);
        vec3 c = uColour;
        c *= .94 + .06 * texture2D(uFibres, q / 90.).r;
        if (uGrid > .5) {
          // Graph paper: a 5 mm grid in pale blue, every line printed a touch unevenly.
          vec2 g = abs(fract(q / 5. + .5) - .5) * 5.;
          float line = 1. - smoothstep(.06, .06 + px, min(g.x, g.y));
          c = over(c, vec3(.55, .68, .86), line * .55);
          // The margin rule, and the pad's glued top edge.
          c = over(c, vec3(.86, .4, .4), (1. - smoothstep(.12, .12 + px, abs(q.x - 18.))) * .6);
          c = over(c, vec3(.55, .12, .1), step(q.y, 6.) * .9);
        }
        vec4 ink = texture2D(uInk, vUv);
        c = over(c, ink.rgb, ink.a);
        // Where it lifts, it tips away from the lamp and catches less of it.
        c *= 1. - clamp(vLift, 0., 6.) * .035;
        c = over(c, vec3(1.), radial(vWorld.xy, uGlare, .4 * uSpread, .06 * uLight));
        c = over(c, vec3(0.), falloff(vWorld.xy));
        gl_FragColor = vec4(c, uOpacity);
      }
    `,
    transparent: true,
  })
}
type THREE_Texture = import("three").Texture

/** A sheet's soft shadow on what it lies on, longer where it lifts. */
function sheetShadow(w: number, h: number, lift: number) {
  return new ShaderMaterial({
    uniforms: { uLift: { value: lift }, uOpacity: { value: 1 } },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform float uLift, uOpacity;
      varying vec2 vUv;
      void main() {
        vec2 size = vec2(${w.toFixed(1)}, ${h.toFixed(1)});
        vec2 q = (vec2(vUv.x, 1. - vUv.y) - .5) * (size + 40.);
        float a = .38 * blurred(roundBox(q - vec2(.8, 1.2 + uLift * .3), size / 2., vec4(.6)), 1.4 + uLift * .5);
        gl_FragColor = vec4(vec3(.01), a * uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
  })
}

const POSTIT = 76
/** Drawn on as 76 mm, stuck down as the large 99 mm size: writing big enough to read at the desk's distance. */
export const POSTIT_SIZE = 99
/** Post-it yellow, as it photographs: warm, a little dull. */
const YELLOW: [number, number, number] = [0.98, 0.88, 0.42]

/** A post-it note stuck down at `x`, `y` (`z` on top of what's under it): slapped on as it appears, peeled off as it
    goes (`leaving`). `paint` writes on it (mm from its top left); `hits` are what clicking parts of it does. */
export function PostIt({
  x,
  y,
  z,
  seed,
  paint,
  hits = [],
  leaving,
  onGone,
}: {
  x: number
  y: number
  z: number
  seed: string
  paint: (ctx: CanvasRenderingContext2D) => void
  hits?: Hit[]
  leaving?: boolean
  onGone?: () => void
}) {
  const invalidate = useThree((s) => s.invalidate)
  const paper = useMemo(() => paperTexture(POSTIT, POSTIT, 8), [])
  const material = useMemo(() => paperMaterial(paper.texture, YELLOW, { curl: 3.2 }), [paper])
  const shadow = useMemo(() => sheetShadow(POSTIT, POSTIT, 2), [])
  const geometry = useMemo(() => new PlaneGeometry(POSTIT, POSTIT, 1, 16), [])
  useEffect(() => {
    material.uniforms.uSize.value = [POSTIT, POSTIT]
  }, [material])
  useEffect(() => paper.draw(paint), [paper, paint])
  const group = useRef<Group>(null)
  const born = useRef<number | null>(null)
  const gone = useRef<number | null>(null)
  useEffect(() => {
    if (leaving) gone.current = performance.now()
    invalidate()
  }, [leaving, invalidate])
  const rot = wobble(seed, 1) * 0.07
  useFrame(() => {
    const g = group.current
    if (!g) return
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches
    // Slapped down: dropped from a few cm up, pressed flat, a tiny settle.
    const t = reduced ? 1 : Math.min(1, (performance.now() - (born.current ??= performance.now())) / 260)
    const drop = (1 - t) ** 2 * 40
    g.position.set(x, y, z + drop)
    g.rotation.z = rot + (1 - t) * 0.08
    let alive = t < 1
    if (gone.current !== null) {
      const u = reduced ? 1 : Math.min(1, (performance.now() - gone.current) / 320)
      material.uniforms.uPeel.value = u
      material.uniforms.uOpacity.value = 1 - Math.max(0, u - 0.6) / 0.4
      shadow.uniforms.uOpacity.value = 1 - u
      if (u < 1) alive = true
      else onGone?.()
    }
    if (alive) invalidate()
  })
  const hitAt = (e: ThreeEvent<MouseEvent | PointerEvent>) => {
    if (!e.uv) return undefined
    const [hx, hy] = [e.uv.x * POSTIT, (1 - e.uv.y) * POSTIT]
    return hits.find((h) => hx >= h.x && hx <= h.x + h.w && hy >= h.y && hy <= h.y + h.h)
  }
  return (
    <group ref={group} scale={POSTIT_SIZE / POSTIT}>
      <mesh material={shadow} position={[0, 0, -0.3]}>
        <planeGeometry args={[POSTIT + 40, POSTIT + 40]} />
      </mesh>
      <mesh
        material={material}
        geometry={geometry}
        onClick={(e) => {
          e.stopPropagation()
          hitAt(e)?.onClick()
        }}
        onPointerMove={(e) => (document.body.style.cursor = hitAt(e) ? "pointer" : "")}
        onPointerOut={() => (document.body.style.cursor = "")}
      />
    </group>
  )
}

export const NOTEPAD = { w: 148, h: 210 }

/** A pad of graph paper lying at `x`, `y`, turned `rot` radians, with `paint` written on its top sheet. Its writing is
    small, as on a real pad: a click picks it up to the camera to read (`lifted`), another puts it back. */
export function Notepad({
  x,
  y,
  z,
  rot,
  paint,
  lifted,
  onLift,
  children,
}: {
  x: number
  y: number
  z: number
  rot: number
  paint: (ctx: CanvasRenderingContext2D) => void
  lifted: boolean
  onLift: (lifted: boolean) => void
  children?: ReactNode
}) {
  const { invalidate, camera } = useThree()
  const paper = useMemo(() => paperTexture(NOTEPAD.w, NOTEPAD.h, 7), [])
  const material = useMemo(() => paperMaterial(paper.texture, [0.97, 0.965, 0.94], { grid: true, curl: 0.6 }), [paper])
  const under = useMemo(() => paperMaterial(paperTexture(4, 4, 1).texture, [0.9, 0.89, 0.86], { grid: false }), [])
  const shadow = useMemo(() => sheetShadow(NOTEPAD.w, NOTEPAD.h, 3), [])
  const geometry = useMemo(() => new PlaneGeometry(NOTEPAD.w, NOTEPAD.h, 1, 16), [])
  useEffect(() => {
    material.uniforms.uSize.value = [NOTEPAD.w, NOTEPAD.h]
    under.uniforms.uSize.value = [NOTEPAD.w, NOTEPAD.h]
  }, [material, under])
  useEffect(() => paper.draw(paint), [paper, paint])
  useEffect(() => invalidate(), [lifted, invalidate])
  // Slid across the desk to where it's put; picked up towards the camera to read.
  const group = useRef<Group>(null)
  const pad = useRef<Group>(null)
  const at = useRef({ x, y, rot, lift: 0 })
  useFrame(() => {
    const p = at.current
    let moving = false
    for (const [key, goal] of [["x", x], ["y", y], ["rot", rot], ["lift", lifted ? 1 : 0]] as const) {
      const d = goal - p[key]
      if (Math.abs(d) > (key === "rot" || key === "lift" ? 0.0005 : 0.05)) {
        p[key] += d * (key === "lift" ? 0.2 : 0.14)
        moving = true
      } else p[key] = goal
    }
    const g = group.current
    if (!g || !pad.current) return
    g.position.set(p.x, p.y, z)
    g.rotation.z = p.rot
    g.updateMatrixWorld()
    // Held up square to the camera, near enough that the sheet fills most of the picture's height.
    const k = 1 - (1 - p.lift) ** 2
    const ahead = new Vector3(0, 0, -1).applyQuaternion(camera.quaternion)
    const goal = g.worldToLocal(camera.position.clone().add(ahead.multiplyScalar(640)))
    pad.current.position.set(goal.x * k, goal.y * k, goal.z * k)
    const facing = g.getWorldQuaternion(new Quaternion()).invert().multiply(camera.quaternion)
    pad.current.quaternion.slerpQuaternions(new Quaternion(), facing, k)
    shadow.uniforms.uOpacity.value = 1 - p.lift
    if (moving) invalidate()
  })
  return (
    <group ref={group}>
      <mesh material={shadow} position={[0, 0, 0.05]}>
        <planeGeometry args={[NOTEPAD.w + 40, NOTEPAD.h + 40]} />
      </mesh>
      <group ref={pad}>
        {/* The sheets under the top one, a few mm of pad, each a hair off the one above. */}
        <mesh material={under} position={[0.6, -0.8, 2]}>
          <planeGeometry args={[NOTEPAD.w, NOTEPAD.h]} />
        </mesh>
        <mesh
          material={material}
          geometry={geometry}
          position={[0, 0, 3]}
          renderOrder={lifted ? 20 : 0}
          onClick={(e) => (e.stopPropagation(), onLift(!lifted))}
          onPointerOver={() => (document.body.style.cursor = "zoom-in")}
          onPointerOut={() => (document.body.style.cursor = "")}
        />
      </group>
      {/* Things lying on the pad (dice), in its own coordinates; they stay on the table when it's picked up. */}
      <group position={[0, 0, 3]}>{children}</group>
    </group>
  )
}

/** Which way a die lies for each face up: its rotation (x, y) to bring that face to the top. Box faces: +x, -x, +y,
    -y, +z, -z hold 1, 6, 2, 5, 3, 4 (opposite faces add to 7). */
const FACES = [1, 6, 2, 5, 3, 4]
const UP: Record<number, [number, number]> = { 1: [0, -Math.PI / 2], 6: [0, Math.PI / 2], 2: [Math.PI / 2, 0], 5: [-Math.PI / 2, 0], 3: [0, 0], 4: [Math.PI, 0] }

/** A six-sided die showing `value` on top, `colour` plastic with white pips; rolled to its value when it changes. */
export function Die({ x, y, z, value, colour, seed, pipColour = [0.94, 0.94, 0.94] }: { x: number; y: number; z: number; value: number; colour: [number, number, number]; seed: string; pipColour?: [number, number, number] }) {
  const invalidate = useThree((s) => s.invalidate)
  const SIZE = 15
  const geometry = useMemo(() => new RoundedBoxGeometry(SIZE, SIZE, SIZE, 4, 2.2), [])
  const materials = useMemo(
    () =>
      FACES.map(
        (pips) =>
          new ShaderMaterial({
            uniforms: { ...LAMP, uColour: { value: colour }, uPipColour: { value: pipColour }, uPips: { value: pips } },
            vertexShader: /* glsl */ `
              varying vec2 vUv;
              varying vec3 vWorld;
              varying vec3 vNormal;
              void main() {
                vUv = uv;
                vNormal = normalize(mat3(modelMatrix) * normal);
                vec4 w = modelMatrix * vec4(position, 1.);
                vWorld = w.xyz;
                gl_Position = projectionMatrix * viewMatrix * w;
              }
            `,
            fragmentShader: /* glsl */ `
              ${COMMON}
              uniform vec3 uColour, uPipColour;
              uniform float uPips;
              varying vec2 vUv;
              varying vec3 vWorld;
              varying vec3 vNormal;
              float pip(vec2 uv, vec2 at) { return 1. - smoothstep(.085, .1, length(uv - at)); }
              void main() {
                vec2 uv = vUv;
                float p = 0.;
                int n = int(uPips + .5);
                if (n == 1 || n == 3 || n == 5) p += pip(uv, vec2(.5));
                if (n >= 2) { p += pip(uv, vec2(.26, .74)) + pip(uv, vec2(.74, .26)); }
                if (n >= 4) { p += pip(uv, vec2(.26, .26)) + pip(uv, vec2(.74, .74)); }
                if (n == 6) { p += pip(uv, vec2(.26, .5)) + pip(uv, vec2(.74, .5)); }
                // Pips are drilled and painted: a dark rim round each white dot.
                vec3 c = mix(uColour, uPipColour, clamp(p, 0., 1.));
                vec3 toLamp = normalize(uLamp - vWorld);
                vec3 view = normalize(cameraPosition - vWorld);
                float lambert = max(dot(vNormal, toLamp), 0.);
                c *= .45 + .65 * lambert;
                // Polished plastic: a soft highlight on its rounded edges facing the lamp.
                c += pow(max(dot(vNormal, normalize(toLamp + view)), 0.), 40.) * .35 * uLight;
                c = over(c, vec3(0.), falloff(vWorld.xy));
                gl_FragColor = vec4(c, 1.);
              }
            `,
          })
      ),
    [colour, pipColour]
  )
  const shadow = useMemo(() => sheetShadow(SIZE, SIZE, 4), [])
  const group = useRef<Group>(null)
  const shown = useRef({ value, start: 0, from: UP[value] })
  useEffect(() => {
    if (value === shown.current.value) return
    const g = group.current
    shown.current = { value, start: performance.now(), from: [g?.rotation.x ?? 0, g?.rotation.y ?? 0] as [number, number] }
    invalidate()
  }, [value, invalidate])
  const spin = wobble(seed, 4) * 0.5
  useFrame(() => {
    const g = group.current
    if (!g) return
    const s = shown.current
    const t = s.start ? Math.min(1, (performance.now() - s.start) / 650) : 1
    const [gx, gy] = UP[value]
    // Rolled: a tumble over a couple of extra turns, a hop, settling on its value.
    const k = 1 - (1 - t) ** 3
    g.rotation.x = s.from[0] + (gx + Math.PI * 2 * (t < 1 ? 1 : 0) - s.from[0]) * k
    g.rotation.y = s.from[1] + (gy - s.from[1]) * k
    g.rotation.order = "ZXY" // tipped onto its face first, then turned about the table's up
    g.rotation.z = spin
    g.position.set(x, y, z + SIZE / 2 + Math.sin(Math.PI * t) * 12 * (t < 1 ? 1 : 0))
    if (t < 1) invalidate()
  })
  return (
    <>
      <mesh material={shadow} position={[x + 1, y - 1.5, z + 0.1]}>
        <planeGeometry args={[SIZE + 40, SIZE + 40]} />
      </mesh>
      <group ref={group}>
        <mesh geometry={geometry} material={materials} />
      </group>
    </>
  )
}
