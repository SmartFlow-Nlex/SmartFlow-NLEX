import type { NlexExit } from "./nlex-exits";

/**
 * Fuel stations you can reach from the NLEX mainline without leaving the
 * expressway — the service areas — between Balintawak and Sta. Ines.
 *
 * WHAT IS IN HERE, AND WHY ONLY THIS (sourcing rewritten 30 Nov 2026, OpenStreetMap only)
 *   Every fuel station OpenStreetMap maps within 120 m of the NLEX mainline between Balintawak and Sta. Ines
 *   (highway=services and amenity=fuel, Overpass, checked 30 Nov 2026), kept where a driver can reach it from NLEX
 *   itself: its driveways connect to the expressway through ramps and service roads only, without a public road.
 *   Eleven pass. Eight are mapped as NLEX service areas by name; Petron Lakeshore, Petron South Bocaue and Shell of
 *   Asia are mapped as fuel stations, and pass the same reach test. The Shell on the Tabang Spur Road is not on the
 *   mainline, which the sandbox models.
 *
 *   About fifteen more stations lie that close -- Flying V, Unioil, Uno Fuel, WilOil, Galaxi, Powerfill and a
 *   Shell in Valenzuela and Caloocan, a Petron near the Angeles exit, a Total on the Pulilan Regional Road. Their
 *   driveways open onto East Service Road, the Pulilan Regional Road and other public streets behind the
 *   expressway fence (the reach test fails), so reaching one means leaving NLEX, and none is here.
 *
 * WHERE EACH ONE IS
 *   Every coordinate is the OpenStreetMap service-area outline (or its fuel station). Each one lies 28-99 m from an
 *   NLEX carriageway, on its RIGHT -- traffic keeps right, so a service area on the right serves that direction --
 *   and that gives its `direction`. Shell's own locator lists exactly four NLEX Shells (NLT1-NLT4) and all four are
 *   here.
 *
 * KM-POSTS
 *   The sandbox draws each station at the position its coordinate projects to on the chain of exits the page already
 *   loads (placeFuelStations below), the same way the exits' own km-posts relate to their coordinates -- so if the
 *   exit km-posts change, the drawn position follows them, and the km it shows is that position. `kmAtBuild` is
 *   what that projection gave when this list was built, on the corridor's current scale (Balintawak at Km 12), and
 *   is used only if the projection cannot be made.
 *
 * NOT INCLUDED, DELIBERATELY
 *   Opening hours, prices, and food outlets — none of that is needed to place a
 *   station and all of it goes stale. And no visit counts: the warehouse has no
 *   record of who stops at a service area, which is why the sandbox's stopping
 *   share and dwell time are stated as assumptions (see facilities.ts).
 */

export type FuelStation = {
  id: string;
  /** Name as it appears on the service area. */
  name: string;
  /** Fuel brand at the pumps. */
  brand: string;
  /** Carriageway it serves. A northbound service area cannot be reached southbound. */
  direction: "NB" | "SB";
  /** Town the service area is in. */
  town: string;
  latitude: number;
  longitude: number;
  /** Corridor km computed from the coordinate when this list was built — fallback only. */
  kmAtBuild: number;
  /** OpenStreetMap element the coordinate came from. */
  osm: string;
  /* How the incident logs name it (location = 'TSF', sub_location). Matched by
     brand and place: the logs use the barangay where the public list uses the
     town — Burol is in Balagtas, Canumay in Valenzuela, Capaya beside Mexico. */
  recordName: string;
  note?: string;
};

