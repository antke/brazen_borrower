/* The desk's look, ported from the flat table's (globals.css [data-mat], [data-copy]): the same lamp, layers and
   numbers, worked out per pixel on the table instead of per element. Lit like a photograph, not rendered: no lighting
   model, just the layers a photo of a table shows (the lamp's falloff, its glare in the sleeves, contact shadows),
   blended in sRGB as CSS blends them, so the two tables match. Every length is in millimetres on the table. */
import { invalidate } from "@react-three/fiber"
import { NoColorSpace, RepeatWrapping, ShaderMaterial, TextureLoader, Vector2, Vector3, type Texture } from "three"
import { MAT, SLEEVED, THICK } from "./layout"

/** The lamp over the table (globals.css --light, --light-height, --light-x/-y, --glare-x/-y), placed over the mat as
    there: near its far left corner, hung 1.5 × half the mat's width up, its reflection just past that corner. */
const LIGHT_HEIGHT = 1.5
const SPREAD = MAT.w * LIGHT_HEIGHT
export const LAMP = {
  uLamp: { value: new Vector3(-MAT.w / 2 + 0.04 * MAT.w, MAT.h / 2, SPREAD / 2) },
  uGlare: { value: new Vector2(-MAT.w / 2, MAT.h / 2 + 0.03 * MAT.h) },
  uLight: { value: 0.83 },
  uSpread: { value: SPREAD },
}

/** How CSS px on the flat mat map to millimetres here (a 1220 px mat): its textures keep their size on the cloth. */
export const PX = MAT.w / 1220

const textures = new Map<string, Texture>()
/** A texture by URL, loaded once and shared, its values as they are in the file (sRGB, as CSS blends them). If it
    won't load, `fallback` is tried instead (the original of an optimised image, if its host allows it). */
export function texture(url: string, repeat = true, fallback?: string) {
  let t = textures.get(url)
  if (!t) {
    const loaded = t = new TextureLoader().load(url, () => invalidate(), undefined, () => {
      if (fallback)
        new TextureLoader().load(fallback, (img) => {
          loaded.image = img.image
          loaded.needsUpdate = true
          invalidate()
        })
    })
    t.colorSpace = NoColorSpace
    t.anisotropy = 8
    if (repeat) t.wrapS = t.wrapT = RepeatWrapping
    textures.set(url, t)
  }
  return t
}

/** Card art through Next's image optimiser: same origin (so WebGL may read it), sized for how large it shows. */
export const artUrl = (src: string, width = 384) => `/_next/image?url=${encodeURIComponent(src)}&w=${width}&q=75`

export const COMMON = /* glsl */ `
uniform vec3 uLamp;
uniform vec2 uGlare;
uniform float uLight;
uniform float uSpread;

// The lamp's light falling away across the table (globals.css --falloff): barely dimmer for a long way, then easing off,
// about a quarter darker at the mat's far corner; past the mat it goes on darkening, more slowly, never to black.
float falloff(vec2 p) {
  float t = length(p - uLamp.xy) / (0.9 * uSpread);
  float a = t < .2 ? mix(0., .04, t / .2) : t < .4 ? mix(.04, .11, (t - .2) / .2) : t < .6 ? mix(.11, .2, (t - .4) / .2)
    : t < .8 ? mix(.2, .27, (t - .6) / .2) : t < 1. ? mix(.27, .31, (t - .8) / .2) : mix(.31, .5, clamp((t - 1.) / 1.2, 0., 1.));
  return a * uLight;
}
// A CSS radial-gradient circle from alpha a at its centre to nothing at radius r.
float radial(vec2 p, vec2 c, float r, float a) { return a * clamp(1. - length(p - c) / r, 0., 1.); }
vec3 over(vec3 c, vec3 layer, float a) { return mix(c, layer, clamp(a, 0., 1.)); }
vec3 softLight(vec3 b, vec3 s) {
  vec3 d = mix(sqrt(b), ((16. * b - 12.) * b + 4.) * b, step(b, vec3(.25)));
  return mix(b - (1. - 2. * s) * b * (1. - b), b + (2. * s - 1.) * (d - b), step(.5, s));
}
vec3 screen(vec3 a, vec3 b) { return 1. - (1. - a) * (1. - b); }
// A rounded box's signed distance, each corner its own radius (r: top right, bottom right, top left, bottom left in
// y-down coordinates: x +right, y +down).
float roundBox(vec2 p, vec2 hs, vec4 r) {
  r.xy = (p.x > 0.) ? r.xy : r.zw;
  r.x = (p.y > 0.) ? r.y : r.x;
  vec2 q = abs(p) - hs + r.x;
  return min(max(q.x, q.y), 0.) + length(max(q, 0.)) - r.x;
}
// How much of a CSS box-shadow of blur b reaches a point at distance d outside its shape (a Gaussian's edge, roughly).
float blurred(float d, float b) { return 1. - smoothstep(-b, b, d); }
`

