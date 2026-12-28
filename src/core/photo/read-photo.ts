/** The most copies of a card there can be, by card code, and of any card not listed. */
export type Limits = Record<string, number> & { other: number }
export type PhotoCard = { code: string; name: string; quantity: number }
/** Without a photo, just gets the reader ready: downloads what isn't kept yet. */
export type ScanRequest = { photo?: Blob; limits: Limits }
export type ScanReply =
  | { step: "loading" | "reading" }
  | { step: "done"; cards: PhotoCard[] }
  | { step: "failed"; message: string }

type OnStep = (step: "loading" | "reading") => void

/** Finds the cards on a photo of a deck, and how many copies of each. `onStep` hears what it's doing; aborting
    `signal` stops it. */
export const readPhoto = (photo: Blob, limits: Limits, onStep: OnStep, signal: AbortSignal) => scan({ photo, limits }, onStep, signal)

/** Downloads the card reader, for the photos to come. */
export const downloadReader = (signal: AbortSignal) => scan({ limits: { other: 0 } }, () => {}, signal)

function scan(request: ScanRequest, onStep: OnStep, signal: AbortSignal) {
  // A worker per photo: ending it gives back the few hundred megabytes the recognizer takes, which phones need.
  const worker = new Worker(new URL("./scan.worker.ts", import.meta.url), { type: "module" })
  return new Promise<PhotoCard[]>((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason))
    worker.onerror = () => reject(new Error("The card reader couldn't start"))
    worker.onmessage = ({ data }: MessageEvent<ScanReply>) => {
      if (data.step === "done") resolve(data.cards)
      else if (data.step === "failed") reject(new Error(data.message))
      else onStep(data.step)
    }
    worker.postMessage(request)
  }).finally(() => worker.terminate())
}
