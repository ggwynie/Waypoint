"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { SearchSelect } from "@/components/ui/search-select";
import type { Campus, District } from "@/lib/api";

/** One search box over every kecamatan in Indonesia: type the district, the city or both. */
export function DistrictPicker({ districts, value, onChange, error }: { districts: District[]; value: string | null; onChange: (code: string) => void; error?: string }) {
  const options = useMemo(
    () => districts.map((d) => ({ value: d.code, label: d.name, hint: `${d.city_name}, ${d.province_name}` })),
    [districts],
  );
  return <SearchSelect label="Home district (kecamatan)" placeholder="Type your kecamatan or city…" options={options} value={value} onChange={onChange} error={error} />;
}

/** One search box over the campus list; same-named campuses already carry their city. */
export function CampusPicker({ campuses, districts = [], value, onChange, error }: { campuses: Campus[]; districts?: District[]; value: number | null; onChange: (id: number) => void; error?: string }) {
  const aliases = useQuery({
    queryKey: ["ref", "campus-aliases"],
    queryFn: async () => (await fetch("/ref/campus-aliases.json")).json() as Promise<Record<string, string[]>>,
    staleTime: Infinity,
    retry: false,
  });
  const options = useMemo(() => {
    const city = new Map(districts.map((d) => [d.code, d.city_name]));
    return [...campuses]
      .sort((a, b) => a.name.localeCompare(b.name, "id"))
      .map((c) => ({ value: String(c.id), label: c.name, hint: city.get(c.district_code), keywords: aliases.data?.[c.id]?.join(" ") }));
  }, [campuses, districts, aliases.data]);
  return (
    <div style={{ gridColumn: "1 / -1" }}>
      <SearchSelect
        label="Campus"
        placeholder="Type your campus, e.g. Binus or ITB…"
        options={options}
        value={value === null ? null : String(value)}
        onChange={(v) => onChange(Number(v))}
        error={error}
      />
    </div>
  );
}
