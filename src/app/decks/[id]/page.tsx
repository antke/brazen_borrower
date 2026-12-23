import { Suspense } from "react"
import { DeckBuilderPage } from "@/kits/keyframery/decks"

// The id ("new" for a new deck) is only known per request, so it's read inside Suspense (cacheComponents),
// and the page renders per request: the shell reads the URL, which a prerendered shell can't know.
export const instant = false

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ tournament?: string | string[] }> }

async function Builder({ params, searchParams }: Props) {
  const [{ id }, { tournament }] = await Promise.all([params, searchParams])
  return <DeckBuilderPage id={id} tournament={typeof tournament === "string" ? tournament : undefined} />
}

export default function Page(props: Props) {
  return (
    <Suspense>
      <Builder {...props} />
    </Suspense>
  )
}