export const VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
varying vec2 vAxisX;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.);
  vWorld = w.xyz;
  vAxisX = normalize(modelMatrix[0].xy);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`

/** A sleeved card lying on the table (globals.css [data-copy] and its layers): its art, slipped a little in a black
    sleeve, the sleeve's wear, and the lamp's light and glare on its film. `params` are the copy's own seeded lie. */
export function sleeveMaterial(art: Texture, landscape: boolean, params: SleeveParams) {
  return new ShaderMaterial({
    uniforms: {
      ...LAMP,
      uArt: { value: art },
      uGrain: { value: texture("/textures/sleeve-grain.png") },
      uEdge: { value: texture("/textures/sleeve-edge.png") },
      uScuffs: { value: texture("/textures/sleeve-scuffs.png") },
      uSpeckle: { value: texture("/textures/sleeve-speckle.png") },
      uLandscape: { value: landscape ? 1 : 0 },
      uWear: { value: params.wear },
      uWearAt: { value: new Vector2(...params.wearAt) },
      uRub: { value: new Vector3(...params.rub) },
      uRubSize: { value: new Vector2(...params.rubSize) },
      uBend: { value: new Vector2(params.bend, params.bendAngle) },
      uSlip: { value: new Vector3(...params.slip) },
      uCorners: { value: params.corners },
      uFold: { value: new Vector3(params.fold, params.foldAngle, params.fold > 0 ? 1 : 0) },
      uGlint: { value: params.glint },
      uDim: { value: 1 },
      uFocus: { value: 0 },
      uHasArt: { value: 0 },
    },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform sampler2D uArt, uGrain, uEdge, uScuffs, uSpeckle;
      uniform float uLandscape, uWear, uGlint, uDim, uFocus, uHasArt;
      uniform vec2 uWearAt, uRubSize, uBend;
      uniform vec3 uRub, uSlip, uFold;
      uniform vec4 uCorners;
      varying vec2 vUv;
      varying vec3 vWorld;
      varying vec2 vAxisX;
      const float W = ${SLEEVED.w.toFixed(3)}; // the sleeve's width, the unit every CSS length was in (--card)
      const vec3 SLEEVE = vec3(.085, .085, .097);
      const float HAZE = 1.;

      void main() {
        vec2 size = uLandscape > .5 ? vec2(${SLEEVED.h.toFixed(3)}, W) : vec2(W, ${SLEEVED.h.toFixed(3)});
        // On the sleeve, y down as in CSS, from its centre.
        vec2 q = vec2(vUv.x - .5, .5 - vUv.y) * size;
        // The lamp's direction from here, turned into the card's own axes (table-motion.ts --shadow-x/-y).
        vec2 axisY = vec2(-vAxisX.y, vAxisX.x);
        vec2 sw = (vWorld.xy - uLamp.xy) / uLamp.z;
        vec2 s = vec2(dot(sw, vAxisX), -dot(sw, axisY));
        float L = uLight;

        float sleeve = roundBox(q, size / 2., uCorners * W);
        float px = fwidth(q.x);
        float coverage = 1. - smoothstep(-px * .5, px * .5, sleeve);
        if (coverage < .01) discard;

        // The sleeve's back: never flat black, a faint grain of its own.
        vec2 tile = (vWorld.xy + uWearAt) / (120. * ${PX.toFixed(4)});
        vec4 grain = texture2D(uGrain, tile);
        vec3 c = over(SLEEVE, grain.rgb, grain.a);

        // The card in it, a snug fit with a little more room at the open top (on its side: the left), slipped off true.
        vec4 pad = uLandscape > .5 ? vec4(.008, .012, .016, .012) * W : vec4(.012, .016, .012, .008) * W; // right top left bottom
        vec2 cardHalf = (size - vec2(pad.x + pad.z, pad.y + pad.w)) / 2.;
        vec2 centre = vec2(pad.z - pad.x, pad.y - pad.w) / 2.;
        float r = radians(uSlip.z);
        vec2 cq = mat2(cos(r), sin(r), -sin(r), cos(r)) * (q - centre - uSlip.xy * cardHalf * 2.);
        float card = roundBox(cq, cardHalf, vec4(3.));
        // Its shadows on the sleeve's back, away from the lamp: a crisp contact line, a thin darkness all round, and a
        // soft spread (globals.css [data-copy] img box-shadow).
        float contact = roundBox(cq - s * vec2(.004, .005) * W, cardHalf, vec4(3.));
        c = over(c, vec3(0.), .75 * (1. - smoothstep(-px * .5, px * .5, contact)));
        c = over(c, vec3(0.), .5 * blurred(card - .001 * W, .006 * W));
        c = over(c, vec3(0.), (.35 + .25 * L) * blurred(roundBox(cq - s * vec2(.01, .012) * W, cardHalf, vec4(3.)), .016 * W));
        // The card: its print a little flatter and muted under the film (--haze), dimming just inside its edge on the
        // side away from the lamp where the film lifts off it.
        vec2 artUv = vec2(cq.x / (cardHalf.x * 2.) + .5, .5 - cq.y / (cardHalf.y * 2.));
        // Until its art is in: a plain card, its back's slate grey with a lighter border.
        vec3 art = uHasArt > .5 ? texture2D(uArt, artUv).rgb : mix(vec3(.2, .21, .26), vec3(.3, .31, .36), 1. - smoothstep(-2.2, -1.8, card));
        art = (art - .5) * (1. - .07 * HAZE) + .5;
        art = mix(vec3(dot(art, vec3(.2126, .7152, .0722))), art, 1. - .08 * HAZE);
        float inner = roundBox(cq + s * vec2(.008, .01) * W, cardHalf, vec4(3.));
        art = over(art, vec3(0.), (.3 + .2 * L) * (1. - blurred(inner, .014 * W)));
        c = mix(c, art, 1. - smoothstep(-px * .5, px * .5, card));

        // The sleeve's wear from handling: scuffs and an abrasion speckle in a rubbed patch, showing where the lamp
        // reflects (globals.css [data-copy]::before).
        float glareD = length(vWorld.xy - uGlare) / (.45 * uSpread);
        float lit = glareD < .6 ? 1. - .65 * glareD / .6 : max(.15, .35 - .2 * (glareD - .6) / .4);
        vec2 sq = q / size + .5;
        float rub = length((sq - uRub.xy) / uRubSize);
        float rubMask = rub < .45 ? mix(1., .5, rub / .45) : mix(.5, .06, clamp((rub - .45) / .55, 0., 1.));
        vec4 scuffs = texture2D(uScuffs, (q + uWearAt) / (W * (.9 + .6 * uWear)));
        vec4 speckle = texture2D(uSpeckle, (q + uWearAt.yx) / (120. * ${PX.toFixed(4)}));
        float wearA = uWear * (.12 + .5 * L) * lit * rubMask;
        c = over(c, scuffs.rgb, scuffs.a * wearA);
        c = over(c, speckle.rgb, speckle.a * wearA);

        // The light on its film, continuous across the table (globals.css [data-copy]::after), bottom layer first: a
        // bent-in corner, the film's milky veil, the card's bow, the lamp's glare streak, a sheen down from the top edge,
        // the falloff, and the lamp's reflection.
        vec2 foldDir = vec2(sin(radians(uFold.y)), -cos(radians(uFold.y)));
        float foldT = dot(q, foldDir) / (abs(size.x * foldDir.x) + abs(size.y * foldDir.y)) + .5;
        float foldAt = uFold.x;
        if (uFold.z > .5) {
          if (foldT < foldAt) c = over(c, vec3(1.), .06 + .16 * L);
          else if (foldT < foldAt + .007) c = over(c, vec3(0.), .35);
        }
        c = over(c, vec3(.946, .946, .958), HAZE * (.02 + .035 * L));
        vec2 bendDir = vec2(sin(radians(uBend.y)), -cos(radians(uBend.y)));
        float bt = dot(q, bendDir) / (abs(size.x * bendDir.x) + abs(size.y * bendDir.y)) + .5;
        c = over(c, vec3(1.), uBend.x * .07 * L * clamp(1. - bt / .45, 0., 1.));
        c = over(c, vec3(0.), uBend.x * .1 * clamp((bt - .55) / .45, 0., 1.));
        vec2 streak = (vWorld.xy - uGlare - vec2(uGlint, -.6 * uGlint) * W) / (vec2(.17, .42) * uSpread);
        float st = length(streak);
        c = over(c, vec3(1.), st < .45 ? mix(.15, .05, st / .45) * L : mix(.05, 0., clamp((st - .45) / .55, 0., 1.)) * L);
        float top = (q.y + size.y / 2.) / size.y;
        c = over(c, vec3(1.), top < .07 ? mix(.036 + .128 * L, .036, top / .07) : mix(.036, 0., clamp((top - .07) / .23, 0., 1.)));
        c = over(c, vec3(0.), falloff(vWorld.xy));
        float g = length(vWorld.xy - uGlare) / (.34 * uSpread);
        c = over(c, vec3(1.), g < .35 ? mix(.53, .175, g / .35) * L : mix(.175, 0., clamp((g - .35) / .65, 0., 1.)) * L);
        c = over(c, vec3(1.), radial(vWorld.xy, uGlare, .12 * uSpread, .3 * L));
        // The plastic's rims: the top and left catching the lamp, a hairline all round.
        float inside = -sleeve;
        c = over(c, vec3(1.), .06 * step(inside, px));
        c = over(c, vec3(1.), (.11 + .27 * L) * step(q.y + size.y / 2., px));
        c = over(c, vec3(1.), (.036 + .16 * L) * step(q.x + size.x / 2., px));
        // Its worn edge: rougher and a touch lighter, in stretches, caught more by the lamp ([data-sleeve-edge]).
        float rim = .04 * W;
        float edgeMap = texture2D(uEdge, (q + uWearAt.yx) / (260. * ${PX.toFixed(4)})).a;
        c = over(c, vec3(1.), .55 * blurred(inside - .12 * rim, .9 * rim) * edgeMap * uWear * (.35 + .65 * L));

        // Off the deck's filters: dimmed, as a card set aside. In focus (keyboard): a ring of the kit's focus colour.
        c *= uDim;
        c = mix(c, vec3(.98, .8, .35), uFocus * (1. - smoothstep(0., 1.2, inside)) );
        gl_FragColor = vec4(c, coverage);
      }
    `,
    transparent: false,
    alphaToCoverage: true,
  })
}

