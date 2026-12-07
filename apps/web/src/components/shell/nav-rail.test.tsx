import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NavRail } from "./nav-rail";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: replace, replace }), usePathname: () => "/home" }));
const signOut = vi.fn(async () => {});
vi.mock("@/lib/auth", () => ({ signOut: () => signOut() }));

beforeEach(() => {
  replace.mockReset();
  signOut.mockClear();
});

describe("NavRail", () => {
  it("logs out and opens log in", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NavRail initials="AT" isAdmin={false} />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Log out" }));
    expect(signOut).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  });

  it("shows Admin only to admins", () => {
    const { rerender } = render(
      <QueryClientProvider client={new QueryClient()}>
        <NavRail initials="AT" isAdmin={false} />
      </QueryClientProvider>,
    );
    expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <NavRail initials="AT" isAdmin />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("link", { name: "Admin" })).toBeInTheDocument();
  });
});
