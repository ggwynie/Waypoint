import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "@/lib/api";
import { resetDemoStore, setDemoSession } from "@/lib/api/mock/server";
import { ToastProvider } from "@/lib/toast";
import RadiusPage from "./page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/radius",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/map/city-map-3d", () => ({ CityMap3D: () => <div /> }));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <RadiusPage />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  localStorage.clear();
  window.history.replaceState(null, "", "/radius");
  resetDemoStore(true);
  setDemoSession({ email: "rani@example.com", name: "Rani Putri" });
  await api.patchMe({ distance_origin: "campus", home_district_code: null });
});

describe("Radius page", () => {
  it("switching to home without a district asks for one first, then saves both", async () => {
    const patch = vi.spyOn(api, "patchMe");
    renderPage();
    await userEvent.click(await screen.findByRole("radio", { name: /My home/ }));
    expect(patch).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("Province"), "DKI Jakarta");
    await userEvent.selectOptions(screen.getByLabelText("City or regency"), "North Jakarta");
    await userEvent.selectOptions(screen.getByLabelText("District (kecamatan)"), "pademangan");
    expect(patch).toHaveBeenCalledExactlyOnceWith({ home_district_code: "pademangan", distance_origin: "home" });
  });
});