export type SleeveParams = {
  wear: number
  wearAt: [number, number]
  rub: [number, number, number]
  rubSize: [number, number]
  bend: number
  bendAngle: number
  slip: [number, number, number]
  corners: import("three").Vector4
  fold: number
  foldAngle: number
  glint: number
}

/** What a sleeved card casts on what's under it (globals.css [data-copy] box-shadow): its own dark edge, the tight gap
    where it lies, and its shadow away from the lamp, which softens, spreads and fades as the card lifts (`uLift`, mm). */
export function shadowMaterial(landscape: boolean, corners: import("three").Vector4) {
  return new ShaderMaterial({
    uniforms: { ...LAMP, uLandscape: { value: landscape ? 1 : 0 }, uLift: { value: 0 }, uCorners: { value: corners }, uOpacity: { value: 1 } },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform float uLandscape, uLift, uOpacity;
      uniform vec4 uCorners;
      varying vec2 vUv;
      varying vec3 vWorld;
      varying vec2 vAxisX;
      const float W = ${SLEEVED.w.toFixed(3)};
      const float MARGIN = ${SHADOW_MARGIN.toFixed(1)};
      void main() {
        vec2 size = uLandscape > .5 ? vec2(${SLEEVED.h.toFixed(3)}, W) : vec2(W, ${SLEEVED.h.toFixed(3)});
        vec2 q = vec2(vUv.x - .5, .5 - vUv.y) * (size + 2. * MARGIN);
        vec2 axisY = vec2(-vAxisX.y, vAxisX.x);
        vec2 sw = (vWorld.xy - uLamp.xy) / uLamp.z;
        vec2 s = vec2(dot(sw, vAxisX), -dot(sw, axisY));
        float L = uLight;
        float px = fwidth(q.x);
        float rest = 1. - smoothstep(0., 1.5, uLift);
        vec4 r = uCorners * W;
        float a = 0.;
        vec3 c = vec3(.003, .003, .004);
        // Its edge: the sleeve's thickness, a hard dark line on its left and near side.
        float edge = 1. - smoothstep(-px * .5, px * .5, roundBox(q - vec2(-.006, .008) * W, size / 2., r));
        a = max(a, edge * rest);
        // The gap under its edge, where little light gets in.
        a = max(a, (.35 + .15 * L) * blurred(roundBox(q - vec2(-.004, 0.) * W, size / 2., r) - .001 * W, .012 * W) * rest);
        // Its shadow, straight away from the lamp, longer, softer and fainter the higher it is.
        float lift = uLift;
        vec2 off = s * (.012 * W + lift * .55);
        float blur = .014 * W + lift * .6;
        float castA = (.14 + .21 * L) * blurred(roundBox(q - off, size / 2., r) + .3, blur) / (1. + lift * .04);
        a = a + castA * (1. - a);
        gl_FragColor = vec4(c, a * uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
  })
}
/** How far past the card its shadow can reach, mm: the shadow's quad is the card's plus this all round. */
export const SHADOW_MARGIN = 16

/** The playmat (globals.css [data-mat] and its layers): its colour with the ink laid on unevenly, the art printed edge
    to edge, the cloth showing through the print, the fibres catching the lamp, the lamp's light, and the stitched hem. */
export function matMaterial(art: Texture, artAspect: number) {
  return new ShaderMaterial({
    uniforms: {
      ...LAMP,
      uArtImg: { value: art },
      uAspect: { value: artAspect },
      uPrint: { value: texture("/textures/mat-print.png") },
      uCloth: { value: texture("/textures/mat-cloth.jpg") },
      uFibres: { value: texture("/textures/mat-fibres.jpg") },
      uWash: { value: texture("/textures/mat-wash.png", false) },
      uWaves: { value: texture("/textures/mat-waves.png", false) },
    },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform sampler2D uArtImg, uPrint, uCloth, uFibres, uWash, uWaves;
      uniform float uAspect;
      varying vec2 vUv;
      varying vec3 vWorld;
      const vec2 SIZE = vec2(${MAT.w}., ${MAT.h}.);
      const float W = ${SLEEVED.w.toFixed(3)};
      void main() {
        // From the mat's top left corner, y down, in mm; and as fractions of it.
        vec2 m = vec2(vUv.x, 1. - vUv.y) * SIZE;
        vec2 f = m / SIZE;
        float L = uLight;
        float px = fwidth(m.x);
        float corner = roundBox(m - SIZE / 2., SIZE / 2., vec4(.12 * W));
        float coverage = 1. - smoothstep(-px * .5, px * .5, corner);
        if (coverage < .01) discard;

        vec4 ink = texture2D(uPrint, m / (420. * ${PX.toFixed(4)}));
        vec3 c = over(vec3(.472, .461, .761), ink.rgb, ink.a);
        // The art: the app's character big and off to the right, over washes of colour; a little softer on cloth.
        vec3 a = c;
        vec2 e1 = (f - vec2(.78, .45)) / vec2(.55, .75);
        a = over(a, vec3(.295, .209, .527), .6 * clamp(1. - length(e1) / .72, 0., 1.));
        a = over(a, vec3(.284, .716, .762), .45 * clamp(1. - length((f - vec2(.12, .88)) / vec2(.45, .6)), 0., 1.));
        a = over(a, vec3(.865, .557, .732), .3 * clamp(1. - length((f - vec2(.42, .08)) / vec2(.4, .5)), 0., 1.));
        float artH = 1.05 * SIZE.y;
        float artW = artH * uAspect;
        vec2 artAt = vec2((SIZE.x - artW) * .92, (SIZE.y - artH) * .45);
        vec2 au = (m - artAt) / vec2(artW, artH);
        if (au.x >= 0. && au.x <= 1. && au.y >= 0. && au.y <= 1.) {
          vec4 img = texture2D(uArtImg, vec2(au.x, 1. - au.y));
          a = over(a, img.rgb, img.a);
        }
        a = (mix(vec3(dot(a, vec3(.2126, .7152, .0722))), a, 1.05) - .5) * .94 + .5;
        c = a;
        // The cloth it's printed on, and the waves a rolled-up mat keeps, laid on in soft light.
        vec2 clothUv = m / 265.;
        vec3 cloth = softLight(softLight(texture2D(uWaves, vec2(f.x, 1. - f.y)).rgb, texture2D(uWash, vec2(f.x, 1. - f.y)).rgb), texture2D(uCloth, clothUv).rgb);
        c = softLight(c, cloth);
        c = mix(c, screen(c, texture2D(uFibres, clothUv).rgb), .16);
        // The lamp: a broad soft brightening near it, never a sheen, and the falloff the cards share.
        c = over(c, vec3(1.), radial(vWorld.xy, uLamp.xy, .6 * uSpread, .1 * L));
        c = over(c, vec3(0.), falloff(vWorld.xy));
        // The stitched hem round the edge, its thread catching the light from the lamp's side; the cloth just inside
        // it shaded where the thread stands up.
        float hem = .05 * W;
        float inside = -corner;
        c = over(c, vec3(0.), .32 * blurred(hem * 1.05 - inside, .05 * W) * step(hem, inside));
        if (inside < hem) {
          float t = clamp(dot(f, vec2(.5)), 0., 1.);
          vec3 thread = t < .55 ? mix(vec3(.176, .177, .203), vec3(.05, .05, .065), t / .55) : mix(vec3(.05, .05, .065), vec3(.022, .022, .03), (t - .55) / .45);
          float twist = step(fract(dot(m, vec2(.17, .985)) / (1.8 * ${PX.toFixed(4)})), .33);
          thread = over(thread, vec3(1.), .09 * twist);
          c = over(thread, vec3(0.), falloff(vWorld.xy) * .6);
        }
        gl_FragColor = vec4(c, coverage);
      }
    `,
    alphaToCoverage: true,
  })
}

/** The table: a worn wooden one, scanned (Poly Haven's "wood_table_worn", CC0, 55 cm square), lit by the same lamp,
    matte and scuffed with use, its grain shown up by the lamp's raking light, a faint dull sheen where it's polished. */
export function woodMaterial() {
  return new ShaderMaterial({
    uniforms: {
      ...LAMP,
      uWood: { value: texture("/textures/wood.jpg") },
      uNormal: { value: texture("/textures/wood-normal.jpg") },
      uRough: { value: texture("/textures/wood-rough.jpg") },
    },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform sampler2D uWood, uNormal, uRough;
      varying vec3 vWorld;
      void main() {
        // The scan repeats seamlessly every 55 cm; turned a few degrees off the table's edge, its repeat never lines up
        // with anything on it.
        vec2 p = vWorld.xy + vec2(91., 37.);
        vec2 uv = mat2(.9986, .0523, -.0523, .9986) * p / 550.;
        vec3 wood = texture2D(uWood, uv).rgb;
        vec3 n = normalize(texture2D(uNormal, uv).rgb * 2. - 1.);
        float rough = texture2D(uRough, uv).r;
        vec3 toLamp = normalize(uLamp - vWorld);
        // Raking light picks out the grain and the scratches; the scan already holds the wood's own shading.
        float lambert = clamp(dot(n, toLamp) / max(toLamp.z, .3), .6, 1.25);
        vec3 c = wood * mix(1., lambert, .55);
        // A dull sheen where the wood is worn smooth, broad and faint: it's oiled wood, not lacquer.
        vec3 view = normalize(vec3(0., -.35, 1.));
        float spec = pow(max(dot(n, normalize(toLamp + view)), 0.), 18.) * (1. - rough) * .14;
        c += spec * uLight;
        c = over(c, vec3(1.), radial(vWorld.xy, uLamp.xy, .7 * uSpread, .06 * uLight));
        c = over(c, vec3(0.), falloff(vWorld.xy) * 1.15);
        gl_FragColor = vec4(c, 1.);
      }
    `,
  })
}

/** What the mat casts on the table: its rubber base showing a few mm on the near side, and its soft shadow. */
export function matShadowMaterial() {
  return new ShaderMaterial({
    uniforms: { ...LAMP },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      ${COMMON}
      varying vec2 vUv;
      const vec2 SIZE = vec2(${MAT.w}., ${MAT.h}.);
      const float W = ${SLEEVED.w.toFixed(3)};
      const float M = 30.;
      void main() {
        vec2 q = (vec2(vUv.x, 1. - vUv.y) - .5) * (SIZE + 2. * M);
        float px = fwidth(q.x);
        float base = roundBox(q - vec2(0., .028 * W), SIZE / 2., vec4(.12 * W));
        float a = 1. - smoothstep(-px * .5, px * .5, base);
        vec3 c = vec3(.013, .013, .016);
        float soft = .55 * blurred(roundBox(q - vec2(0., .05 * W), SIZE / 2., vec4(.12 * W)), .1 * W);
        gl_FragColor = vec4(c, a + soft * (1. - a));
      }
    `,
    transparent: true,
    depthWrite: false,
  })
}

/** A pile's sides: the sleeves' black edges stacked, a fine line each, the edges facing the lamp catching a little of it. */
export function pileMaterial() {
  return new ShaderMaterial({
    uniforms: { ...LAMP, uCards: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vZ;
      void main() {
        vUv = uv;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vZ = position.z;
        vec4 w = modelMatrix * vec4(position, 1.);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform float uCards;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vZ;
      void main() {
        float line = fract(vZ / ${THICK});
        vec3 c = vec3(.05, .05, .06) + vec3(.07) * smoothstep(.55, .8, line) * (1. - smoothstep(.8, 1., line));
        vec3 toLamp = normalize(uLamp - vWorld);
        c *= .5 + .9 * max(dot(normalize(vNormal), toLamp), 0.);
        c = over(c, vec3(0.), falloff(vWorld.xy));
        gl_FragColor = vec4(c, 1.);
      }
    `,
  })
}
