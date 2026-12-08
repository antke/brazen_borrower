"use client"

/* The member's decks as deck boxes standing on the table: each box the colours of its legend's runes, their symbols on
   its front, and a label stuck on its lid with the deck's name written on it. A click takes a box forward and lifts its
   lid, and the deck opens at the desk. */
import { useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo, useRef, useState } from "react"
import { ShaderMaterial, type Group } from "three"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import { deckLines, deckTitle, type Deck } from "@/core/decks"
import { DOMAIN_ICONS } from "../cards"
import { wobble } from "./layout"
import { INK, MARKER, paperTexture, write } from "./paper"
import { COMMON, LAMP } from "./shaders"
import { DeskCanvas } from "./scene"

/** A deck box for sleeved cards, standing: its width, depth and height, and where its lid starts. */
const BOX = { w: 76, d: 46, h: 98, lid: 0.72 }
const PER_ROW = 6
const GAP = { x: 104, y: 96 }

/** A domain's plastic colour (its symbol's colour, a little deeper, as dyed plastic is). */
const PLASTIC: Record<string, [number, number, number]> = {
  Fury: [0.62, 0.07, 0.09],
  Calm: [0.2, 0.4, 0.16],
  Mind: [0.05, 0.3, 0.48],
  Body: [0.75, 0.36, 0.02],
  Chaos: [0.3, 0.17, 0.42],
  Order: [0.7, 0.58, 0.05],
}
const PLAIN: [number, number, number] = [0.16, 0.16, 0.17]

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.src = src
  })
}

