import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, expect, test, vi } from "vitest"
import { members, session } from "@/test/convex-mock"
import { labels } from "@/core/labels"
import { Shell } from "@/kits/keyframery/shell"

vi.mock("convex/react", async () => (await import("@/test/convex-mock")).convexReactMock())
const route = vi.hoisted(() => ({ path: "/" }))
vi.mock("next/navigation", () => ({ usePathname: () => route.path }))
vi.mock("@clerk/nextjs", () => ({
  SignInButton: ({ children }: { children: unknown }) => children,
  SignOutButton: ({ children }: { children: unknown }) => children,
  useClerk: () => ({}),
}))

const iPhone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)"

afterEach(() => {
  session.me = members[0]
  route.path = "/"
  vi.restoreAllMocks()
  Reflect.deleteProperty(navigator, "standalone")
})

async function openAccountMenu(userAgent: string) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent)
  const user = userEvent.setup()
  render(<Shell>page</Shell>)
  await user.click(screen.getByRole("button", { name: labels.account }))
  await screen.findByRole("menuitem", { name: labels.toggleTheme })
  return user
}
const installItem = () => screen.queryByRole("menuitem", { name: labels.installApp })

test("on an iPhone, Install app shows the steps to do it by hand", async () => {
  const user = await openAccountMenu(iPhone)
  await user.click(installItem()!)
  const dialog = await screen.findByRole("dialog", { name: labels.installApp })
  expect(dialog.textContent).toMatch(/1\. Tap Share.*2\. Tap Add to Home Screen.*3\. Tap Add/)
})

test("opened from the Home Screen, there is nothing left to install", async () => {
  Object.defineProperty(navigator, "standalone", { value: true, configurable: true })
  await openAccountMenu(iPhone)
  expect(installItem()).toBeNull()
})

test("a browser that can't install doesn't offer it", async () => {
  await openAccountMenu("Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0")
  expect(installItem()).toBeNull()
})

test("Tournaments has a single active destination for members and is hidden on sign-out", () => {
  route.path = "/decks/tournaments"
  const { rerender } = render(<Shell>page</Shell>)
  const link = screen.getByRole("link", { name: labels.tournaments })
  expect(link.getAttribute("href")).toBe(route.path)
  expect(link.getAttribute("aria-current")).toBe("page")
  expect(screen.getByRole("link", { name: "Decks" }).hasAttribute("aria-current")).toBe(false)
  session.me = null
  rerender(<Shell>page</Shell>)
  expect(screen.queryByRole("link", { name: labels.tournaments })).toBeNull()
})
