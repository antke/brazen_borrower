import { Suspense } from "react"
import { DeskPage } from "@/kits/keyframery/desk/desk-page"

// The id ("new" for a new deck) is only known per request, so it's read inside Suspense (cacheComponents).
export const instant = false

async function Desk({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <DeskPage id={id} />
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense>
      <Desk params={params} />
    </Suspense>
  )
}
