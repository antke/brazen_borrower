"use client"

/* The member's decks as deck boxes standing on the table: side-opening boxes in a ribbed synthetic leather, the body
   and flap in the colours of the legend's runes, their symbols pressed into the flap, and a paper label stuck on top
   with the deck's name in marker. A click swings the flap open and brings the box forward, and the deck opens at the
   desk. */
import { useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo, useRef, useState } from "react"
import { DoubleSide, FrontSide, ShaderMaterial, type Group, type Texture } from "three"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import { deckLines, deckTitle, type Deck } from "@/core/decks"
import { DOMAIN_ICONS } from "../cards"
import { wobble } from "./layout"
import { INK, MARKER, paperTexture, write } from "./paper"
import { COMMON, LAMP } from "./shaders"
import { DeskCanvas } from "./scene"

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.src = src
  })
}

/** A side-opening deck box for 100 sleeved cards, standing on its end: width across its front panel, depth back from
    it, height. Its flap wraps over the top from the left edge and closes down the right side, a tongue with rounded
    corners `drop` deep, `inset` in from each end. */
const BOX = { w: 72, d: 100, h: 78 }
const FLAP = { t: 2.4, drop: 46, inset: 6, r: 10 }
/** Turned a little, as boxes stand on a shelf: the front panel and the flap's side both in view. */
const YAW = -0.5
const PER_ROW = 6
const GAP = { x: 136, y: 150 }

/** A domain's colour as a dyed synthetic skin: its symbol's colour, deeper and a little greyed. */
const SKIN: Record<string, [number, number, number]> = {
  Fury: [0.4, 0.07, 0.08],
  Calm: [0.14, 0.26, 0.13],
  Mind: [0.06, 0.19, 0.32],
  Body: [0.5, 0.23, 0.06],
  Chaos: [0.21, 0.13, 0.29],
  Order: [0.56, 0.4, 0.07],
}
const PLAIN: [number, number, number] = [0.12, 0.12, 0.13]

/** The box's skin: a fine diagonal rib (the "xenoskin" kind, a rubbery synthetic leather), matte with a soft sheen at
    grazing angles, stitched along its seams, its edges a little rubbed. `part`: 0 the body, 1 the flap's top, 2 its
    side tongue. `map`: the label on the flap's top, or the symbols pressed into its tongue. */
