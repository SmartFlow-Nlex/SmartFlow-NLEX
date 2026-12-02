/**
 * Extractors — Barrel Export
 * All data source extractors in one place.
 *
 * Only file uploads run today, and they read the file directly (parser.ts). The
 * weather, Waze and events extractors are NOT IN USE (2 Dec 2026): those sources
 * reach the warehouse without the gates (see the note at the top of ../index.ts).
 */
export { extractFromFile } from "./file.extractor.js";
export { extractFromWeatherApi } from "./weather.extractor.js";
export { extractFromWazeJams, extractFromWazeAlerts, extractFromWazeHistorical } from "./waze.extractor.js";
export { extractFromEvents } from "./events.extractor.js";
export type { SourceType, ExtractionResult } from "./types.js";
