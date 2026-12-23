"use client"

import { SignInButton, SignOutButton, useClerk } from "@clerk/nextjs"
import { TrophyIcon, LibraryIcon, CircleUserIcon, DownloadIcon, LogInIcon, LogOutIcon, Moon, PencilIcon, PlusIcon, ShareIcon, SquarePlusIcon, Sun } from "lucide-react"
import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useState, type ReactNode } from "react"
import { useInstall } from "@/core/install"
import { labels } from "@/core/labels"
import { onNotice } from "@/core/notices"
import { useSession } from "@/core/people"
import { toggleTheme } from "@/core/theme"
import mark from "@/images/borrower_mark.png"
import { Button } from "@/kits/keyframery/ui/button"
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/kits/keyframery/ui/dialog"
import { Input } from "@/kits/keyframery/ui/input"
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/kits/keyframery/ui/item"
import { Menu, MenuContent, MenuGroup, MenuGroupLabel, MenuItem, MenuTrigger } from "@/kits/keyframery/ui/menu"
import { Tip } from "./fields"
import { ToastRegion, toast } from "@/kits/keyframery/ui/toast"

const links = [
  { href: "/", label: "Loans" },
  { href: "/shared", label: "Shared collection", compact: LibraryIcon },
  { href: "/decks", label: "Decks" },
  { href: "/decks/tournaments", label: labels.tournaments, compact: TrophyIcon, member: true },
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
  const { signedIn } = useSession()
  const visible = links.filter(link => !link.member || signedIn)
  const current = visible.findLast(link => pathname === link.href || pathname.startsWith(link.href + "/"))
  const width = pathname.startsWith("/decks/") ? "max-w-none" : "max-w-5xl"
  // What the member just did (core/notices), said back as a toast.
  useEffect(() => onNotice(({ title, description }) => void toast.success(title, { description })), [])
  return (
    // The app is one window tall: the header stays put and the page below shares what's left (see globals.css).
    <div className="flex h-dvh flex-col">
      <ToastRegion />
      <header className="shrink-0 border-b">
        <div className={`mx-auto grid w-full ${width} grid-cols-[minmax(0,1fr)_auto] min-[430px]:grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-2 sm:grid-cols-[1fr_auto_1fr] sm:gap-x-4 sm:py-2.5`}>
          <span className="hidden items-center gap-2.5 min-[430px]:flex">
            <Image src={mark} alt="" width={40} height={40} priority className="-my-1.5 size-8 sm:size-10" />
            <span className="font-display text-lg leading-none max-xl:sr-only">Brazen Borrower</span>
          </span>
          <nav aria-label="Main" data-main-nav="" className="flex items-center justify-between gap-1 overflow-x-auto sm:overflow-visible">
            {visible.map(link => (
              <Button
                key={link.href}
                render={<Link href={link.href} />}
                variant={current === link ? "primary" : "ghost"}
                aria-current={current === link ? "page" : undefined}
                aria-label={link.label}
                title={link.label}
              >
                {link.compact && <span className="sm:hidden"><link.compact aria-hidden="true" /></span>}
                <span className={link.compact ? "max-sm:sr-only" : undefined}>{link.label}</span>
              </Button>
            ))}
          </nav>
          <div className="justify-self-end">
            <div className="lg:pointer-fine:hidden">
              <AccountMenu />
            </div>
            <div className="hidden lg:pointer-fine:block">
              <Account />
            </div>
          </div>
        </div>
      </header>
      <main className={`mx-auto grid min-h-0 w-full ${width} flex-1 grid-cols-[minmax(0,1fr)] content-start gap-6 overflow-y-auto px-4 py-8`}>{children}</main>
    </div>
  )
}

/** Installing by hand on an iPhone, each step with the icon to look for. Safari's layouts differ: some keep Share behind
    a menu button, and an app's built-in browser may not offer Add to Home Screen at all. */
const iosSteps = [
  { icon: ShareIcon, title: "Tap Share", about: "No Share button? Tap the menu button beside the address first." },
  { icon: SquarePlusIcon, title: "Tap Add to Home Screen", about: "Scroll down to find it. Not there? Open this page in Safari and try again." },
  { icon: PlusIcon, title: "Tap Add", about: "If you see Open as Web App, leave it on." },
]

/** A phone's or tablet's account key: the member's name, the theme, installing the app and signing in or out, in a menu (a sheet
    from the bottom), so the header keeps to one row. Installing is tucked in here, never pressed on anyone: it shows
    only where the browser can install and the app isn't installed yet. */
function AccountMenu() {
  const session = useSession()
  const clerk = useClerk()
  const install = useInstall()
  // An iPhone can't be asked to install: the dialog says how, by hand.
  const [howToInstall, setHowToInstall] = useState(false)
  return (
    <>
    <Menu>
      <MenuTrigger render={<Button variant="ghost" size="icon" aria-label={labels.account} />}>
        <CircleUserIcon aria-hidden="true" />
      </MenuTrigger>
      <MenuContent align="end">
        {session.signedIn && (
          <MenuGroup>
            <MenuGroupLabel>{session.me?.name}</MenuGroupLabel>
          </MenuGroup>
        )}
        <MenuItem onSelect={toggleTheme}>
          <Sun aria-hidden="true" className="dark:hidden" />
          <Moon aria-hidden="true" className="hidden dark:block" />
          {labels.toggleTheme}
        </MenuItem>
        {install.how && (
          <MenuItem onSelect={install.how === "prompt" ? install.prompt : () => setHowToInstall(true)}>
            <DownloadIcon aria-hidden="true" />
            {labels.installApp}
          </MenuItem>
        )}
        {session.signedIn ? (
          <MenuItem onSelect={() => void clerk.signOut()}>
            <LogOutIcon aria-hidden="true" />
            {labels.signOut}
          </MenuItem>
        ) : (
          <MenuItem onSelect={() => void clerk.redirectToSignIn()}>
            <LogInIcon aria-hidden="true" />
            {labels.signIn}
          </MenuItem>
        )}
      </MenuContent>
    </Menu>
    <Dialog open={howToInstall} onOpenChange={setHowToInstall}>
      <DialogBackdrop />
      <DialogContent>
        <DialogClose variant="icon" />
        <div className="flex flex-col gap-6">
          <DialogHeader>
            <DialogTitle>{labels.installApp}</DialogTitle>
            <DialogDescription>
              Add Brazen Borrower to your Home Screen, and it opens from its own icon like any other app.
            </DialogDescription>
          </DialogHeader>
          <ItemGroup className="gap-2">
            {iosSteps.map(({ icon: Icon, title, about }, i) => (
              <Item key={title} variant="muted" size="sm">
                <ItemMedia variant="icon">
                  <Icon aria-hidden="true" />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>
                    {i + 1}. {title}
                  </ItemTitle>
                  {/* Unclamped: the kit cuts descriptions at two lines. */}
                  <ItemDescription className="line-clamp-none">{about}</ItemDescription>
                </ItemContent>
              </Item>
            ))}
          </ItemGroup>
          <DialogFooter>
            <DialogClose render={<Button />}>Done</DialogClose>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
    </>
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
    <div data-slot="page-header" className="flex flex-wrap items-center justify-between gap-4">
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
          <h1 data-slot="page-title" className="text-2xl leading-tight text-balance sm:text-4xl">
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


