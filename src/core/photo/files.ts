// shortcut: TabletopCV's own demo files, pinned to one revision and checked by hash; copy them to our own storage if
// that page goes away or a new set is missing from it.
export const FILES = "https://huggingface.co/ryangdev/tabletopcv-demo-v020/resolve/12628bdd2afaabbb43f75ffc53c80ad9a2af3928"
/** The browser storage the card reader's files are kept in. */
export const KEPT = "card-recognizer"

const BIG = ["detector.onnx", "recognizer.onnx", "riftbound-bank.bin", "riftbound-spatial.bin"]

/** Whether reading a photo needs no big download first. */
export async function readerReady() {
  // Over plain http there's no storage, but the reader can't run either: let it say so.
  if (!("caches" in globalThis)) return true
  const kept = await caches.open(KEPT).then((c) => c.keys()).catch(() => [])
  const urls = new Set(kept.map((request) => request.url))
  return BIG.every((file) => urls.has(`${FILES}/${file}`))
}
