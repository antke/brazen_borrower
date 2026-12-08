"use client"

/* Small things on the desk: the colour tokens the binder is filtered by, and a card held up to the camera to read. */
import { useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo, useRef } from "react"
import { CylinderGeometry, ShaderMaterial, Vector3, type Group, type Mesh, type Texture } from "three"
import { CARD } from "./layout"
import { COMMON, LAMP, VERTEX } from "./shaders"

/** A colour token: a thick plastic disc with the domain's symbol printed on top, standing proud and bright when it's in
    play, lying dull when not. */
export function TokenMesh({ x, y, icon, on, label, onClick }: { x: number; y: number; icon: Texture; on: boolean; label: string; onClick: () => void }) {
  const invalidate = useThree((s) => s.invalidate)
  const R = 10
  const geometry = useMemo(() => new CylinderGeometry(R, R, 3, 48).rotateX(Math.PI / 2), [])
  const [side, top] = useMemo(() => {
    const make = (cap: boolean) =>
      new ShaderMaterial({
        uniforms: { ...LAMP, uIcon: { value: icon }, uOn: { value: 0 } },
        vertexShader: VERTEX,
        fragmentShader: /* glsl */ `
          ${COMMON}
          uniform sampler2D uIcon;
          uniform float uOn;
          varying vec2 vUv;
          varying vec3 vWorld;
          void main() {
            vec3 c = ${cap ? "texture2D(uIcon, vUv).rgb" : "vec3(.09, .085, .08)"};
            ${cap ? "float a = texture2D(uIcon, vUv).a; c = mix(vec3(.12), c, a);" : ""}
            c = mix(mix(vec3(dot(c, vec3(.3, .59, .11))), c, .25) * .5, c, uOn);
            c = over(c, vec3(1.), radial(vWorld.xy, uGlare, .5 * uSpread, .12 * uLight));
            c = over(c, vec3(0.), falloff(vWorld.xy));
            gl_FragColor = vec4(c, 1.);
          }
        `,
      })
    return [make(false), make(true)]
  }, [icon])
  const shadow = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: { uOn: { value: 0 } },
        vertexShader: VERTEX,
        fragmentShader: /* glsl */ `
          ${COMMON}
          uniform float uOn;
          varying vec2 vUv;
          void main() {
            float d = length((vUv - .5) * 44. - vec2(.8, -1.2 - uOn));
            gl_FragColor = vec4(vec3(.01), .5 * blurred(d - ${R}., 1.2 + uOn * 1.5));
          }
        `,
        transparent: true,
        depthWrite: false,
      }),
    []
  )
  const group = useRef<Group>(null)
  const lift = useRef(0)
  useEffect(() => {
    top.uniforms.uOn.value = side.uniforms.uOn.value = on ? 1 : 0.0
    invalidate()
  }, [on, top, side, invalidate])
  useFrame(() => {
    const goal = on ? 3 : 0
    lift.current += (goal - lift.current) * 0.25
    if (Math.abs(goal - lift.current) > 0.01) invalidate()
    group.current?.position.set(x, y, 1.5 + lift.current)
    shadow.uniforms.uOn.value = lift.current
  })
  return (
    <>
      <mesh material={shadow} position={[x, y, 0.1]}>
        <planeGeometry args={[44, 44]} />
      </mesh>
      <group ref={group}>
        <mesh
          geometry={geometry}
          material={[side, top, side]}
          name={label}
          onClick={(e) => (e.stopPropagation(), onClick())}
          onPointerOver={() => (document.body.style.cursor = "pointer")}
          onPointerOut={() => (document.body.style.cursor = "")}
        />
      </group>
    </>
  )
}

/** A card taken out to look at: lifted from where it lay up in front of the camera, square to it, near enough to read;
    a little of the lamp's sheen across it. */
export function HeldCardMesh({ map, landscape, from }: { map: Texture; landscape: boolean; from: { x: number; y: number; z: number } }) {
  const { camera, invalidate } = useThree()
  const mesh = useRef<Mesh>(null)
  const start = useRef<number | null>(null)
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: { uMap: { value: map } },
        vertexShader: VERTEX,
        fragmentShader: /* glsl */ `
          ${COMMON}
          uniform sampler2D uMap;
          varying vec2 vUv;
          void main() {
            vec2 size = vec2(${landscape ? CARD.h : CARD.w}., ${landscape ? CARD.w : CARD.h}.);
            vec2 q = (vUv - .5) * size;
            float d = roundBox(q, size / 2., vec4(3.));
            float px = fwidth(q.x);
            if (d > px) discard;
            vec3 c = texture2D(uMap, vUv).rgb;
            c = over(c, vec3(1.), .08 * (1. - smoothstep(0., .6, length(vUv - vec2(.2, .85)))));
            gl_FragColor = vec4(c, 1. - smoothstep(-px * .5, px * .5, d));
          }
        `,
        transparent: true,
      }),
    [map, landscape]
  )
  useFrame(() => {
    const m = mesh.current
    if (!m) return
    const t = Math.min(1, (performance.now() - (start.current ??= performance.now())) / 280)
    const k = 1 - (1 - t) ** 3
    const ahead = new Vector3(0, 0, -1).applyQuaternion(camera.quaternion)
    // Near enough that the card fills most of the picture's height.
    const dist = 330
    const goal = camera.position.clone().add(ahead.multiplyScalar(dist))
    m.position.set(from.x + (goal.x - from.x) * k, from.y + (goal.y - from.y) * k, from.z + (goal.z - from.z) * k)
    m.quaternion.copy(camera.quaternion)
    if (t < 1) invalidate()
  })
  return (
    <mesh ref={mesh} material={material} renderOrder={10}>
      <planeGeometry args={landscape ? [CARD.h, CARD.w] : [CARD.w, CARD.h]} />
    </mesh>
  )
}
