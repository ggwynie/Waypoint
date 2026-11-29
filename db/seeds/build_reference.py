"""Build districts.csv and campuses.csv from public datasets. Run by hand when the sources update; commit the CSVs.

Sources (download each into its own folder; this script only reads them):
  districts  cahyadsn/wilayah            db/wilayah.sql              MIT, Kepmendagri region codes
             cahyadsn/wilayah_boundaries db/kec/*.sql                MIT, kecamatan polygons and centroids
  campuses   Wikidata SPARQL (CC0): higher education institutions (Q38723) in Indonesia with coordinates, not dissolved,
             saved as JSON (see CAMPUS_QUERY)

  uv run python -I db/seeds/build_reference.py --wilayah PATH/wilayah.sql --kec PATH/kec --campuses PATH/wd.json
  uv run python -I db/seeds/build_reference.py --web-only     # only refresh apps/web/public/ref/*.json

Campus ids stay stable: an existing campuses.csv is read first and each Wikidata entity keeps its id.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent

CAMPUS_QUERY = """SELECT ?u ?label ?coord WHERE {
  ?u wdt:P31/wdt:P279* wd:Q38723 ; wdt:P17 wd:Q252 ; wdt:P625 ?coord .
  FILTER NOT EXISTS { ?u wdt:P576 ?end }
  OPTIONAL { ?u rdfs:label ?id FILTER(lang(?id)="id") }
  OPTIONAL { ?u rdfs:label ?en FILTER(lang(?en)="en") }
  BIND(COALESCE(?id, ?en) AS ?label) FILTER(BOUND(?label)) }"""

# Short names students type (Binus, UI, UGM), saved as JSON {qid: [alias, ...]} and passed with --aliases.
ALIAS_QUERY = """SELECT ?u ?a WHERE { VALUES ?u { wd:Q... } ?u skos:altLabel ?a . FILTER(lang(?a) = "id" || lang(?a) = "en") }"""

CODE_ROW = re.compile(r"\('(\d{2}(?:\.\d{2}){0,2})','((?:[^'\\]|\\.|'')*)'\)")
KEC_ROW = re.compile(r"\('(\d{2}\.\d{2}\.\d{2})',\s*'((?:[^'\\]|\\.|'')*)',\s*(-?[\d.]+),\s*(-?[\d.]+),\s*'(\[[^']*\])'\)")
POINT = re.compile(r"Point\((-?[\d.]+) (-?[\d.]+)\)")
# Wikidata also files faculties and departments under higher education; they are not campuses.
NOT_CAMPUS = re.compile(r"^(Fakultas|Faculty|Departemen|Department|Program Studi|Jurusan|Sekolah Pascasarjana)\b", re.I)


def unquote(s: str) -> str:
    return s.replace("''", "'").replace("\\'", "'").strip()


def city_label(name: str) -> str:
    # "Kota Administrasi Jakarta Pusat" -> "Kota Jakarta Pusat"; keeps Kota/Kabupaten so same-named places stay distinct.
    return re.sub(r"\s+", " ", name.replace("Administrasi ", "")).strip()


def rings(path: object) -> list[list[tuple[float, float]]]:
    """Flatten any nesting of [[lat, lng], ...] into a list of rings."""
    out: list[list[tuple[float, float]]] = []

    def walk(node: object) -> None:
        if isinstance(node, list) and node and isinstance(node[0], list) and node[0] and isinstance(node[0][0], (int, float)):
            out.append([(float(p[0]), float(p[1])) for p in node if len(p) >= 2])
        elif isinstance(node, list):
            for child in node:
                walk(child)

    walk(path)
    return [r for r in out if len(r) >= 3]


def inside(lat: float, lng: float, ring: list[tuple[float, float]]) -> bool:
    hit = False
    j = len(ring) - 1
    for i in range(len(ring)):
        yi, xi = ring[i]
        yj, xj = ring[j]
        if (yi > lat) != (yj > lat) and lng < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            hit = not hit
        j = i
    return hit


def km(a: tuple[float, float], b: tuple[float, float]) -> float:
    la1, lo1, la2, lo2 = map(math.radians, (*a, *b))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(h))


def build_districts(wilayah: Path, kec_dir: Path) -> tuple[list[dict[str, object]], dict[str, list[list[tuple[float, float]]]]]:
    names = {code: unquote(n) for code, n in CODE_ROW.findall(wilayah.read_text(encoding="utf-8"))}
    out: list[dict[str, object]] = []
    shapes: dict[str, list[list[tuple[float, float]]]] = {}
    for f in sorted(kec_dir.glob("*.sql")):
        for code, name, lat, lng, path in KEC_ROW.findall(f.read_text(encoding="utf-8")):
            city, prov = names.get(code[:5]), names.get(code[:2])
            if not city or not prov:
                raise SystemExit(f"{code}: no city or province name in wilayah.sql")
            out.append(
                {
                    "code": code,
                    "name": names.get(code, unquote(name)),
                    "city_name": city_label(city),
                    "province_name": prov,
                    "lat": round(float(lat), 6),
                    "lng": round(float(lng), 6),
                }
            )
            shapes[code] = rings(json.loads(path))
    out.sort(key=lambda d: str(d["code"]))
    if len({d["code"] for d in out}) != len(out):
        raise SystemExit("duplicate district codes")
    return out, shapes


def locate(lat: float, lng: float, districts: list[dict[str, object]], shapes: dict[str, list[list[tuple[float, float]]]]) -> str | None:
    for d in districts:
        for ring in shapes.get(str(d["code"]), []):
            lats = [p[0] for p in ring]
            lngs = [p[1] for p in ring]
            if min(lats) <= lat <= max(lats) and min(lngs) <= lng <= max(lngs) and inside(lat, lng, ring):
                return str(d["code"])
    # Simplified polygons leave gaps along coasts and borders: accept the nearest centroid within 15 km.
    best = min(districts, key=lambda d: km((lat, lng), (float(d["lat"]), float(d["lng"]))))  # type: ignore[arg-type]
    return str(best["code"]) if km((lat, lng), (float(best["lat"]), float(best["lng"]))) <= 15 else None  # type: ignore[arg-type]


def build_campuses(
    wd_json: Path, districts: list[dict[str, object]], shapes: dict[str, list[list[tuple[float, float]]]]
) -> list[dict[str, object]]:
    old = HERE / "campuses.csv"
    ids: dict[str, int] = {}
    if old.exists():
        with old.open(encoding="utf-8", newline="") as f:
            ids = {r["wikidata"]: int(r["id"]) for r in csv.DictReader(f) if r.get("wikidata")}
    seen: dict[str, dict[str, object]] = {}
    for b in json.loads(wd_json.read_text(encoding="utf-8"))["results"]["bindings"]:
        qid = b["u"]["value"].rsplit("/", 1)[-1]
        m = POINT.search(b["coord"]["value"])
        if qid in seen or not m or NOT_CAMPUS.match(b["label"]["value"].strip()):
            continue
        lng, lat = float(m.group(1)), float(m.group(2))
        code = locate(lat, lng, districts, shapes)
        if code is None:
            continue  # outside Indonesia or a bad coordinate
        seen[qid] = {
            "wikidata": qid,
            "name": " ".join(b["label"]["value"].split()),
            "district_code": code,
            "lat": round(lat, 6),
            "lng": round(lng, 6),
        }
    by_code = {str(d["code"]): d for d in districts}
    counts: dict[str, int] = {}
    for c in seen.values():
        counts[str(c["name"])] = counts.get(str(c["name"]), 0) + 1
    for c in seen.values():
        if counts[str(c["name"])] > 1:  # same name in two cities: say which one
            c["name"] = f"{c['name']} ({by_code[str(c['district_code'])]['city_name']})"
    next_id = max(ids.values(), default=0) + 1
    for qid in sorted(seen, key=lambda q: int(q[1:])):
        if qid not in ids:
            ids[qid] = next_id
            next_id += 1
        seen[qid]["id"] = ids[qid]
    if next_id > 32767:
        raise SystemExit("campus ids exceed smallint")
    return sorted(seen.values(), key=lambda c: int(c["id"]))  # type: ignore[call-overload]


def write(name: str, fields: list[str], data: list[dict[str, object]]) -> None:
    with (HERE / name).open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields, lineterminator="\n")
        w.writeheader()
        w.writerows(data)
    print(f"{name}: {len(data)} rows")


WEB_REF = HERE.parents[1] / "apps" / "web" / "public" / "ref"


def apply_aliases(path: Path) -> None:
    aliases: dict[str, list[str]] = json.loads(path.read_text(encoding="utf-8"))
    with (HERE / "campuses.csv").open(encoding="utf-8", newline="") as f:
        data: list[dict[str, object]] = list(csv.DictReader(f))
    for r in data:
        r["aka"] = "|".join(aliases.get(str(r["wikidata"]), []))
    write("campuses.csv", ["id", "name", "district_code", "lat", "lng", "wikidata", "aka"], data)


def write_web_json() -> None:
    """The demo API in the browser reads the same reference data from apps/web/public/ref."""
    WEB_REF.mkdir(parents=True, exist_ok=True)

    def rows(name: str) -> list[dict[str, str]]:
        with (HERE / name).open(encoding="utf-8", newline="") as f:
            return list(csv.DictReader(f))

    out = {
        "majors": [{"id": int(r["id"]), "slug": r["slug"], "name": r["name"]} for r in rows("majors.csv")],
        "tags": [{"id": int(r["id"]), "slug": r["slug"], "label": r["label"], "kind": r["kind"]} for r in rows("tags.csv")],
        "districts": [
            {
                "code": r["code"],
                "name": r["name"],
                "city_name": r["city_name"],
                "province_name": r["province_name"],
                "lat": float(r["lat"]),
                "lng": float(r["lng"]),
            }
            for r in rows("districts.csv")
        ],
        "campuses": [
            {"id": int(r["id"]), "name": r["name"], "district_code": r["district_code"], "lat": float(r["lat"]), "lng": float(r["lng"])}
            for r in rows("campuses.csv")
        ],
    }
    aka = {r["id"]: r["aka"].split("|") for r in rows("campuses.csv") if r.get("aka")}
    (WEB_REF / "campus-aliases.json").write_text(json.dumps(aka, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    for name, data in out.items():
        (WEB_REF / f"{name}.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"public/ref/{name}.json: {len(data)} rows")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--web-only", action="store_true", help="only rewrite apps/web/public/ref/*.json from the CSVs")
    ap.add_argument("--wilayah", type=Path)
    ap.add_argument("--kec", type=Path)
    ap.add_argument("--campuses", type=Path)
    ap.add_argument("--aliases", type=Path, help="JSON from ALIAS_QUERY; fills the aka column of campuses.csv")
    a = ap.parse_args()
    if a.web_only or (a.aliases and not a.wilayah):
        if a.aliases:
            apply_aliases(a.aliases)
        return write_web_json()
    if not (a.wilayah and a.kec and a.campuses):
        ap.error("--wilayah, --kec and --campuses are required unless --web-only")
    districts, shapes = build_districts(a.wilayah, a.kec)
    campuses = build_campuses(a.campuses, districts, shapes)
    write("districts.csv", ["code", "name", "city_name", "province_name", "lat", "lng"], districts)
    write("campuses.csv", ["id", "name", "district_code", "lat", "lng", "wikidata"], campuses)
    if a.aliases:
        apply_aliases(a.aliases)
    write_web_json()


if __name__ == "__main__":
    main()
