/**
 * ETL Classifier — Auto-detects the dataset type by analyzing column headers
 */
import type { RawRow } from "./parser.js";

export type DatasetType =
  | "toll_hourly"
  | "traffic_volume"
  | "road_crash"
  | "stalled_vehicle"
  | "motorcycle_crash"
  | "emissions"
  | "accident_data"
  | "breakdown_data"
  | "unknown";

export interface ClassifyResult {
  type: DatasetType;
  confidence: number; // 0-1
  reason: string;
}

// Column signature patterns for each dataset type
export const TRAFFIC_SIGNALS = ["toll_plaza", "plaza", "vehicle_class", "direction", "h00", "h01", "h02", "h03"];
export const ROAD_CRASH_SIGNALS = ["cause_of_accident", "type_of_accident", "no_of_vehicles_involved", "injuries_male", "fatalities_male"];
export const STALLED_SIGNALS = ["vehicle_cause", "assistance_rendered", "entry_point", "driver_gender"];
export const MOTORCYCLE_SIGNALS = ["cause_of_accident", "type_of_accident", "rider"];
export const EMISSION_SIGNALS = ["co2_grams", "co_grams", "no2_grams", "pm25_grams", "pm10_grams", "methodology_tier"];
export const EMISSION_AQI_SIGNALS = ["aqi", "co", "no2", "o3", "so2", "pm2_5", "pm10"];
// Header normalization lowercases and strips separators but does NOT split
// camelCase, so "EventNumber"/"StartKM"/"TypeOfEvent" arrive as a single
// run-together token ("eventnumber"/"startkm"/"typeofevent") — these signals
// are written against that exact normalized form, not a guessed snake_case.
export const ACCIDENT_DATA_SIGNALS = ["typeofevent", "numberofinjured", "numberoffatality", "blockagecleared", "sitecleared", "damagetoproperty"];
export const BREAKDOWN_DATA_SIGNALS = ["sloop", "platenumber", "vehicleclass", "troubledescription", "deployments", "typeofvehicle"];

/* Hourly toll transactions, one row per entry plaza x exit plaza x hour: the
 * layout of nlex_traffic_hourly_<year>.csv, which the traffic record is built
 * from (toll-hourly.ts). Matched on every column the loader reads, not on a
 * score: a file with half of them would aggregate into nonsense. The numeric
 * plaza codes (exit_plaza, entry_plaza) are not needed, so not required. */
export const TOLL_HOURLY_REQUIRED = ["date", "hour", "exit_plaza_name", "entry_plaza_name", "class_1", "class_2", "class_3", "total"];
const TOLL_HOURLY_ALL = [...TOLL_HOURLY_REQUIRED, "exit_plaza", "entry_plaza"];

/* The columns each layout cannot be loaded without (2 Dec 2026). The signatures above say WHAT a file is (two
 * matching columns are enough); these say whether it can be loaded at all. A file missing one used to pass Gate 2
 * and then lose every row at Gate 3 or 4 ("Missing location value." on each row) without naming the missing
 * column. Each inner list is a set of alternatives, any one of which will do. They are exactly the columns
 * cleaner.ts and transformer.ts read before keeping a row, so no file that loads today is refused here. */
export const REQUIRED_COLUMNS: Partial<Record<DatasetType, string[][]>> = {
  road_crash: [["date"], ["location"]],
  motorcycle_crash: [["date"], ["location"]],
  stalled_vehicle: [["date"], ["location"]],
  accident_data: [["event_start_date"], ["startkm"]],
  breakdown_data: [["event_encoded_date"], ["startkm"]],
  // cleanEmissions reads timestamp_utc, else date, else timestamp.
  emissions: [["timestamp_utc", "date", "timestamp"]],
};

/** The required columns (REQUIRED_COLUMNS) a file of this type lacks, as names to show ("a (or b)"). */
export function missingRequiredColumns(type: DatasetType, headers: string[]): string[] {
  const have = new Set(headers);
  return (REQUIRED_COLUMNS[type] ?? [])
    .filter((options) => !options.some((col) => have.has(col)))
    .map((options) => (options.length === 1 ? options[0] : `${options[0]} (or ${options.slice(1).join(", ")})`));
}

