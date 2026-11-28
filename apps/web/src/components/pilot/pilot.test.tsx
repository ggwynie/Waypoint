import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api, type FeedItem, type Me } from "@/lib/api";
import { ToastProvider } from "@/lib/toast";
import { PilotSection } from "./pilot-section";
import { RateTopFive } from "./rate-top-five";

const wrap = (ui: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>,
  );

const ME = { email: "rani@example.com", pilot: null } as unknown as Me;
const JOINED = (daysAgo: number) => ({ ...ME, pilot: { pilot_consent_version: "pilot-2026-12-v1", joined_at: new Date(Date.now() - daysAgo * 86_400_000).toISOString(), keep_account: false } }) as Me;
const items = Array.from({ length: 6 }, (_, i) => ({ id: `id-${i}`, title: `Listing ${i + 1}` })) as FeedItem[];

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("PilotSection", () => {
  it("needs its own consent before joining", async () => {
    const join = vi.spyOn(api, "joinPilot").mockResolvedValue(JOINED(0));
    wrap(<PilotSection me={ME} />);
    await userEvent.click(screen.getByRole("button", { name: "Join the pilot" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Tick the box to join the pilot.");
    expect(join).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(screen.getByRole("button", { name: "Join the pilot" }));
    expect(join).toHaveBeenCalledWith("pilot-2026-12-v1");
  });

  it("after joining, offers to keep the account", async () => {
    const keep = vi.spyOn(api, "patchPilot").mockResolvedValue(JOINED(0));
    wrap(<PilotSection me={JOINED(0)} />);
    await userEvent.click(screen.getByRole("checkbox", { name: /Keep my account/ }));
    expect(keep).toHaveBeenCalledWith(true);
  });
});

describe("RateTopFive", () => {
  it("stays hidden for non-participants and before day 3", () => {
    const { rerender } = wrap(<RateTopFive me={ME} items={items} />);
    expect(screen.queryByText(/top five/)).not.toBeInTheDocument();
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <ToastProvider>
          <RateTopFive me={JOINED(1)} items={items} />
        </ToastProvider>
      </QueryClientProvider>,
    );
    expect(screen.queryByText(/top five/)).not.toBeInTheDocument();
  });

  it("asks about the top five only and sends each answer with its rank", async () => {
    const rate = vi.spyOn(api, "rate").mockResolvedValue();
    wrap(<RateTopFive me={JOINED(3)} items={items} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    await userEvent.click(screen.getAllByRole("button", { name: "Not relevant" })[1]);
    expect(rate).toHaveBeenCalledWith("id-1", 2, false);
    expect(screen.getByText(/Not relevant · thanks/)).toBeInTheDocument();
  });
});