export const FUEL_STATIONS: FuelStation[] = [
  // ── Northbound ────────────────────────────────────────────────────────────
  {
    id: "petron-marilao-nb", name: "Petron NLEX-Marilao", brand: "Petron", direction: "NB",
    town: "Marilao", latitude: 14.76458, longitude: 120.96309,
    kmAtBuild: 22.46, osm: "way/164559562", recordName: "Petron Marilao TSF",
    note: "Stopover expanded in 2012; OSM maps two pump areas inside the one service area.",
  },
  {
    id: "shell-balagtas-nb", name: "Shell NLEX North Balagtas", brand: "Shell", direction: "NB",
    town: "Balagtas", latitude: 14.83082, longitude: 120.90856,
    kmAtBuild: 32.15, osm: "way/82869577", recordName: "Shell Burol TSF",
    note: "Shell locator: SH NLT1 Northbound. Signed Km 31-32.",
  },
  {
    id: "petron-km42-nb", name: "Petron Km 42", brand: "Petron", direction: "NB",
    town: "Plaridel", latitude: 14.88538, longitude: 120.83553,
    kmAtBuild: 42.12, osm: "way/559644734", recordName: "Petron Plaridel TSF",
  },
  {
    id: "total-apalit-nb", name: "Total NLEX Northbound", brand: "Total", direction: "NB",
    town: "Apalit", latitude: 14.97705, longitude: 120.75919,
    kmAtBuild: 55.16, osm: "way/244987546", recordName: "Total TSF",
    note: "Address: 55 North Luzon Expressway, Sucad, Apalit.",
  },
  {
    id: "petron-lakeshore-nb", name: "Petron Km 71 Lakeshore", brand: "Petron", direction: "NB",
    town: "Mexico", latitude: 15.09468, longitude: 120.67,
    kmAtBuild: 71.43, osm: "way/164776379", recordName: "Petron Lakeshore TSF",
  },
  {
    id: "shell-mexico-haven-nb", name: "Shell Mobility Mexico Haven", brand: "Shell", direction: "NB",
    town: "Mexico", latitude: 15.1354, longitude: 120.63957,
    kmAtBuild: 77.0, osm: "relation/19628159", recordName: "Shell Capaya TSF",
    note: "Shell locator: SH NLT4 NB Mexico.",
  },

  // ── Southbound ────────────────────────────────────────────────────────────
  {
    id: "drive-dine-sb", name: "NLEX Drive & Dine", brand: "Phoenix", direction: "SB",
    town: "Valenzuela", latitude: 14.71833, longitude: 120.98662,
    kmAtBuild: 16.75, osm: "way/661214360", recordName: "Caltex Canumay TSF",
    note: "Formerly a standalone Caltex station.",
  },
  {
    id: "petron-bocaue-sb", name: "Petron NLEX South Bocaue", brand: "Petron", direction: "SB",
    town: "Bocaue", latitude: 14.82133, longitude: 120.92339,
    kmAtBuild: 30.24, osm: "way/82869538", recordName: "Petron Balagtas TSF",
  },
  {
    id: "shell-of-asia-sb", name: "Shell of Asia", brand: "Shell", direction: "SB",
    town: "Guiguinto", latitude: 14.85108, longitude: 120.87517,
    kmAtBuild: 36.39, osm: "way/164599452", recordName: "Shell Of Asia TSF",
    note: "Shell locator: SH NLT3 Guiguinto.",
  },
  {
    id: "mega-station-sb", name: "Mega Station", brand: "Caltex", direction: "SB",
    town: "San Fernando", latitude: 15.02967, longitude: 120.71629,
    kmAtBuild: 62.59, osm: "way/165284205", recordName: "Mega Caltex TSF",
    note: "Long signed as Caltex Mega Station.",
  },
  {
    id: "shell-mexico-sb", name: "Shell Mobility NLT2 Southbound", brand: "Shell", direction: "SB",
    town: "Mexico", latitude: 15.12924, longitude: 120.64374,
    kmAtBuild: 76.19, osm: "way/71079902", recordName: "Shell Capaya TSF",
    note: "Shell locator: SH NLT2 SBND Mexico. OSM tags the pumps KM 77.",
  },
];

export type PlacedFuelStation = FuelStation & {
  /** Position on the corridor's km scale, from the coordinate. */
  km: number;
};

/* Local flat projection in metres. Over ~80 km at this latitude the error is
   far below the width of a carriageway. */
const LAT0 = 14.95;
const KX = 111_320 * Math.cos((LAT0 * Math.PI) / 180);
const KY = 110_574;
const toXY = (lat: number, lon: number): [number, number] => [(lon - 120.8) * KX, (lat - LAT0) * KY];

/**
 * Corridor km for a coordinate: the nearest point on the exit-to-exit chain,
 * interpolated between the two exits' km-posts.
 */
export function corridorKmAt(lat: number, lon: number, exits: Pick<NlexExit, "km" | "latitude" | "longitude">[]): number | null {
  const chain = exits
    .filter((e) => Number.isFinite(e.latitude) && Number.isFinite(e.longitude))
    .slice()
    .sort((a, b) => a.km - b.km);
  if (chain.length < 2) return null;
  const [px, py] = toXY(lat, lon);
  let best: { d: number; km: number } | null = null;
  for (let i = 0; i < chain.length - 1; i++) {
    const [ax, ay] = toXY(chain[i].latitude, chain[i].longitude);
    const [bx, by] = toXY(chain[i + 1].latitude, chain[i + 1].longitude);
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy || 1e-9;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
    const d = Math.hypot(px - ax - t * dx, py - ay - t * dy);
    if (!best || d < best.d) best = { d, km: chain[i].km + t * (chain[i + 1].km - chain[i].km) };
  }
  return best ? Math.round(best.km * 100) / 100 : null;
}

/** Every station with its position on the corridor's km scale, south to north. */
export function placeFuelStations(exits: Pick<NlexExit, "km" | "latitude" | "longitude">[]): PlacedFuelStation[] {
  return FUEL_STATIONS.map((s) => ({ ...s, km: corridorKmAt(s.latitude, s.longitude, exits) ?? s.kmAtBuild }))
    .sort((a, b) => a.km - b.km);
}