function countMatches(headers: string[], signals: string[]): number {
  const headerSet = new Set(headers);
  return signals.filter((s) => headerSet.has(s)).length;
}

/**
 * Classify a dataset based on its column headers
 */
export function classifyDataset(headers: string[], sampleRows: RawRow[]): ClassifyResult {
  const h = headers.map((s) => s.toLowerCase().trim());

  if (TOLL_HOURLY_REQUIRED.every((col) => h.includes(col))) {
    const matched = countMatches(h, TOLL_HOURLY_ALL);
    return {
      type: "toll_hourly",
      confidence: matched / TOLL_HOURLY_ALL.length,
      reason: `Detected 'toll_hourly': hourly toll transactions by entry and exit plaza (the nlex_traffic_hourly layout), ${matched}/${TOLL_HOURLY_ALL.length} columns.`,
    };
  }

  // Score each type
  const scores: { type: DatasetType; score: number; total: number }[] = [
    { type: "traffic_volume", score: countMatches(h, TRAFFIC_SIGNALS), total: TRAFFIC_SIGNALS.length },
    { type: "road_crash", score: countMatches(h, ROAD_CRASH_SIGNALS), total: ROAD_CRASH_SIGNALS.length },
    { type: "stalled_vehicle", score: countMatches(h, STALLED_SIGNALS), total: STALLED_SIGNALS.length },
    { type: "emissions", score: countMatches(h, EMISSION_SIGNALS), total: EMISSION_SIGNALS.length },
    { type: "accident_data", score: countMatches(h, ACCIDENT_DATA_SIGNALS), total: ACCIDENT_DATA_SIGNALS.length },
    { type: "breakdown_data", score: countMatches(h, BREAKDOWN_DATA_SIGNALS), total: BREAKDOWN_DATA_SIGNALS.length },
  ];

  // Check for AQI-based emissions (OpenWeather style)
  const aqiScore = countMatches(h, EMISSION_AQI_SIGNALS);
  if (aqiScore >= 4) {
    scores.push({ type: "emissions", score: aqiScore, total: EMISSION_AQI_SIGNALS.length });
  }

  // Check for motorcycle crash (subset of road crash but with rider columns)
  const motorcycleScore = countMatches(h, MOTORCYCLE_SIGNALS);
  if (motorcycleScore >= 2 && h.some((col) => col.includes("rider") || col.includes("motorcycle"))) {
    scores.push({ type: "motorcycle_crash", score: motorcycleScore + 1, total: MOTORCYCLE_SIGNALS.length });
  }

  // Sort by score descending
  scores.sort((a, b) => b.score - a.score);
  const best = scores[0];

  if (best.score === 0) {
    return {
      type: "unknown",
      confidence: 0,
      reason: `Could not match any known dataset type. Columns found: [${h.join(", ")}]`,
    };
  }

  // Minimum threshold: at least 2 matching columns
  if (best.score < 2) {
    return {
      type: "unknown",
      confidence: best.score / best.total,
      reason: `Only ${best.score} column(s) matched '${best.type}'. Need at least 2 for classification. Columns: [${h.join(", ")}]`,
    };
  }

  const confidence = Math.min(best.score / best.total, 1);

  const missing = missingRequiredColumns(best.type, h);
  if (missing.length > 0) {
    return {
      type: "unknown",
      confidence,
      reason: `Looks like '${best.type}' (${best.score}/${best.total} matching columns) but cannot be loaded: missing required column${missing.length === 1 ? "" : "s"} ${missing.join(", ")}. Columns found: [${h.join(", ")}]`,
    };
  }

  return {
    type: best.type,
    confidence,
    reason: `Detected '${best.type}' with ${best.score}/${best.total} matching columns (${(confidence * 100).toFixed(0)}% confidence).`,
  };
}
