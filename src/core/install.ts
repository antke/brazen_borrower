import { useSyncExternalStore } from "react"

/** Chrome's install event (not in the DOM types): prompt() shows the browser's own install dialog, once. */
type InstallEvent = Event & { prompt: () => Promise<unknown> }

let deferred: InstallEvent | null = null
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((l) => l())

// Caught as soon as this module loads, before the menu that offers it mounts. Holding it back also stops Chrome's own
// install bar: installing is only ever the member's own pick.
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault()
    deferred = e as InstallEvent
    changed()
  })
  window.addEventListener("appinstalled", () => {
    deferred = null
    changed()
  })
}

/** How this browser installs the app: "prompt" (Android's Chrome, through the browser's dialog), "ios" (by hand, Share
    then Add to Home Screen; Safari has no install API), or null (already installed, or a browser that can't). */
function mode(): "prompt" | "ios" | null {
  if (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone) return null
  if (deferred) return "prompt"
  // iPads ask for the desktop site, so they say Macintosh; a touch screen gives them away.
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) return "ios"
  return null
}

export function useInstall() {
  const how = useSyncExternalStore(
    (onChange) => (listeners.add(onChange), () => void listeners.delete(onChange)),
    mode,
    () => null
  )
  return {
    how,
    /** Shows the browser's install dialog ("prompt" only). */
    prompt: () => {
      void deferred?.prompt()
      // The event is spent once shown, accepted or not.
      deferred = null
      changed()
    },
  }
}
