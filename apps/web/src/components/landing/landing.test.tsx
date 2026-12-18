import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Landing } from "./landing";
import { sampleItems } from "./sample";
import { SignedInRedirect } from "./signed-in-redirect";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
const syncSession = vi.fn();
vi.mock("@/lib/auth", () => ({ syncSession: () => syncSession() }));

beforeEach(() => {
  replace.mockReset();
  syncSession.mockReset();
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
});

describe("Landing", () => {
  it("says what Waypoint is and sends visitors to sign up or log in", () => {
    render(<Landing />);
    expect(screen.getByRole("heading", { level: 1, name: /internships, seminars and competitions that fit you/i })).toBeInTheDocument();
    const signups = screen.getAllByRole("link", { name: /create (your )?account/i });
    expect(signups.length).toBeGreaterThan(0);
    signups.forEach((a) => expect(a).toHaveAttribute("href", "/signup"));
    screen.getAllByRole("link", { name: /^log in$/i }).forEach((a) => expect(a).toHaveAttribute("href", "/login"));
  });

  it("labels the listings as examples", () => {
    render(<Landing />);
    expect(screen.getByText(/example listings for a semester 5 computer science student/i)).toBeInTheDocument();
  });

  it("opens on the highest Fit and switches the breakdown when another listing is picked", async () => {
    render(<Landing />);
    const group = screen.getByRole("group", { name: "Example listings" });
    expect(within(group).getByRole("button", { name: /frontend developer intern/i })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("95 / 100")).toBeInTheDocument();
    const hackathon = within(group).getByRole("button", { name: /smart campus hackathon/i });
    await userEvent.click(hackathon);
    expect(hackathon).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("heading", { level: 2, name: "Smart Campus Hackathon" })).toBeInTheDocument();
    expect(screen.getByText("73 / 100")).toBeInTheDocument();
  });
});

describe("sample listings", () => {
  it("have parts that add up to their Fit (±1) and the five keys in order", () => {
    for (const item of sampleItems()) {
      expect(item.fit_parts.map((p) => p.key)).toEqual(["major", "match", "distance", "prep_time", "trust"]);
      const sum = item.fit_parts.reduce((s, p) => s + p.points, 0);
      expect(Math.abs(sum - item.fit)).toBeLessThanOrEqual(1);
    }
  });
});

describe("SignedInRedirect", () => {
  it("sends a signed-in visitor to Home", async () => {
    syncSession.mockResolvedValue({ email: "a@example.com", name: "A" });
    render(<SignedInRedirect />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/home"));
  });

  it("keeps a visitor without a session on the landing page", async () => {
    syncSession.mockResolvedValue(null);
    render(<SignedInRedirect />);
    await waitFor(() => expect(syncSession).toHaveBeenCalled());
    expect(replace).not.toHaveBeenCalled();
  });

  it("stays on the landing page when the session check fails", async () => {
    syncSession.mockRejectedValue(new Error("offline"));
    render(<SignedInRedirect />);
    await waitFor(() => expect(syncSession).toHaveBeenCalled());
    expect(replace).not.toHaveBeenCalled();
  });
});
