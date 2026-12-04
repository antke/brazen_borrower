import { Suspense } from "react"
import { DecksPage } from "@/kits/keyframery/decks"

// The page reads its tab and open deck from the URL, which only the browser knows on a prerendered page.
export default function Page() {
  return (
    <Suspense>
      <DecksPage />
    </Suspense>
  )
}
