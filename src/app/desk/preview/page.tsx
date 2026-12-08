import { notFound } from "next/navigation"
import { DeskPreview } from "./preview"

// shortcut: a dev-only desk with a sample deck from the catalogue, for screenshots without signing in; delete with the spike.
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound()
  return <DeskPreview />
}
