import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FeedItem } from "@/lib/api";
import { CityMap3D } from "./city-map-3d";
import { toKm } from "./geometry";

// jsdom has no WebGL: the scene module is replaced by a fake that records what the map sends it.
const fake = vi.hoisted(() => ({
  fail: false,
  created: 0,
  update: vi.fn(),
  flyTo: vi.fn(),
}));
vi.mock("./city-scene", () => ({
  createCityScene: () => {
    fake.created += 1;
    if (fake.fail) throw new Error("WebGL not available");
    return { update: fake.update, onFrame: vi.fn(), onPick: vi.fn(), zoomBy: vi.fn(), rotateBy: vi.fn(), recenter: vi.fn(), flyTo: fake.flyTo, dispose: vi.fn() };
  },
}));

const anchor = { lat: -6.2, lng: 106.8 };
const base: FeedItem = {
  id: "i1",
  title: "Frontend Developer Intern",
  category: "internship",
  organizer: "Startup · 3 months",
  mode: "onsite",
  venue_text: "Startup office",
  requirements: null,
  fee: null,
  registration_deadline: "2026-12-10T16:59:59Z",
  days_left: 12,
  distance_km: 6,
  in_radius: true,
  eligible: true,
  block_reason: null,
  fit: 88,
  fit_parts: [],
  why: "Your major is listed, matches Software, 6 km from home",
  trust_level: "corroborated",
  primary_source_url: "https://careers.example.com/x",
  source_host: "careers.example.com",
  last_verified_at: new Date(Date.now() - 6 * 3600_000).toISOString(),
  topic_tags: [],
  required_skill_tags: [],
  min_semester: 5,
  is_saved: false,
  lat: -6.25,
  lng: 106.82,
};
const far: FeedItem = { ...base, id: "i2", title: "Data Analyst Intern", distance_km: 29, in_radius: false, eligible: false, block_reason: "For semester 7 and up. You are in semester 5.", fit: 41, lat: -6.05, lng: 106.6 };
const online: FeedItem = { ...base, id: "c1", title: "Smart Campus Hackathon", category: "competition", mode: "online", distance_km: null, lat: null, lng: null };
const noCoords: FeedItem = { ...base, id: "s9", title: "Seminar without venue", category: "seminar", lat: null, lng: null };

function renderMap(items: FeedItem[], extra: Partial<Parameters<typeof CityMap3D>[0]> = {}) {
  const onSelect = vi.fn();
  render(<CityMap3D items={items} anchor={anchor} origin={anchor} campus={null} originKind="home" radiusKm={25} selectedId={null} onSelect={onSelect} height={500} {...extra} />);
  return { onSelect };
}

beforeEach(() => {
  fake.fail = false;
  fake.created = 0;
  fake.update.mockReset();
  fake.flyTo.mockReset();
});

