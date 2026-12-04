// Writes public/textures/mat-cloth.jpg and mat-fibres.jpg: the playmat's cloth surface from a real scan, lit the way
// the table's lamp lights it. Run `node scripts/mat-cloth.mjs` to make them again (needs Chrome, as scripts/textures.mjs
// does, and the network; behind a TLS-inspecting proxy, NODE_OPTIONS=--use-system-ca).
//
// The scan is Poly Haven's "Scuba Suede" (CC0, https://polyhaven.com/a/scuba_suede): a neoprene with a soft, matte face,
// which is what a mat's top is, 26.5 cm square. From its maps:
// - mat-cloth.jpg, the cloth's relief: its normal map says which way every fibre faces, so lit from the lamp's side
//   (top left, high up) each comes out a little lighter or darker; its occlusion map shades the gaps between fibres; its
//   colour adds the cloth's mottle. Grey around the middle, so laid over the print with soft light it adds the cloth and
//   nothing else.
// - mat-fibres.jpg, the fibre tips: from its height map, the highest fibres, poking through the ink and catching the
//   lamp as a fine pale speckle over the print, as on any printed cloth. Black where there's none, for a screen blend;
//   half the size, as a speckle needs no more and it's softer for it.
import { execFileSync } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const chrome = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
const SCAN = "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/scuba_suede/scuba_suede"
const MAPS = ["nor_gl", "diff", "ao", "disp"]
const SIZE = 1024
const work = mkdtempSync(join(tmpdir(), "mat-cloth-"))
for (const map of MAPS) {
  const response = await fetch(`${SCAN}_${map}_1k.jpg`)
  if (!response.ok) throw new Error(`Couldn't download the ${map} map: ${response.status}`)
  writeFileSync(join(work, `${map}.jpg`), Buffer.from(await response.arrayBuffer()))
}

// The lamp: up and to the left of the mat, high above it (a unit vector; the scan's normals point up out of the cloth).
const LIGHT = [-0.45, 0.4, 0.8]
// How strongly each part shows: the relief lit by the lamp, the occlusion between fibres, the colour's mottle.
const [RELIEF, DEPTH, MOTTLE] = [1.5, 0.55, 0.6]
const page = `<style>html,body{margin:0}</style>
<script>
const load = (src) => new Promise((r) => { const img = new Image(); img.onload = () => r(img); img.src = src })
const read = (img) => { const c = new OffscreenCanvas(${SIZE}, ${SIZE}).getContext("2d"); c.drawImage(img, 0, 0, ${SIZE}, ${SIZE}); return c.getImageData(0, 0, ${SIZE}, ${SIZE}).data }
const meanOf = (d) => { let m = 0; for (let i = 0; i < d.length; i += 4) m += d[i]; return m / (d.length / 4) }
const jpeg = (data, size = ${SIZE}) => { const full = new OffscreenCanvas(${SIZE}, ${SIZE}); full.getContext("2d").putImageData(data, 0, 0); const c = document.createElement("canvas"); c.width = c.height = size; c.getContext("2d").drawImage(full, 0, 0, size, size); return c.toDataURL("image/jpeg", 0.82) }
Promise.all(${JSON.stringify(MAPS)}.map((m) => load(m + ".jpg"))).then((images) => {
  const [n, d, ao, h] = images.map(read)
  const [lx, ly, lz] = ${JSON.stringify(LIGHT)}, len = Math.hypot(lx, ly, lz), flat = lz / len
  const [dMean, aoMean, hMean] = [meanOf(d), meanOf(ao), meanOf(h)]
  let hVar = 0
  for (let i = 0; i < h.length; i += 4) hVar += (h[i] - hMean) ** 2
  const hStd = Math.sqrt(hVar / (h.length / 4))
  const cloth = new ImageData(${SIZE}, ${SIZE}), fibres = new ImageData(${SIZE}, ${SIZE})
  for (let i = 0; i < n.length; i += 4) {
    const x = n[i] / 127.5 - 1, y = n[i + 1] / 127.5 - 1, z = n[i + 2] / 127.5 - 1
    const lit = (x * lx + y * ly + z * lz) / (Math.hypot(x, y, z) * len) / flat - 1
    const g = 128 + 255 * (${RELIEF} * lit + ${DEPTH} * (ao[i] - aoMean) / 255 + ${MOTTLE} * (d[i] - dMean) / 255)
    cloth.data[i] = cloth.data[i + 1] = cloth.data[i + 2] = Math.max(0, Math.min(255, g))
    // The tips: fibres standing well above the rest, brighter still where they face the lamp.
    const tip = Math.max(0, Math.min(1, (h[i] - hMean - 1.1 * hStd) / (1.6 * hStd))) * Math.max(0, 1 + 2 * lit)
    fibres.data[i] = fibres.data[i + 1] = fibres.data[i + 2] = Math.min(255, 255 * tip)
    cloth.data[i + 3] = fibres.data[i + 3] = 255
  }
  // Noise barely compresses as a PNG; as a JPEG it's a fraction of the size and looks the same.
  document.body.insertAdjacentHTML("beforeend", "<pre id=cloth>" + jpeg(cloth) + "</pre><pre id=fibres>" + jpeg(fibres, ${SIZE / 2}) + "</pre>")
})
</script>`
writeFileSync(join(work, "bake.html"), page)
const dom = execFileSync(chrome, [
  "--headless=new", "--disable-gpu", "--allow-file-access-from-files", "--virtual-time-budget=5000", "--dump-dom",
  `file://${join(work, "bake.html")}`,
], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 })
for (const name of ["cloth", "fibres"]) {
  const data = dom.match(new RegExp(`<pre id="${name}">data:image/jpeg;base64,([^<]+)</pre>`))
  if (!data) throw new Error(`Chrome didn't bake the ${name}`)
  writeFileSync(resolve(`public/textures/mat-${name}.jpg`), Buffer.from(data[1], "base64"))
  console.log(`public/textures/mat-${name}.jpg`)
}
