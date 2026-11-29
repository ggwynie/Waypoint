"use client";

import { DistrictPicker } from "@/components/shell/place-pickers";
import { RadioCards } from "@/components/ui/form";
import { LockIcon } from "@/components/ui/icons";
import type { Campus, DistanceOrigin, District } from "@/lib/api";

/** "Measure distance from" cards + province/city/district selects + privacy note (Radius page and Setup step 4). */
export function OriginFields({
  origin,
  districtCode,
  campus,
  districts,
  onOrigin,
  onDistrict,
  districtError,
}: {
  origin: DistanceOrigin;
  districtCode: string | null;
  campus: Campus | undefined;
  districts: District[];
  onOrigin: (o: DistanceOrigin) => void;
  onDistrict: (code: string) => void;
  districtError?: string;
}) {
  const district = districts.find((d) => d.code === districtCode);
  return (
    <div className="flex flex-col gap-2">
      <RadioCards
        label="Measure distance from"
        legend={<div className="text-[15px] font-bold">Measure distance from</div>}
        columns={2}
        value={origin}
        onChange={onOrigin}
        options={[
          { value: "home", title: "My home", sub: district ? `${district.name}, ${district.city_name}` : "Pick your district" },
          { value: "campus", title: "My campus", sub: campus?.name ?? "Pick your campus" },
        ]}
      />
      {origin === "home" && <DistrictPicker districts={districts} value={districtCode} onChange={onDistrict} error={districtError} />}
      {origin === "campus" && (
        <p className="m-0 text-xs leading-normal text-muted">Campus distance uses the university&apos;s main location. At another branch? Measure from home instead.</p>
      )}
      <div className="flex items-start gap-2 text-xs leading-normal text-muted">
        <LockIcon size={16} className="mt-px shrink-0" style={{ color: "var(--ok-solid)" }} />
        Only your district is stored, never a street address or GPS. Not shown to other students or organizers.
      </div>
    </div>
  );
}
