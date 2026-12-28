/** Reads the cards on a photo, off the page's own thread: naming a deck takes seconds. The photo stays on the device;
    only the recognizer's files are downloaded. One photo per worker. */
import { analyzeFrame, analysisSize, loadRelease, loadSpatial } from "@tabletopcv/core"
import { countCopies, type SeenCard } from "./count"
import type { ScanReply, ScanRequest } from "./read-photo"

// shortcut: TabletopCV's own demo files, pinned to one revision and checked by hash; copy them to our own storage if
// that page goes away or a new set is missing from it.
const FILES = "https://huggingface.co/ryangdev/tabletopcv-demo-v020/resolve/12628bdd2afaabbb43f75ffc53c80ad9a2af3928"

/** Fetches a recognizer file once: about 39 MB in all (its runtime, from our own server, is 7 more), and the host tells
    browsers not to keep them. */
async function fetchKept(input: RequestInfo | URL, init?: RequestInit) {
  // Storage can be off or full: then it's just a download.
  const kept = await caches.open("card-recognizer").catch(() => undefined)
  const url = input instanceof Request ? input.url : String(input)
  const hit = await kept?.match(url)
  if (hit) return hit
  const response = await fetch(input, init)
  if (response.ok) await kept?.put(url, response.clone()).catch(() => undefined)
  return response
}

async function pixels(photo: Blob) {
  const picture = await createImageBitmap(photo, { imageOrientation: "from-image" }).catch(() => {
    throw new Error("This photo can't be opened. Try a JPEG or PNG.")
  })
  const { width, height } = analysisSize(picture.width, picture.height)
  const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })
  if (!context) throw new Error("This browser can't read photos")
  context.drawImage(picture, 0, 0, width, height)
  picture.close()
  return context.getImageData(0, 0, width, height)
}

const reply = (message: ScanReply) => self.postMessage(message)

self.onmessage = async ({ data: { photo, limits } }: MessageEvent<ScanRequest>) => {
  try {
    // Browsers only offer the hashing that checks the recognizer's files on https and localhost.
    if (!isSecureContext) throw new Error("Photos can only be read over a secure connection. Open this page with https.")
    const frame = await pixels(photo)
    reply({ step: "loading" })
    const recognizer = await loadRelease(`${FILES}/riftbound-release.json`, { deps: { fetchFn: fetchKept } })
    const { stage } = await loadSpatial(recognizer, `${FILES}/riftbound-spatial.json`, { lazy: false, fetchFn: fetchKept })
    recognizer.pipeline.setSpatial(stage)
    reply({ step: "reading" })
    const { boxes } = await analyzeFrame(recognizer, frame, undefined, { tracks: false })
    const seen = boxes.flatMap(({ face, quad, score }): SeenCard[] =>
      face?.cardId && quad ? [{ id: face.cardId, score, similarity: face.similarity, quad: quad as unknown as SeenCard["quad"] }] : []
    )
    const counts = countCopies(frame, seen, (id) => limits[id] ?? limits.other)
    reply({ step: "done", cards: [...counts].map(([code, quantity]) => ({ code, name: recognizer.names.get(code) ?? code, quantity })) })
  } catch (e) {
    reply({ step: "failed", message: e instanceof Error ? e.message : String(e) })
  }
}
