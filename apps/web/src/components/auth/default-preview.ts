import type { Campus } from "@/lib/api";

export function loginPreview(campus: Campus | undefined) {
  // Without a campus, centre on Jakarta, where the first pilot users are (proposal § 2).
  const anchor = campus ? { lat: campus.lat, lng: campus.lng } : { lat: -6.2, lng: 106.82 };
  return {
    title: "Every opportunity on one map",
    sub: "Internships, seminars, calls for papers and competitions near you, ranked by how well they fit.",
    radiusKm: 25,
    anchor,
    origin: anchor,
    originKind: "campus" as const,
  };
}
