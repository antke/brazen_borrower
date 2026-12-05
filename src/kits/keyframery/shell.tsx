"use client"

import { SignInButton, SignOutButton } from "@clerk/nextjs"
import { LogInIcon, LogOutIcon, Moon, PencilIcon, Sun } from "lucide-react"
import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useState, type ReactNode } from "react"
import { labels } from "@/core/labels"
import { onNotice } from "@/core/notices"
import { useSession } from "@/core/people"
import { toggleTheme } from "@/core/theme"
import mark from "@/images/borrower_mark.png"
import { Button } from "@/kits/keyframery/ui/button"
import { Input } from "@/kits/keyframery/ui/input"
import { Tip } from "./fields"
import { ToastRegion, toast } from "@/kits/keyframery/ui/toast"

const links = [
  { href: "/", label: "Loans" },
  { href: "/shared", label: "Shared collection", short: "Shared" },
  { href: "/decks", label: "Decks" },
  { href: "/me", label: "Me" },
]

/** Sends the visitor to Clerk's sign-in page and back. */
export function SignIn({ label = labels.signIn }: { label?: string }) {
  return (
    <SignInButton>
      <Button variant="primary">
        <LogInIcon aria-hidden="true" />
        {label}
      </Button>
    </SignInButton>
  )
}

/** Flips light and dark. Both icons render and CSS shows the one for the current theme, so the server render never guesses. */
function ThemeToggle() {
  return (
    <Button variant="ghost" size="icon" aria-label={labels.toggleTheme} onClick={toggleTheme}>
      <Sun className="dark:hidden" />
      <Moon className="hidden dark:block" />
    </Button>
  )
}

function Account() {
  const session = useSession()
  if (session.loading) return <ThemeToggle />
  if (!session.signedIn)
    return (
      <div className="flex items-center gap-1">
        <ThemeToggle />
        <SignIn />
      </div>
    )
  return (
    <div className="flex items-center gap-3">
      <span className="hidden text-sm sm:inline">{session.me?.name}</span>
      <ThemeToggle />
      <SignOutButton>
        <Button variant="ghost">
          <LogOutIcon aria-hidden="true" />
          {labels.signOut}
        </Button>
      </SignOutButton>
    </div>
  )
}

export function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  // The deck builder lays two grids of cards side by side, so its pages take the whole window: the one exception to the centred column.
  const width = pathname.startsWith("/decks/") ? "max-w-none" : "max-w-5xl"
  // What the member just did (core/notices), said back as a toast.
  useEffect(() => onNotice(({ title, description }) => void toast.success(title, { description })), [])
  return (
    // The app is one window tall: the header stays put and the page below shares what's left (see globals.css).
    <div className="flex h-dvh flex-col">
      <ToastRegion />
      <header className="shrink-0 border-b">
        {/* Phones put the nav on its own row under the name and account: a full-width segmented control,
            four equal segments in one track, so it reads as navigation rather than stray links. */}
        <div className={`mx-auto grid w-full ${width} grid-cols-[1fr_auto] items-center gap-x-4 gap-y-3 px-4 py-2.5 sm:grid-cols-[1fr_auto_1fr]`}>
          <span className="col-start-1 row-start-1 flex items-center gap-2.5">
            <Image src={mark} alt="" width={40} height={40} priority className="-my-1.5 size-10" />
            <span className="font-display text-lg leading-none">Brazen Borrower</span>
          </span>
          <nav
            aria-label="Main"
            className="col-span-2 col-start-1 row-start-2 grid grid-cols-4 gap-1 rounded-xl border p-1 sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:flex sm:rounded-none sm:border-0 sm:p-0"
          >
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                aria-current={pathname === link.href || pathname.startsWith(link.href + "/") ? "page" : undefined}
                className="rounded-lg px-3 py-1.5 text-center text-sm whitespace-nowrap text-muted-foreground transition-colors ease-house hover:bg-accent hover:text-foreground aria-[current=page]:bg-accent aria-[current=page]:text-foreground"
              >
                {link.short ? (
                  <>
                    <span className="sm:hidden">{link.short}</span>
                    <span className="hidden sm:inline">{link.label}</span>
                  </>
                ) : (
                  link.label
                )}
              </Link>
            ))}
          </nav>
          <div className="col-start-2 row-start-1 justify-self-end sm:col-start-3">
            <Account />
          </div>
        </div>
      </header>
      <main className={`mx-auto grid min-h-0 w-full ${width} flex-1 grid-cols-[minmax(0,1fr)] content-start gap-6 overflow-y-auto px-4 py-8`}>{children}</main>
    </div>
  )
}

/** The page's title and its actions. With `rename`, a pencil beside the title turns it into a box to type a new name
    in (empty shows the title as a hint); Enter, Escape or leaving the box puts the title back. */
export function PageHeader({
  title,
  actions,
  rename,
}: {
  title: string
  actions?: ReactNode
  rename?: { label: string; value: string; onChange: (value: string) => void }
}) {
  const [renaming, setRenaming] = useState(false)
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      {renaming && rename ? (
        <Input
          autoFocus
          aria-label={rename.label}
          value={rename.value}
          placeholder={title}
          onValueChange={rename.onChange}
          onBlur={() => setRenaming(false)}
          onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && setRenaming(false)}
          className="max-w-sm"
        />
      ) : (
        <div className="flex min-w-0 items-center gap-2">
          <h1 data-slot="page-title" className="text-3xl leading-tight text-balance sm:text-4xl">
            {title}
          </h1>
          {rename && (
            <Tip label={rename.label}>
              <Button variant="ghost" size="icon" aria-label={rename.label} onClick={() => setRenaming(true)}>
                <PencilIcon aria-hidden="true" />
              </Button>
            </Tip>
          )}
        </div>
      )}
      {actions}
    </div>
  )
}

/** A page's main actions: on a phone they float in the bottom right corner, under the thumb, wherever the page is
    scrolled; from lg up they sit where they're put (a PageHeader's actions). Pair with FloatingActionsRoom at the
    page's end, so the last of the page can scroll out from under them. */
export function FloatingActions({ children }: { children: ReactNode }) {
  return <div className="flex gap-2 max-lg:fixed max-lg:right-4 max-lg:bottom-[max(1rem,env(safe-area-inset-bottom))] max-lg:z-40">{children}</div>
}

export function FloatingActionsRoom() {
  return <div aria-hidden="true" className="h-10 lg:hidden" />
}
