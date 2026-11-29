import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Campus, District } from "@/lib/api";
import { CampusPicker, DistrictPicker } from "./place-pickers";

const D = (code: string, name: string, city_name: string, province_name: string): District => ({ code, name, city_name, province_name, lat: -6, lng: 106 });
const DISTRICTS = [
  D("31.72.05", "Pademangan", "Kota Jakarta Utara", "Daerah Khusus Ibukota Jakarta"),
  D("31.72.01", "Penjaringan", "Kota Jakarta Utara", "Daerah Khusus Ibukota Jakarta"),
  D("32.73.01", "Coblong", "Kota Bandung", "Jawa Barat"),
  D("11.01.01", "Kota Baru", "Kabupaten Aceh Selatan", "Aceh"),
  D("63.71.01", "Kota Baru", "Kota Banjarmasin", "Kalimantan Selatan"),
];
const CAMPUSES: Campus[] = [
  { id: 93, name: "Universitas Bunda Mulia", district_code: "31.72.05", lat: -6.13, lng: 106.82 },
  { id: 23, name: "Universitas Bina Nusantara", district_code: "31.73.07", lat: -6.2, lng: 106.79 },
];

describe("DistrictPicker", () => {
  it("finds a district by name and reports its code", async () => {
    const onChange = vi.fn();
    render(<DistrictPicker districts={DISTRICTS} value={null} onChange={onChange} />);
    await userEvent.type(screen.getByRole("combobox"), "coblong");
    await userEvent.click(screen.getByRole("option", { name: /Coblong/ }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("32.73.01");
  });

  it("tells same-named districts apart by city", async () => {
    const onChange = vi.fn();
    render(<DistrictPicker districts={DISTRICTS} value={null} onChange={onChange} />);
    await userEvent.type(screen.getByRole("combobox"), "kota baru banjarmasin");
    expect(screen.getAllByRole("option")).toHaveLength(1);
    await userEvent.keyboard("{Enter}");
    expect(onChange).toHaveBeenCalledWith("63.71.01");
  });

  it("shows the saved district with its city and never reports an empty code", async () => {
    const onChange = vi.fn();
    render(<DistrictPicker districts={DISTRICTS} value="31.72.05" onChange={onChange} />);
    expect(screen.getByRole("combobox")).toHaveValue("Pademangan");
    expect(screen.getByText("Kota Jakarta Utara, Daerah Khusus Ibukota Jakarta")).toBeInTheDocument();
    await userEvent.clear(screen.getByRole("combobox"));
    await userEvent.tab();
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("combobox")).toHaveValue("Pademangan");
  });
});

const withQuery = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

describe("CampusPicker", () => {
  afterEach(() => vi.restoreAllMocks());

  it("finds a campus by the short name students use", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ "23": ["Binus", "BNU"] })));
    const onChange = vi.fn();
    withQuery(<CampusPicker campuses={CAMPUSES} value={null} onChange={onChange} />);
    await userEvent.type(screen.getByRole("combobox"), "binus");
    await userEvent.click(await screen.findByRole("option", { name: /Bina Nusantara/ }));
    expect(onChange).toHaveBeenCalledWith(23);
  });

  it("is one field: type, then pick", async () => {
    const onChange = vi.fn();
    withQuery(<CampusPicker campuses={CAMPUSES} value={null} onChange={onChange} />);
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
    await userEvent.type(screen.getByRole("combobox"), "bunda");
    await userEvent.click(screen.getByRole("option", { name: /Bunda Mulia/ }));
    expect(onChange).toHaveBeenCalledWith(93);
  });

  it("shows an error when asked", () => {
    withQuery(<CampusPicker campuses={CAMPUSES} value={null} onChange={() => {}} error="Pick your campus to continue." />);
    expect(screen.getByRole("alert")).toHaveTextContent("Pick your campus to continue.");
  });
});
