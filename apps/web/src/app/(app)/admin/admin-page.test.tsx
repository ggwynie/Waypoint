import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "@/lib/api";
import { resetDemoStore, setDemoSession } from "@/lib/api/mock/server";
import { ToastProvider } from "@/lib/toast";
import AdminPage from "./page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/admin",
  useSearchParams: () => new URLSearchParams(),
}));

// The demo profile is an admin; this flag turns that off to test the non-admin view.
const flags = vi.hoisted(() => ({ notAdmin: false }));
vi.mock("@/lib/hooks/queries", async (orig) => {
  const real = await orig<typeof import("@/lib/hooks/queries")>();
  return {
    ...real,
    useMe: () => {
      const r = real.useMe();
      return flags.notAdmin && r.data ? { ...r, data: { ...r.data, is_admin: false } } : r;
    },
  };
});

function renderPage(url = "/admin") {
  window.history.replaceState(null, "", url);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <AdminPage />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  flags.notAdmin = false;
  window.history.replaceState(null, "", "/admin");
  localStorage.clear();
  resetDemoStore(true);
  setDemoSession({ email: "rani@example.com", name: "Rani Putri" });
});

describe("Admin page", () => {
  it("success: lists queue items with evidence highlighted and the source host", async () => {
    renderPage();
    const cards = await screen.findAllByRole("article");
    expect(cards.length).toBeGreaterThan(0);
    const first = cards[0];
    expect(within(first).getByText(/From the page on/)).toBeInTheDocument();
    expect(first.querySelectorAll("mark").length).toBeGreaterThan(0);
    expect(within(first).getByRole("button", { name: "Approve and publish" })).toBeInTheDocument();
  });

  it("warns when the source states a different deadline and links the possible duplicate", async () => {
    renderPage();
    const card = (await screen.findAllByRole("article")).find((a) => within(a).queryByText(/Possible duplicate of/));
    expect(card).toBeDefined();
    expect(within(card!).getByText(/The page says .+, but this listing closes .+\. Check the deadline before approving\./)).toBeInTheDocument();
    expect(within(card!).getByRole("link").getAttribute("href")).toMatch(/^\/feed\?open=/);
  });

  it("loading: shows a skeleton before the queue arrives", () => {
    renderPage();
    expect(document.querySelector(".wp-skeleton")).not.toBeNull();
  });

  it("error: specific message with Retry", async () => {
    renderPage("/admin?demo=error");
    expect(await screen.findByText("Couldn't load the review queue.", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("empty: says the queue is clear", async () => {
    for (const item of await api.adminQueue()) await api.reject(item, "Already listed");
    renderPage();
    expect(await screen.findByText("Queue is clear")).toBeInTheDocument();
  });

  it("reject needs a reason, then removes the item", async () => {
    renderPage();
    const [first] = await screen.findAllByRole("article");
    const title = within(first).getByRole("heading").textContent!;
    await userEvent.click(within(first).getByRole("button", { name: "Reject…" }));
    await userEvent.click(within(first).getByRole("button", { name: "Reject listing" }));
    expect(within(first).getByRole("alert")).toHaveTextContent("Choose a reason to reject.");
    await userEvent.selectOptions(within(first).getByLabelText("Reason to reject"), "Already listed");
    await userEvent.click(within(first).getByRole("button", { name: "Reject listing" }));
    expect(await screen.findByText(`Rejected “${title}”.`)).toBeInTheDocument();
  });

  it("sources: blocked sources can't be re-enabled", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("tab", { name: "Sources" }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
    const rows = screen.getAllByRole("row").slice(1);
    for (const row of rows) {
      if (within(row).queryByText("Blocked")) expect(within(row).queryByRole("button")).toBeNull();
    }
  });

  it("non-admins see a plain not-found page", async () => {
    flags.notAdmin = true;
    renderPage();
    expect(await screen.findByText("Page not found")).toBeInTheDocument();
    expect(screen.queryByText("Review queue")).toBeNull();
  });
});
