/* Placement for CityMap3D: real distance and bearing from the map anchor, in km.
 * x grows east, z grows south. Points beyond the diorama edge are clamped and flagged. */

export type LatLng = { lat: number; lng: number };
export type KmPoint = { x: number; z: number; clamped: boolean };

export function toKm(p: LatLng, anchor: LatLng, maxKm: number): KmPoint {
  let x = (p.lng - anchor.lng) * 111.32 * Math.cos((anchor.lat * Math.PI) / 180);
  let z = -(p.lat - anchor.lat) * 110.57;
  const d = Math.hypot(x, z);
  const clamped = d > maxKm;
  if (clamped) {
    x = (x / d) * maxKm;
    z = (z / d) * maxKm;
  }
  return { x, z, clamped };
}

/** Diorama half-width in map units; one city block is 9 units. */
export const EDGE_UNITS = 34.5;

/** km per map unit, stepped so the radius ring (1–100 km) always fits on the diorama. */
export const mapScale = (radiusKm: number) => (radiusKm <= 30 ? 1 : radiusKm <= 60 ? 2 : 4);

/** Real position in km converted to map units at scale `s`, clamped at the diorama edge. */
export function toUnits(p: LatLng, anchor: LatLng, s: number): KmPoint {
  const k = toKm(p, anchor, EDGE_UNITS * s);
  return { x: k.x / s, z: k.z / s, clamped: k.clamped };
}

/** Venue height grows a little with Fit so strong matches stand out on the skyline. */
export const venueHeight = (fit: number) => 1.8 + (fit / 100) * 1.2;