function skinMaterial(colour: [number, number, number], part: 0 | 1 | 2, size: [number, number, number], map: Texture | null) {
  return new ShaderMaterial({
    uniforms: {
      ...LAMP,
      uColour: { value: colour },
      uSize: { value: size },
      uPart: { value: part },
      uMap: { value: map },
      uOpen: { value: 0 },
      uHover: { value: 0 },
    },
    side: part === 0 ? FrontSide : DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 vLocal, vNormalL, vWorld, vWX, vWY, vWZ;
      void main() {
        vLocal = position;
        vNormalL = normal;
        vec4 w = modelMatrix * vec4(position, 1.);
        vWorld = w.xyz;
        mat3 m = mat3(modelMatrix);
        vWX = normalize(m[0]);
        vWY = normalize(m[1]);
        vWZ = normalize(m[2]);
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform vec3 uColour, uSize;
      uniform float uPart, uOpen, uHover;
      uniform sampler2D uMap;
      varying vec3 vLocal, vNormalL, vWorld, vWX, vWY, vWZ;

      float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3. - 2. * f);
        return mix(mix(hash2(i), hash2(i + vec2(1., 0.)), f.x), mix(hash2(i + vec2(0., 1.)), hash2(i + vec2(1., 1.)), f.x), f.y);
      }
      // A row of stitches \`at\` mm in from an edge \`e\` mm away, along \`along\`: the needle's groove, the thread over it.
      vec3 stitch(vec3 c, float e, float along, float at, float px) {
        float line = 1. - smoothstep(.2, .2 + px, abs(e - at));
        float f = fract(along / 2.6);
        float dash = smoothstep(.08, .18, f) * (1. - smoothstep(.72, .82, f));
        c = mix(c, c * .72, line * .7);
        return mix(c, uColour * 1.12 + .03, line * dash);
      }

      void main() {
        vec3 nl = normalize(vNormalL);
        vec3 an = abs(nl);
        // This face's own coordinates (mm, from its centre), its half size, and its two directions.
        vec2 uv, hs;
        vec3 U, V;
        if (an.z >= an.x && an.z >= an.y) { uv = vLocal.xy; hs = uSize.xy * .5; U = vec3(1., 0., 0.); V = vec3(0., 1., 0.); }
        else if (an.y >= an.x) { uv = vLocal.xz; hs = uSize.xz * .5; U = vec3(1., 0., 0.); V = vec3(0., 0., 1.); }
        else { uv = vLocal.yz; hs = uSize.yz * .5; U = vec3(0., 1., 0.); V = vec3(0., 0., 1.); }

        // The flap's tongue ends in two rounded corners.
        if (uPart > 1.5 && roundBox(vLocal.yz, uSize.yz * .5, vec4(${FLAP.r.toFixed(1)}, 0., ${FLAP.r.toFixed(1)}, 0.)) > 0.) discard;

        vec2 ed = hs - abs(uv);
        float e = min(ed.x, ed.y);
        float along = ed.x < ed.y ? uv.y : uv.x;
        float px = max(fwidth(e), 1e-3);

        // What's printed or pressed on: the label (on the flap's top), the symbols (in its tongue).
        vec4 label = vec4(0.);
        float pressed = 0., pressedUp = 0.;
        if (uPart > .5 && uPart < 1.5 && nl.z > .5) label = texture2D(uMap, vLocal.xy / uSize.xy + .5);
        if (uPart > 1.5 && nl.x > .5) {
          vec2 t = vLocal.yz / uSize.yz + .5;
          // The symbol's glyph (white on its coloured disc), not the disc.
          vec4 m = texture2D(uMap, t), mu = texture2D(uMap, t + vec2(0., .5 / uSize.z));
          pressed = m.a * smoothstep(.5, .85, min(m.r, min(m.g, m.b)));
          pressedUp = mu.a * smoothstep(.5, .85, min(mu.r, min(mu.g, mu.b)));
        }

        vec3 c = uColour * (.96 + .06 * noise(uv / 2.5 + uPart * 13.));
        // The rib: fine diagonal ridges, braided along their length; it fades out where it's finer than a pixel.
        float P = 1.5;
        float ph = (uv.x + uv.y) / P * 6.2832;
        float braid = .7 + .3 * sin((uv.x - uv.y) / (P * 2.4) * 6.2832);
        float amp = (1. - smoothstep(.3, .75, fwidth((uv.x + uv.y) / P))) * (1. - label.a);
        vec3 nb = normalize(nl - (U + V) * cos(ph) * braid * amp * .32);
        c *= 1. + sin(ph) * braid * amp * .05;

        bool body = uPart < .5;
        if (body && an.y > .5) {
          // The end panels: a bound edge, a pressed groove inside it, and a row of stitching inside that.
          c *= e < 3.4 ? 1.05 : 1.;
          c = mix(c, c * .55, (1. - smoothstep(.25, .25 + px, abs(e - 3.6))) * .8);
          c = stitch(c, e, along, 5.2, px);
        } else if (body) {
          // Where the sides meet the end panels: stitched.
          float toEnd = uSize.y * .5 - abs(vLocal.y);
          if (an.y < .5) c = stitch(c, toEnd, an.z > .5 ? vLocal.x : vLocal.z, 2.2, max(fwidth(toEnd), 1e-3));
          // The flap's shadow on the right side, just under its tongue; the table's, low down.
          if (nl.x > .5) {
            float under = uSize.z * .5 + ${FLAP.t.toFixed(1)} - ${FLAP.drop.toFixed(1)} - vLocal.z;
            float within = step(abs(vLocal.y), uSize.y * .5 - ${FLAP.inset.toFixed(1)});
            c *= 1. - .5 * (1. - uOpen) * within * step(0., under) * (1. - smoothstep(0., 4., under));
          }
          if (an.z < .5) c *= mix(.72, 1., smoothstep(0., 9., vLocal.z + uSize.z * .5));
          // Under the open flap: the box's mouth, the sleeved cards' edges standing in it.
          if (nl.z > .5 && uOpen > 0. && e > 2.) {
            float edges = .5 + .5 * sin(vLocal.y / .62 * 6.2832);
            c = mix(c, mix(vec3(.04, .04, .05), vec3(.16, .17, .2), edges * .6), smoothstep(2., 3., e));
          }
        } else if ((uPart < 1.5 && nl.z > .5) || (uPart > 1.5 && nl.x > .5)) {
          c = stitch(c, uPart > 1.5 ? -roundBox(vLocal.yz, uSize.yz * .5, vec4(${FLAP.r.toFixed(1)}, 0., ${FLAP.r.toFixed(1)}, 0.)) : e, along, 2.2, px);
        }
        // Symbols pressed into the skin: darker, their top walls in shadow.
        c *= 1. - .42 * pressed;
        c *= 1. - .3 * max(0., pressedUp - pressed);
        c *= 1. + .25 * max(0., pressed - pressedUp);
        // Edges rubbed a little paler.
        float rub = 1. - max(an.x, max(an.y, an.z));
        c = mix(c, c * 1.3 + .02, smoothstep(.05, .45, rub) * .55);

        // Lit by the lamp: a soft, wrapped matte, a dull sheen towards grazing angles, hardly any highlight.
        vec3 N = normalize(mat3(vWX, vWY, vWZ) * nb);
        vec3 L = normalize(uLamp - vWorld);
        vec3 Vw = normalize(cameraPosition - vWorld);
        float wrap = clamp((dot(N, L) + .35) / 1.35, 0., 1.);
        // The room's light reaches the sides turned from the lamp too.
        c *= .44 + .6 * wrap;
        float sheen = pow(1. - max(dot(N, Vw), 0.), 3.) * .09 + pow(max(dot(N, normalize(L + Vw)), 0.), 14.) * .06;
        c += sheen * uLight * (uColour * .5 + .5) * (1. - label.a);
        // The label: paper, lit flatter.
        c = over(c, label.rgb * (.55 + .5 * wrap), label.a);
        c *= 1. + uHover * .05;
        c = over(c, vec3(0.), falloff(vWorld.xy) * .8);
        gl_FragColor = vec4(c, 1.);
      }
    `,
  })
}

function DeckBox({ deck, x, y, onOpen, index }: { deck: Deck | null; x: number; y: number; onOpen: () => void; index: number }) {
  const invalidate = useThree((s) => s.invalidate)
  const lines = useMemo(() => (deck ? deckLines(deck) : []), [deck])
  const legend = lines.find((l) => l.zone === "legend")?.card
  const domains = (legend?.domains ?? []).filter((d) => d in SKIN)
  const [a, b] = [SKIN[domains[0]] ?? PLAIN, SKIN[domains[1] ?? domains[0]] ?? PLAIN]
  const title = deck ? deckTitle(deck.name, lines) : "+ New deck"
  const top = useMemo(() => paperTexture(BOX.w + FLAP.t, BOX.d - 2, 8), [])
  const tongue = useMemo(() => paperTexture(BOX.d - 2 * FLAP.inset, FLAP.drop, 6), [])
  // The tongue: the runes' symbols pressed in, low on it. The flap's top: a paper label, the name in marker.
  useEffect(() => {
    void Promise.all(domains.map((d) => loadImage(DOMAIN_ICONS[d].src))).then((icons) =>
      tongue.draw((ctx) => {
        const size = 24
        const w = BOX.d - 2 * FLAP.inset
        icons.forEach((img, i) => ctx.drawImage(img, w / 2 - size / 2 + (i - (icons.length - 1) / 2) * 28, FLAP.drop - size - 7, size, size))
      })
    )
    top.draw((ctx) => {
      ctx.save()
      ctx.translate((BOX.w + FLAP.t) / 2, (BOX.d - 2) / 2)
      ctx.rotate(wobble(title, 1) * 0.04)
      if (deck) {
        // A sticker: off-white paper, its edge casting a hair of shadow on the skin, a little grubby towards its corners.
        ctx.shadowColor = "rgba(0,0,0,0.35)"
        ctx.shadowBlur = 0.8 * 8
        ctx.shadowOffsetY = 0.3 * 8
        ctx.fillStyle = "#ece7da"
        ctx.fillRect(-27, -16, 54, 32)
        ctx.shadowColor = "transparent"
        const grime = ctx.createRadialGradient(0, 0, 12, 0, 0, 34)
        grime.addColorStop(0, "rgba(120,100,70,0)")
        grime.addColorStop(1, "rgba(120,100,70,0.22)")
        ctx.fillStyle = grime
        ctx.fillRect(-27, -16, 54, 32)
      }
      const size = Math.min(9, 150 / Math.max(8, title.length))
      ctx.font = `${size}px ${MARKER}`
      const rows: string[] = []
      for (const w of title.split(" ")) {
        const last = rows.at(-1)
        if (last && ctx.measureText(last + " " + w).width < 46) rows[rows.length - 1] = last + " " + w
        else rows.push(w)
      }
      rows.slice(0, 3).forEach((row, i, all) => {
        const width = ctx.measureText(row).width
        write(ctx, row, -width / 2, (i - (all.length - 1) / 2) * size * 1.15 + size * 0.35, { size, font: MARKER, ink: deck ? INK.black : "#cfcabd", slant: 0 })
      })
      ctx.restore()
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- redrawn when the deck's name or colours change
  }, [title, domains.join()])

  const geometry = useMemo(
    () => ({
      body: new RoundedBoxGeometry(BOX.w, BOX.d, BOX.h, 2, 1.6),
      top: new RoundedBoxGeometry(BOX.w + FLAP.t, BOX.d - 2, FLAP.t, 2, 1),
      side: new RoundedBoxGeometry(FLAP.t, BOX.d - 2 * FLAP.inset, FLAP.drop, 2, 1),
    }),
    []
  )
  const colours = `${a}|${b}`
  const material = useMemo(
    () => ({
      body: skinMaterial(a, 0, [BOX.w, BOX.d, BOX.h], null),
      top: skinMaterial(b, 1, [BOX.w + FLAP.t, BOX.d - 2, FLAP.t], top.texture),
      side: skinMaterial(b, 2, [FLAP.t, BOX.d - 2 * FLAP.inset, FLAP.drop], tongue.texture),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- colours are fixed per box
    [top, tongue, colours]
  )
  const shadow = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {},
        vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
        fragmentShader: /* glsl */ `
          ${COMMON}
          varying vec2 vUv;
          void main() {
            vec2 q = (vUv - .5) * vec2(${BOX.w + 80}., ${BOX.d + 80}.);
            vec2 hs = vec2(${BOX.w / 2}., ${BOX.d / 2}.);
            float a = .5 * blurred(roundBox(q - vec2(5., -8.), hs, vec4(2.)), 10.);
            a = max(a, .75 * blurred(roundBox(q, hs, vec4(2.)), 1.4));
            gl_FragColor = vec4(vec3(.01), a);
          }
        `,
        transparent: true,
        depthWrite: false,
      }),
    []
  )
  // Hovered, a box tips forward a touch as a hand reaches for it; picked, its flap swings open and it comes forward.
  const [hover, setHover] = useState(false)
  const [opening, setOpening] = useState(false)
  const group = useRef<Group>(null)
  const flap = useRef<Group>(null)
  const pose = useRef({ tip: 0, out: 0, flap: 0 })
  const yaw = YAW + wobble(`box${index}`, 2) * 0.06
  useFrame(() => {
    const p = pose.current
    const goal = { tip: hover && !opening ? 1 : 0, out: opening ? 1 : 0, flap: opening ? 1 : 0 }
    let moving = false
    for (const k of ["tip", "out", "flap"] as const) {
      const d = goal[k] - p[k]
      if (Math.abs(d) > 0.002) (p[k] += d * (k === "tip" ? 0.2 : k === "flap" ? 0.16 : 0.08)), (moving = true)
      else p[k] = goal[k]
    }
    group.current?.position.set(x, y - p.out * 30, p.out * 8)
    group.current?.rotation.set(-p.tip * 0.035, 0, yaw)
    // About the hinge along its left top edge, up and over to the left.
    flap.current?.rotation.set(0, -p.flap * 1.95, 0)
    for (const m of Object.values(material)) (m.uniforms.uHover.value = p.tip), (m.uniforms.uOpen.value = p.flap)
    if (moving) invalidate()
  })
  useEffect(() => {
    if (!opening) return
    const t = setTimeout(onOpen, 650)
    return () => clearTimeout(t)
  }, [opening, onOpen])
  return (
    <>
      <mesh material={shadow} position={[x, y, 0.1]} rotation={[0, 0, yaw]}>
        <planeGeometry args={[BOX.w + 80, BOX.d + 80]} />
      </mesh>
      <group
        ref={group}
        onClick={(e) => (e.stopPropagation(), setOpening(true))}
        onPointerOver={(e) => (e.stopPropagation(), setHover(true), (document.body.style.cursor = "pointer"))}
        onPointerOut={() => (setHover(false), (document.body.style.cursor = ""))}
      >
        <mesh geometry={geometry.body} material={material.body} position={[0, 0, BOX.h / 2]} />
        <group ref={flap} position={[-BOX.w / 2, 0, BOX.h]}>
          <mesh geometry={geometry.top} material={material.top} position={[(BOX.w + FLAP.t) / 2, 0, FLAP.t / 2]} />
          <mesh geometry={geometry.side} material={material.side} position={[BOX.w + FLAP.t / 2, 0, FLAP.t - FLAP.drop / 2]} />
        </group>
      </group>
    </>
  )
}

/** The member's deck boxes on the table, in rows from the front, and an empty one at the end for a new deck. */
export function Shelf({ decks, onOpen }: { decks: Deck[]; onOpen: (id: string) => void }) {
  const boxes = [...decks, null]
  const rows = Math.ceil(boxes.length / PER_ROW)
  const cols = Math.min(PER_ROW, boxes.length)
  // A row short of full is centred under the ones before it.
  const inRow = (i: number) => Math.min(PER_ROW, boxes.length - Math.floor(i / PER_ROW) * PER_ROW)
  const spot = (i: number) => ({
    x: ((i % PER_ROW) - (inRow(i) - 1) / 2) * GAP.x + wobble(`b${i}`, 3) * 4,
    y: Math.floor(i / PER_ROW) * GAP.y - ((rows - 1) * GAP.y) / 2 + wobble(`b${i}`, 4) * 4,
  })
  const w = Math.max(520, cols * GAP.x + 40)
  return (
    <DeskCanvas framing={{ x: 0, y: 30, w, h: Math.max(380, rows * GAP.y + 260), tilt: 34 }} label={`Your decks, ${decks.length} deck boxes on the table`}>
      {boxes.map((deck, i) => (
        <DeckBox key={deck?._id ?? "new"} index={i} deck={deck} {...spot(i)} onOpen={() => onOpen(deck?._id ?? "new")} />
      ))}
    </DeskCanvas>
  )
}
