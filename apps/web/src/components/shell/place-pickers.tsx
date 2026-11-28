"use client";

import { useMemo, useState } from "react";
import { Field, Select } from "@/components/ui/form";
import type { Campus, District } from "@/lib/api";

const sortKey = (city: string) => city.replace(/^(Kota|Kabupaten)\s+/i, "");
const byLabel = (a: string, b: string) => sortKey(a).localeCompare(sortKey(b), "id");
const SHOWN = 300;

function Problem({ message }: { message?: string }) {
  return message ? (
    <div role="alert" className="text-[13px] text-warn">
      {message}
    </div>
  ) : null;
}

/** Province → city or regency → kecamatan. Covers all of Indonesia, so nothing is preselected.
 * onChange fires only with a real district code; a half-made choice stays local, so pages that save on change never save "". */
export function DistrictPicker({ districts, value, onChange, error }: { districts: District[]; value: string | null; onChange: (code: string) => void; error?: string }) {
  const saved = districts.find((d) => d.code === value);
  const [draft, setDraft] = useState<{ prov: string; city: string } | null>(null);
  const current = draft ? undefined : saved;
  const prov = draft ? draft.prov : (saved?.province_name ?? "");
  const city = draft ? draft.city : (saved?.city_name ?? "");

  const provinces = useMemo(() => [...new Set(districts.map((d) => d.province_name))].sort((a, b) => a.localeCompare(b, "id")), [districts]);
  const cities = useMemo(() => [...new Set(districts.filter((d) => d.province_name === prov).map((d) => d.city_name))].sort(byLabel), [districts, prov]);
  const inCity = useMemo(() => districts.filter((d) => d.province_name === prov && d.city_name === city).sort((a, b) => a.name.localeCompare(b.name, "id")), [districts, prov, city]);

  const placeholder = (label: string) => [{ value: "", label }];
  return (
    <div className="flex flex-col gap-2">
      <div className="grid gap-2.5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
        <Select
          label="Province"
          value={prov}
          onChange={(e) => setDraft({ prov: e.target.value, city: "" })}
          options={[...(prov ? [] : placeholder("Pick a province")), ...provinces.map((p) => ({ value: p, label: p }))]}
        />
        <Select
          label="City or regency"
          value={city}
          disabled={!prov}
          onChange={(e) => setDraft({ prov, city: e.target.value })}
          options={[...(city ? [] : placeholder(prov ? "Pick a city or regency" : "Pick a province first")), ...cities.map((c) => ({ value: c, label: c }))]}
        />
        <Select
          label="District (kecamatan)"
          value={current?.code ?? ""}
          disabled={!city}
          onChange={(e) => {
            if (!e.target.value) return;
            setDraft(null);
            onChange(e.target.value);
          }}
          options={[...(current ? [] : placeholder(city ? "Pick your district" : "Pick a city first")), ...inCity.map((d) => ({ value: d.code, label: d.name }))]}
        />
      </div>
      <Problem message={error} />
    </div>
  );
}

/** Search box over the campus list (about 1,200 campuses), then a normal select. */
export function CampusPicker({ campuses, value, onChange, error }: { campuses: Campus[]; value: number | null; onChange: (id: number) => void; error?: string }) {
  const [q, setQ] = useState("");
  const current = campuses.find((c) => c.id === value);
  const options = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const hits = (needle ? campuses.filter((c) => c.name.toLowerCase().includes(needle)) : campuses).slice().sort((a, b) => a.name.localeCompare(b.name, "id"));
    const shown = hits.slice(0, SHOWN);
    if (current && !shown.includes(current)) shown.unshift(current);
    return shown;
  }, [campuses, q, current]);
  const more = q.trim() ? 0 : Math.max(0, campuses.length - SHOWN);

  return (
    <div className="flex flex-col gap-2" style={{ gridColumn: "1 / -1" }}>
      <div className="grid gap-2.5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
        <Field label="Find your campus" type="search" placeholder="e.g. Bunda Mulia, ITB, Gadjah Mada" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select
          label="Campus"
          value={current ? String(current.id) : ""}
          onChange={(e) => e.target.value && onChange(Number(e.target.value))}
          options={[...(current ? [] : [{ value: "", label: options.length ? "Pick your campus" : "No campus matches" }]), ...options.map((c) => ({ value: String(c.id), label: c.name }))]}
        />
      </div>
      {more > 0 && <div className="text-xs text-muted">Showing the first {SHOWN} of {campuses.length}. Type to find yours.</div>}
      <Problem message={error} />
    </div>
  );
}
