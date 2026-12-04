// Renders the table view's textures, scripts/textures/*.svg, to public/textures/*.png; the CSS draws them at their SVG
// size. The fine ones at twice that, so they stay fine on high-density screens; broad, soft ones gain nothing from it
// and noise barely compresses, so they stay 1×. Run `node scripts/textures.mjs` after changing one.
//
// Why PNGs: as CSS backgrounds Chrome redraws SVGs (their noise filters, the scuffs' hundreds of strokes) every time a
// card is painted, which made every filter and resize on the table stutter; a PNG is drawn once and only copied.
// Needs Chrome to draw them: CHROME, or the usual install on a Mac.
import { execFileSync } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const chrome = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
const sources = resolve("scripts/textures")
const SHARP = ["sleeve-grain", "sleeve-speckle", "sleeve-scuffs", "lens-grain"]
const work = mkdtempSync(join(tmpdir(), "textures-"))
for (const file of readdirSync(sources).filter((f) => f.endsWith(".svg"))) {
  const svg = readFileSync(join(sources, file), "utf8")
  const [width, height] = ["width", "height"].map((side) => Number(svg.match(new RegExp(`${side}=['"](\\d+)`))[1]))
  const page = join(work, `${file}.html`)
  writeFileSync(page, `<style>html,body{margin:0;background:transparent}</style><img src="file://${join(sources, file)}" width="${width}" height="${height}">`)
  const name = file.replace(/\.svg$/, "")
  const scale = SHARP.includes(name) ? 2 : 1
  const out = resolve("public/textures", `${name}.png`)
  execFileSync(chrome, [
    "--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files",
    "--default-background-color=00000000", `--force-device-scale-factor=${scale}`, `--window-size=${width},${height}`,
    "--virtual-time-budget=2000", `--screenshot=${out}`, `file://${page}`,
  ], { stdio: "ignore" })
  console.log(`public/textures/${name}.png: ${width * scale} × ${height * scale}`)
}
