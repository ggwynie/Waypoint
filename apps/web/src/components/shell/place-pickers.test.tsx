import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Campus, District } from "@/lib/api";
import { CampusPicker, DistrictPicker } from "./place-pickers";

const D = (code: string, name: string, city_name: string, province_name: string): District => ({ code, name, city_name, province_name, lat: -6, lng: 106 });
const DISTRICTS = [
  D("31.72.05", "Pademangan", "Kota Jakarta Utara", "Daerah Khusus Ibukota Jakarta"),
  D("31.72.01", "Penjaringan", "Kota Jakarta Utara", "Daerah Khusus Ibukota Jakarta"),
  D("32.73.01", "Coblong", "Kota Bandung", "Jawa Barat"),
];
const CAMPUSES: Campus[] = [
  { id: 93, name: "Universitas Bunda Mulia", district_code: "31.72.05", lat: -6.13, lng: 106.82 },
  { id: 5, name: "Universitas Indonesia", district_code: "32.76.06", lat: -6.36, lng: 106.83 },
];

describe("DistrictPicker", () => {
  it("starts empty and reports only a real district code", async () => {
    const onChange = vi.fn();
    render(<DistrictPicker districts={DISTRICTS} value={null} onChange={onChange} />);
    expect(screen.getByLabelText("District (kecamatan)")).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText("Province"), "Jawa Barat");
    await userEvent.selectOptions(screen.getByLabelText("City or regency"), "Kota Bandung");
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.selectOptions(screen.getByLabelText("District (kecamatan)"), "32.73.01");
    expect(onChange).toHaveBeenCalledExactlyOnceWith("32.73.01");
  });

  it("shows the saved district and never clears it while a new one is being picked", async () => {
    const onChange = vi.fn();
    render(<DistrictPicker districts={DISTRICTS} value="31.72.05" onChange={onChange} />);
    expect(screen.getByLabelText("Province")).toHaveValue("Daerah Khusus Ibukota Jakarta");
    expect(screen.getByLabelText("District (kecamatan)")).toHaveValue("31.72.05");
    await userEvent.selectOptions(screen.getByLabelText("Province"), "Jawa Barat");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText("District (kecamatan)")).toBeDisabled();
  });
});

describe("CampusPicker", () => {
  it("filters by the search text and picks a campus", async () => {
    const onChange = vi.fn();
    render(<CampusPicker campuses={CAMPUSES} value={null} onChange={onChange} />);
    await userEvent.type(screen.getByLabelText("Find your campus"), "bunda");
    const select = screen.getByLabelText("Campus");
    expect(select.querySelectorAll("option")).toHaveLength(2); // placeholder + one hit
    await userEvent.selectOptions(select, "93");
    expect(onChange).toHaveBeenCalledWith(93);
  });

  it("shows an error when asked", () => {
    render(<CampusPicker campuses={CAMPUSES} value={null} onChange={() => {}} error="Pick your campus to continue." />);
    expect(screen.getByRole("alert")).toHaveTextContent("Pick your campus to continue.");
  });
});