function DeckBox({ deck, x, y, onOpen, index }: { deck: Deck | null; x: number; y: number; onOpen: () => void; index: number }) {
  const invalidate = useThree((s) => s.invalidate)
  const lines = useMemo(() => (deck ? deckLines(deck) : []), [deck])
  const legend = lines.find((l) => l.zone === "legend")?.card
  const domains = (legend?.domains ?? []).filter((d) => d in PLASTIC)
  const [a, b] = [PLASTIC[domains[0]] ?? PLAIN, PLASTIC[domains[1] ?? domains[0]] ?? PLAIN]
  const title = deck ? deckTitle(deck.name, lines) : "+ New deck"
  const front = useMemo(() => paperTexture(BOX.w, BOX.h, 5), [])
  const top = useMemo(() => paperTexture(BOX.w, BOX.d, 8), [])
  // The front: the runes' symbols, printed big, one over the other. The lid: a paper label, the name in marker.
  useEffect(() => {
    void Promise.all(domains.map((d) => loadImage(DOMAIN_ICONS[d].src))).then((icons) =>
      front.draw((ctx) => {
        icons.forEach((img, i) => {
          const size = icons.length > 1 ? 26 : 34
          ctx.globalAlpha = 0.92
          ctx.drawImage(img, BOX.w / 2 - size / 2 + (icons.length > 1 ? (i - 0.5) * 30 : 0), BOX.h * 0.46 - size / 2 + (icons.length > 1 ? (i - 0.5) * 12 : 0), size, size)
        })
      })
    )
    top.draw((ctx) => {
      // The label: a white sticker, a little crooked, its name in black marker, fitted to its width.
      ctx.save()
      ctx.translate(BOX.w / 2, BOX.d / 2)
      ctx.rotate(wobble(title, 1) * 0.05)
      ctx.fillStyle = deck ? "#f4f1e8" : "rgba(244,241,232,0.0)"
      ctx.fillRect(-31, -13, 62, 26)
      const size = Math.min(8, 112 / Math.max(6, title.length))
      ctx.font = `${size}px ${MARKER}`
      const words = title.split(" ")
      const rows: string[] = []
      for (const w of words) {
        const last = rows[rows.length - 1]
        if (last && ctx.measureText(last + " " + w).width < 54) rows[rows.length - 1] = last + " " + w
        else rows.push(w)
      }
      rows.slice(0, 3).forEach((row, i, all) => {
        const width = ctx.measureText(row).width
        write(ctx, row, -width / 2, (i - (all.length - 1) / 2) * size * 1.15 + size * 0.35, { size, font: MARKER, ink: deck ? INK.black : "#d8d4c8", slant: 0 })
      })
      ctx.restore()
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- redrawn when the deck's name or colours change
  }, [title, domains.join()])
  const geometry = useMemo(() => new RoundedBoxGeometry(BOX.w, BOX.d, BOX.h, 4, 3.2).translate(0, 0, BOX.h / 2), [])
  const colours = `${a}|${b}`
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: { ...LAMP, uA: { value: a }, uB: { value: b }, uFront: { value: front.texture }, uTop: { value: top.texture }, uHover: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec3 vLocal;
          varying vec3 vWorld;
          varying vec3 vNormal;
          void main() {
            vLocal = position;
            vNormal = normalize(mat3(modelMatrix) * normal);
            vec4 w = modelMatrix * vec4(position, 1.);
            vWorld = w.xyz;
            gl_Position = projectionMatrix * viewMatrix * w;
          }
        `,
        fragmentShader: /* glsl */ `
          ${COMMON}
          uniform vec3 uA, uB;
          uniform sampler2D uFront, uTop;
          uniform float uHover;
          varying vec3 vLocal;
          varying vec3 vWorld;
          varying vec3 vNormal;
          const vec3 BOX = vec3(${BOX.w}., ${BOX.d}., ${BOX.h}.);
          void main() {
            float lidAt = BOX.z * ${BOX.lid};
            bool lid = vLocal.z > lidAt;
            vec3 c = lid ? uB : uA;
            // The lid's seam: a dark line where it meets the body, a little lighter just above where its rim catches.
            float seam = abs(vLocal.z - lidAt);
            c = mix(c, vec3(.02), (1. - smoothstep(.25, .7, seam)) * .8);
            vec3 n = normalize(vNormal);
            if (n.y < -.7) {
              vec4 f = texture2D(uFront, vec2(vLocal.x / BOX.x + .5, vLocal.z / BOX.z));
              c = over(c, f.rgb, f.a);
            }
            if (n.z > .7) {
              vec4 t = texture2D(uTop, vec2(vLocal.x / BOX.x + .5, vLocal.y / BOX.y + .5));
              c = over(c, t.rgb, t.a);
            }
            // Moulded plastic, a soft satin: lit by the lamp, a broad highlight, darker away from it.
            vec3 toLamp = normalize(uLamp - vWorld);
            vec3 view = normalize(cameraPosition - vWorld);
            float lambert = max(dot(n, toLamp), 0.);
            c *= .38 + .75 * lambert + uHover * .06;
            c += pow(max(dot(n, normalize(toLamp + view)), 0.), 24.) * .16 * uLight;
            c = over(c, vec3(0.), falloff(vWorld.xy) * .8);
            gl_FragColor = vec4(c, 1.);
          }
        `,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- colours are fixed per box
    [front, top, colours]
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
            float a = .55 * blurred(roundBox(q - vec2(6., -9.), vec2(${BOX.w / 2}., ${BOX.d / 2}.), vec4(3.)), 9.);
            a = max(a, .7 * blurred(roundBox(q, vec2(${BOX.w / 2}., ${BOX.d / 2}.), vec4(3.)), 1.6));
            gl_FragColor = vec4(vec3(.01), a);
          }
        `,
        transparent: true,
        depthWrite: false,
      }),
    []
  )
  // Hovered, a box tips forward a touch as a hand reaches for it; opened, it slides forward and up towards the player.
  const [hover, setHover] = useState(false)
  const [opening, setOpening] = useState(false)
  const group = useRef<Group>(null)
  const pose = useRef({ tip: 0, out: 0 })
  const rot = wobble(`box${index}`, 2) * 0.06
  useFrame(() => {
    const p = pose.current
    const goal = { tip: hover ? 1 : 0, out: opening ? 1 : 0 }
    let moving = false
    for (const k of ["tip", "out"] as const) {
      const d = goal[k] - p[k]
      if (Math.abs(d) > 0.002) (p[k] += d * (k === "out" ? 0.12 : 0.2)), (moving = true)
      else p[k] = goal[k]
    }
    const g = group.current
    if (g) {
      g.position.set(x, y - p.out * 60, p.out * 30)
      g.rotation.set(-p.tip * 0.04 - p.out * 0.5, 0, rot)
    }
    material.uniforms.uHover.value = p.tip
    if (moving) invalidate()
  })
  useEffect(() => {
    if (!opening) return
    const t = setTimeout(onOpen, 420)
    return () => clearTimeout(t)
  }, [opening, onOpen])
  return (
    <>
      <mesh material={shadow} position={[x, y, 0.1]}>
        <planeGeometry args={[BOX.w + 80, BOX.d + 80]} />
      </mesh>
      <group ref={group}>
        <mesh
          geometry={geometry}
          material={material}
          onClick={(e) => (e.stopPropagation(), setOpening(true))}
          onPointerOver={(e) => (e.stopPropagation(), setHover(true), (document.body.style.cursor = "pointer"))}
          onPointerOut={() => (setHover(false), (document.body.style.cursor = ""))}
        />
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
  const w = Math.max(560, cols * GAP.x + 140)
  return (
    <DeskCanvas framing={{ x: 0, y: 30, w, h: Math.max(380, rows * GAP.y + 260), tilt: 34 }} label={`Your decks, ${decks.length} deck boxes on the table`}>
      {boxes.map((deck, i) => (
        <DeckBox key={deck?._id ?? "new"} index={i} deck={deck} {...spot(i)} onOpen={() => onOpen(deck?._id ?? "new")} />
      ))}
    </DeskCanvas>
  )
}