describe("CityMap3D", () => {
  it("shows a loading state while the scene is built", () => {
    renderMap([base]);
    expect(screen.getByRole("status")).toHaveTextContent("Building your map");
  });

  it("puts a pin only on on-site items with coordinates and selects on click", async () => {
    const { onSelect } = renderMap([base, far, online, noCoords]);
    const pin = await screen.findByRole("button", { name: /Frontend Developer Intern, Internship, 6 km from home, Fit 88/ });
    expect(screen.getByRole("button", { name: /Data Analyst Intern.*29 km from home, outside your radius, Fit 41/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Smart Campus Hackathon/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Seminar without venue/ })).toBeNull();
    await userEvent.click(pin);
    expect(onSelect).toHaveBeenCalledWith("i1");
    expect(fake.flyTo).toHaveBeenCalled();
  });

  it("sends real-distance venues to the scene, grey when outside the radius or ineligible", async () => {
    renderMap([base, far]);
    await waitFor(() => expect(fake.update).toHaveBeenCalled());
    const input = fake.update.mock.calls.at(-1)![0];
    expect(input.radius).toBe(25);
    expect(input.venues.map((v: { id: string; grey: boolean }) => [v.id, v.grey])).toEqual([
      ["i1", false],
      ["i2", true],
    ]);
  });

  it("shows the selected card with why, block reason, trust and actions", async () => {
    const onWhy = vi.fn();
    renderMap([far], { selectedId: "i2", onWhy, onToggleSave: vi.fn() });
    const card = await screen.findByRole("group", { name: /Data Analyst Intern, selected on the map/ });
    expect(card).toHaveTextContent("29 km from home, outside your radius");
    expect(card).toHaveTextContent("For semester 7 and up. You are in semester 5.");
    expect(card).toHaveTextContent("Confirmed by 2 sources");
    expect(card).toHaveTextContent(/Checked 6 hours ago/);
    await userEvent.click(screen.getByRole("button", { name: "Why 41?" }));
    expect(onWhy).toHaveBeenCalledWith(expect.objectContaining({ id: "i2" }));
  });

  it("scales the map so a large radius still fits, and says the scale", async () => {
    renderMap([base], { radiusKm: 100 });
    expect(await screen.findByText("1 block ≈ 36 km")).toBeInTheDocument();
    await waitFor(() => expect(fake.update).toHaveBeenCalled());
    const input = fake.update.mock.calls.at(-1)![0];
    expect(input.radius).toBe(25);
    // The venue keeps its real bearing; only the drawing scale changes.
    const near = toKm({ lat: base.lat!, lng: base.lng! }, anchor, 1000);
    expect(input.venues[0].x).toBeCloseTo(near.x / 4, 5);
    expect(screen.getByText("100 km")).toBeInTheDocument();
  });

  it("keeps one block at 9 km up to a 30 km radius and 18 km up to 60 km", async () => {
    const { unmount } = render(<CityMap3D items={[base]} anchor={anchor} origin={anchor} originKind="home" radiusKm={30} selectedId={null} onSelect={vi.fn()} height={400} />);
    expect(await screen.findByText("1 block ≈ 9 km")).toBeInTheDocument();
    unmount();
    render(<CityMap3D items={[base]} anchor={anchor} origin={anchor} originKind="home" radiusKm={31} selectedId={null} onSelect={vi.fn()} height={400} />);
    expect(await screen.findByText("1 block ≈ 18 km")).toBeInTheDocument();
  });

  it("shows details with fallbacks for missing requirements and fee, and a safe source link", async () => {
    renderMap([base], { selectedId: "i1" });
    const card = await screen.findByRole("group", { name: /Frontend Developer Intern, selected on the map/ });
    expect(card).toHaveTextContent("Startup office");
    expect(card).toHaveTextContent("Requirements not stated on the source page");
    expect(card).toHaveTextContent("Fee not stated");
    const link = screen.getByRole("link", { name: "View original on careers.example.com" });
    expect(link).toHaveAttribute("rel", "noopener noreferrer nofollow");
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("says when nothing is within the radius", async () => {
    renderMap([far]);
    expect(await screen.findByText("Nothing within 25 km. Online items and farther ones are below.")).toBeInTheDocument();
  });

  it("falls back to a message with Retry when WebGL is unavailable", async () => {
    fake.fail = true;
    renderMap([base]);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't draw the 3D map on this device. Every item is still in the list.");
    fake.fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("button", { name: /Frontend Developer Intern/ })).toBeInTheDocument();
    expect(fake.created).toBe(2);
  });
});

describe("toKm", () => {
  it("places points by real distance from the anchor", () => {
    const p = toKm({ lat: anchor.lat - 0.1, lng: anchor.lng }, anchor, 40);
    expect(p.x).toBeCloseTo(0, 5);
    expect(p.z).toBeCloseTo(11.057, 2);
    expect(p.clamped).toBe(false);
  });

  it("clamps points beyond the map edge and keeps their bearing", () => {
    const p = toKm({ lat: anchor.lat, lng: anchor.lng + 1 }, anchor, 34.5);
    expect(p.clamped).toBe(true);
    expect(Math.hypot(p.x, p.z)).toBeCloseTo(34.5, 5);
    expect(p.z).toBeCloseTo(0, 5);
  });
});
