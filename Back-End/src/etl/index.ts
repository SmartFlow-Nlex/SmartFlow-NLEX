/**
 * ETL Pipeline — Unified Orchestrator
 *
 * The entry point for FILES uploaded on the Data Management page. Every upload
 * passes through the same gates, and each gate's result is shown on the page:
 *
 *   Parse → Classify → Clean → Transform → Load (bronze, then silver; toll files: gold)
 *     ↑         ↑         ↑         ↑
 *   Gate 1    Gate 2    Gate 3    Gate 4
 *   Gate 1  Source Availability & Schema Check: the file opens and has rows.
 *   Gate 2  Dataset Identification & Required Columns: which layout it is, and
 *           whether it has the columns that layout cannot load without.
 *   Gate 3  NLEX Corridor Filter & Referential Integrity: rows off the 20 NLEX
 *           exits / corridor km, with bad dates, or after the record's end are
 *           set aside with a reason (3b: the dates chosen, complete days).
 *   Gate 4  Schema Transformation & Business Rule Enforcement: rows mapped to
 *           the warehouse table.
 *
 * Architecture: Medallion (Bronze → Silver → Gold). A load writes bronze and
 * publishes the same rows to the silver tables the dashboards read
 * (publish.ts); hourly toll files go straight to the gold traffic record
 * (toll-hourly.ts). Every load is one transaction, and a "check" runs every
 * step and rolls it back.
 *
 * NOT through these gates (2 Dec 2026): the live sources. Waze arrives through
 * an AWS Lambda (waze-live-ingest, every 2 minutes) that writes bronze/silver
 * itself; weather through the hourly Windows task; arena events through a
 * scraper outside this repo. runApiPipeline() below and ./extractors were built
 * for routing those through the gates, but nothing calls them.
 */
import { parseFile, type ParseResult } from "./parser.js";
import { classifyDataset, type ClassifyResult, type DatasetType } from "./classifier.js";
import { cleanData, recordDay, type CleanResult } from "./cleaner.js";
import { transformData, type TransformResult } from "./transformer.js";
import { loadData, type LoadResult } from "./loader.js";
import type { Published } from "./publish.js";
import type { TollProfile, UploadComparison } from "./compare.js";
import { screenDays, type DayScreen, type DayWindow } from "./day-screen.js";
import { aggregateTollHourly, loadCutoff, loadTollHourly, type TollHourlyAggregate } from "./toll-hourly.js";
import { aggregateTir, isTirFile, readLevelAdjustment, type TirStats } from "./toll-tir.js";
import type { ExtractionResult, SourceType } from "./extractors/types.js";
import { attachUndo, expireOldUndo } from "./undo.js";
import { saveUploadRecordInDb } from "../services/upload.service.js";
import { scriptActor, writeAudit, type Actor } from "../services/audit.js";

export interface PipelineResult {
  success: boolean;
  /** True for a check: every step ran, and nothing was kept. */
  dryRun: boolean;
  filename: string;
  fileFormat: string;
  source: SourceType;
  datasetType: DatasetType;
  classification: ClassifyResult;
  totalRowsParsed: number;
  rowsAccepted: number;
  rowsRejected: number;
  /** Rows written: new rows in the destination table. */
  rowsInserted: number;
  /** Rows that replaced an existing record with the same key. */
  rowsUpdated: number;
  /** Rows the warehouse already held: not written twice. */
  rowsAlreadyLoaded: number;
  /** Rows the database refused, with reasons in loadErrors. */
  rowsFailed: number;
  rowsSkippedTransform: number;
  /** The table the upload lands in, and the ones it is published on to. */
  destination: string | null;
  published: Published[];
  /** The file against what the warehouse already holds for the same keys ("is this the right file?"). */
  comparison: UploadComparison | null;
  /** Toll files: every day from the file's first to its last, loaded / held back / missing / outside the window. */
  dayScreen: DayScreen | null;
  /** Toll files: the file against the same period a year earlier. */
  profile: TollProfile | null;
  /** The committed load's undo journal (undo.ts); null for a check or a failed load. */
  undoBatch: number | null;
  /** The data_uploads row a load (or a failed load) was recorded as; null for a check, or if it could not be saved. */
  uploadId?: number | null;
  rejectedSample: { row: Record<string, any>; reason: string }[];
  loadErrors: string[];
  parseErrors: string[];
  warnings: string[];
  durationMs: number;
  pipelineGates: PipelineGateLog[];
}

/** Logs which validation gates the data passed through */
export interface PipelineGateLog {
  gate: string;
  passed: boolean;
  details: string;
  /** Passed, but something to look at before trusting the load (e.g. most rows set aside). Shown as "CHECK". */
  warning?: string;
}

/** Gate 2's name on the page. Was "Field Completeness & Data Type Conformity", which it never checked: it
 *  identifies the layout from the columns, and (since 2 Dec 2026) requires the ones the layout needs. */
const GATE_2 = "Gate 2 — Dataset Identification & Required Columns";

/** Above this share of a file's rows set aside as non-NLEX or invalid, Gate 3 passes with a warning: so many
 *  failing usually means the wrong file, or a layout change, not a few bad rows. */
const SET_ASIDE_WARN_SHARE = 0.2;

export interface PipelineOptions {
  /** Run every step, then roll the load back. */
  dryRun?: boolean;
  /** Load only the days from..to (inclusive, YYYY-MM-DD); either end may be left open. */
  window?: DayWindow | null;
  /** Who ran it, for the Audit Log: the signed-in user from the upload route, a script actor
   *  (services/audit.ts scriptActor) from the command line. Left out, the running script is named. */
  actor?: Actor;
  /** Ties the entry to the request that ran it (services/audit.ts requestIdOf). */
  requestId?: string;
  /** More for the entry's details, e.g. { requested_by } from a script. */
  auditDetails?: Record<string, unknown>;
}

const n = (v: number) => v.toLocaleString("en-US");
/** "1 row", "2 rows". */
const rows = (v: number) => `${n(v)} ${v === 1 ? "row" : "rows"}`;

// ── PIPELINE: File Upload ────────────────────────────────────────────

/**
 * Run the full ETL pipeline on a file, record a load in data_uploads with its undo journal, and write the
 * Audit Log entry: upload.checked, upload.loaded or upload.failed.
 *
 * The record and the entry are written HERE, not by the caller (17 Nov 2026 audit). The upload route did
 * both itself, so loads run from scripts bypassed them: uploads #59-62 and #67-70 (the 24 Oct reload) have
 * no entry at all, and #71 was logged under a made-up "system:" user. Whoever calls this now gets the same
 * record and entry as the page, under the actor passed in (the signed-in user from the route, a script actor
 * from the command line; left out, the running script is named). Callers must not record the upload or
 * write the entry again.
 */
export async function runPipeline(filePath: string, originalFilename: string, opts: PipelineOptions = {}): Promise<PipelineResult> {
  const actor = opts.actor ?? scriptActor();
  const t0 = Date.now();
  let result: PipelineResult;
  try {
    result = await runFilePipeline(filePath, originalFilename, opts);
  } catch (e: any) {
    // The attempt is recorded even when the pipeline itself throws; the error still reaches the caller.
    await recordEntry(actor, opts, {
      action: opts.dryRun ? "upload.checked" : "upload.failed",
      entityId: null,
      target: `file:${originalFilename}`,
      toStatus: null,
      outcome: "failed",
      durationMs: Date.now() - t0,
      details: { filename: originalFilename, reason: String(e?.message ?? e).replace(/[a-z0-9.-]+\.rds\.amazonaws\.com(:\d+)?/gi, "<database>").slice(0, 300) },
    });
    throw e;
  }

  // A check changes nothing, so it is not recorded as an upload.
  let uploadId: number | null = null;
  if (!opts.dryRun) {
    const rec = await saveUploadRecordInDb(
      originalFilename,
      result.rowsInserted + result.rowsUpdated,
      result.datasetType,
      result.success ? "processed" : "failed",
    );
    uploadId = rec ? Number(rec.id) : null;
    // The load's undo journal belongs to this upload; journals beyond the latest few are dropped.
    if (uploadId && result.undoBatch) {
      try {
        await attachUndo(result.undoBatch, uploadId);
        await expireOldUndo();
      } catch (e: any) {
        console.error("[ETL] Could not record the upload's undo journal:", e.message);
      }
    }
  }

  // The audit log: a check, a load or a failed upload, with what it did and how long it took.
  const flagged = result.comparison?.kind === "toll" ? result.comparison.flagged : undefined;
  const d = result.dayScreen;
  await recordEntry(actor, opts, {
    action: opts.dryRun ? "upload.checked" : result.success ? "upload.loaded" : "upload.failed",
    entityId: uploadId,
    target: uploadId ? `upload:${uploadId}` : `file:${originalFilename}`,
    toStatus: opts.dryRun ? null : result.success ? "processed" : "failed",
    outcome: result.success ? (opts.dryRun ? "passed" : "success") : "failed",
    durationMs: result.durationMs,
    details: {
      filename: originalFilename,
      layout: result.datasetType,
      rows_in_file: result.totalRowsParsed,
      rows_written: result.rowsInserted,
      rows_updated: result.rowsUpdated,
      rows_set_aside: result.rowsRejected,
      rows_refused: result.rowsFailed,
      ...(opts.window ? { dates_chosen: opts.window } : {}),
      ...(d ? { days_loaded: d.loaded, days_held_back: d.held, days_missing: d.missing } : {}),
      ...(flagged !== undefined ? { plaza_days_flagged: flagged } : {}),
      ...(result.undoBatch ? { undo_batch: result.undoBatch } : {}),
      ...(result.success ? {} : { reason: (result.parseErrors[0] ?? result.loadErrors[0] ?? result.classification.reason ?? "").slice(0, 300) }),
    },
  });
  return { ...result, uploadId };
}

/** One upload entry in the Audit Log. Never fails the load it records: a failed write is only logged. */
async function recordEntry(
  actor: Actor,
  opts: PipelineOptions,
  e: { action: string; entityId: number | null; target: string; toStatus: string | null; outcome: string; durationMs: number; details: Record<string, unknown> },
): Promise<void> {
  try {
    await writeAudit(
      actor,
      {
        action: e.action,
        module: "data_management",
        entityType: "upload",
        entityId: e.entityId,
        target: e.target,
        toStatus: e.toStatus,
        outcome: e.outcome,
        durationMs: e.durationMs,
        details: { ...e.details, ...(opts.auditDetails ?? {}) },
      },
      opts.requestId,
    );
  } catch (err: any) {
    console.error(`[audit] could not record ${e.action}:`, err?.message ?? err);
  }
}

/**
 * The pipeline itself: Source Layer → Extract Layer → Transform Layer → Load & Data Warehouse Layer.
 * Only runPipeline calls it, so every file load is recorded and audited.
 */
async function runFilePipeline(filePath: string, originalFilename: string, opts: PipelineOptions): Promise<PipelineResult> {
  const start = Date.now();
  const gates: PipelineGateLog[] = [];

  /* NLEX's own hourly export (TrxDate, Trx_Hour, Entry_Plaza, Exit_Plaza, Bound, Class, Trx_Count) is ~9.5
     million rows a year: read as a stream, never parsed whole (toll-tir.ts). */
  if (isTirFile(filePath)) return runTirPipeline(filePath, originalFilename, gates, start, opts);

  // ── Validation Gate 1: Source Availability ──
  const parsed: ParseResult = parseFile(filePath, originalFilename);
  gates.push({
    gate: "Gate 1 — Source Availability & Schema Check",
    passed: parsed.parseErrors.length === 0 && parsed.rows.length > 0,
    details: parsed.parseErrors.length > 0
      ? `Parse errors: ${parsed.parseErrors.join("; ")}`
      : `Successfully parsed ${n(parsed.rows.length)} rows from ${parsed.detectedFormat} file.`,
  });

  if (parsed.parseErrors.length > 0 || parsed.rows.length === 0) {
    return buildFailResult(originalFilename, parsed.detectedFormat, "file_upload", "unknown", gates, parsed.parseErrors, start, opts, parsed.rows.length);
  }

  // Continue through shared core
  return runSharedPipeline({
    source: "file_upload",
    sourceName: originalFilename,
    rows: parsed.rows,
    headers: parsed.headers,
    extractionErrors: parsed.parseErrors,
    metadata: { detectedFormat: parsed.detectedFormat },
  }, gates, start, opts);
}

// ── PIPELINE: API Sources ────────────────────────────────────────────

/**
 * Run the ETL pipeline on data extracted from an API source, through the shared
 * Validation Gates 2–4.
 *
 * NOT IN USE (2 Dec 2026): nothing calls this. The live sources reach the
 * warehouse without it (Waze: the AWS Lambda; weather: the Windows task;
 * events: the scraper). Kept so an API source can be routed through the gates
 * later; see the note at the top of this file.
 */
export async function runApiPipeline(extraction: ExtractionResult): Promise<PipelineResult> {
  const start = Date.now();
  const gates: PipelineGateLog[] = [];

  // ── Validation Gate 1: Source Availability ──
  gates.push({
    gate: "Gate 1 — Source Availability & Schema Check",
    passed: extraction.extractionErrors.length === 0 && extraction.rows.length > 0,
    details: extraction.extractionErrors.length > 0
      ? `Extraction errors: ${extraction.extractionErrors.join("; ")}`
      : `Successfully extracted ${extraction.rows.length} rows from ${extraction.sourceName}.`,
  });

  if (extraction.extractionErrors.length > 0 || extraction.rows.length === 0) {
    return buildFailResult(
      extraction.sourceName, "api", extraction.source, "unknown",
      gates, extraction.extractionErrors, start, {}, extraction.rows.length
    );
  }

  return runSharedPipeline(extraction, gates, start, {});
}

// ── SHARED CORE PIPELINE ─────────────────────────────────────────────

/**
 * The shared ETL core that ALL sources converge into.
 * Runs Validation Gates 2–4, then Transform, Load and Publish.
 */
async function runSharedPipeline(
  extraction: ExtractionResult,
  gates: PipelineGateLog[],
  start: number,
  opts: PipelineOptions,
): Promise<PipelineResult> {
  const format = extraction.metadata?.detectedFormat ?? "api";

  // ── Validation Gate 2: Dataset Identification & Required Columns ──
  const classification: ClassifyResult = classifyDataset(extraction.headers, extraction.rows.slice(0, 5));
  gates.push({
    gate: GATE_2,
    passed: classification.type !== "unknown",
    details: classification.reason,
  });

  if (classification.type === "unknown") {
    return buildFailResult(extraction.sourceName, format, extraction.source, "unknown", gates, [classification.reason], start, opts, extraction.rows.length);
  }

  // Hourly toll transactions aggregate into the warehouse's traffic record
  // rather than mapping row for row into one table: toll-hourly.ts.
  if (classification.type === "toll_hourly") {
    return runTollHourlyPipeline(extraction, classification, gates, start, opts);
  }

  /* The old wide traffic layout (one column per hour) used to load into
     bronze.nlex_traffic_volume, which no dashboard reads: every traffic page
     and model is built from gold.fact_traffic_hourly. An upload that
     "succeeds" into a table nobody reads is worse than a refusal. */
  if (classification.type === "traffic_volume") {
    const why =
      "Not loaded: this is the old wide traffic layout (a column per hour), which only ever reached bronze.nlex_traffic_volume, " +
      "a table no dashboard reads. The traffic record is built from hourly toll files: one row per entry plaza, exit plaza and hour " +
      "(date, hour, exit_plaza, entry_plaza, entry_plaza_name, class_1, class_2, class_3, total, exit_plaza_name).";
    gates.push({ gate: "Gate 3 — NLEX Corridor Filter & Referential Integrity", passed: false, details: why });
    return buildFailResult(extraction.sourceName, format, extraction.source, classification.type, gates, [why], start, opts, extraction.rows.length);
  }

  // ── Validation Gate 3: NLEX Corridor Filter & Referential Integrity ──
  const cleaned: CleanResult = cleanData(extraction.rows, classification.type);
  // Rows the corridor and value checks set aside: counted now, before the date rules below add the held-back ones,
  // which are expected (new data past the record's end) and must not trigger the warning.
  const invalidCount = cleaned.rejected.length;

  /* The corridor record ends on RECORD_END (toll-hourly.ts): a file's rows
     after it are held back, the same rule the traffic record follows, so
     incidents, events and emissions cover the days traffic does. Only for
     uploads: live feeds run on, and air quality is not part of the record. */
  const held: string[] = [];
  if (extraction.source === "file_upload") {
    const cutoff = loadCutoff();
    let late = 0;
    let outside = 0;
    const win = opts.window;
    const kept = [];
    for (const row of cleaned.accepted) {
      const day = recordDay(row, classification.type);
      if (day && win && ((win.from && day < win.from) || (win.to && day > win.to))) {
        outside++;
        continue;
      }
      if (day && day > cutoff.date) {
        late++;
        if (cleaned.rejected.length < 5000) {
          cleaned.rejected.push({
            row,
            reason: cutoff.why === "today"
              ? `dated after today (${cutoff.date}): not yet observed`
              : `dated after ${cutoff.date}, where the corridor's record ends`,
          });
        }
      } else kept.push(row);
    }
    cleaned.accepted = kept;
    if (outside > 0) {
      held.push(`${rows(outside)} outside the dates chosen to load (${win?.from ?? "start"} to ${win?.to ?? "end"}) left out`);
    }
    if (late > 0) {
      held.push(`${rows(late)} dated after ${cutoff.date} held back: ${cutoff.why === "today" ? "that is today" : "the corridor's record ends there"}`);
    }
  }
  const rejectedCount = extraction.rows.length - cleaned.accepted.length;
  const invalidShare = extraction.rows.length > 0 ? invalidCount / extraction.rows.length : 0;
  gates.push({
    gate: "Gate 3 — NLEX Corridor Filter & Referential Integrity",
    passed: cleaned.accepted.length > 0,
    details: `Accepted: ${n(cleaned.accepted.length)} | Rejected: ${n(rejectedCount)} (non-NLEX, invalid or after the record's end).${[...cleaned.warnings, ...held].length ? " " + [...cleaned.warnings, ...held].join(" ") : ""}`,
    // Only when something still loads: a gate with nothing accepted has already failed.
    ...(cleaned.accepted.length > 0 && invalidShare > SET_ASIDE_WARN_SHARE
      ? { warning: `${Math.round(invalidShare * 100)}% of the file's rows were set aside as non-NLEX or invalid. Check that this is the right file before loading it (the reasons are under "Rows set aside").` }
      : {}),
  });

  // ── Validation Gate 4: Schema Transformation & Business Rules ──
  const transformed: TransformResult = transformData(cleaned.accepted, classification.type);
  gates.push({
    gate: "Gate 4 — Schema Transformation & Business Rule Enforcement",
    passed: transformed.rows.length > 0,
    details: `Transformed ${n(transformed.rows.length)} rows for '${transformed.tableName}'. Skipped: ${n(transformed.skipped)}.`,
  });

  // ── Load into bronze, publish to silver ──
  const loaded: LoadResult = await loadData(transformed, { dryRun: opts.dryRun, datasetType: classification.type });
  const kept = loaded.committed || (opts.dryRun && loaded.errors.length === 0);
  const pub = loaded.published.map((p) => `${n(p.rows)} published to ${p.table}`);
  const counts = [
    `${rows(loaded.rowsInserted)} new`,
    loaded.rowsUpdated ? `${n(loaded.rowsUpdated)} updated` : null,
    loaded.rowsAlreadyLoaded ? `${n(loaded.rowsAlreadyLoaded)} already in the warehouse` : null,
    loaded.rowsFailed ? `${n(loaded.rowsFailed)} refused by the database` : null,
  ].filter(Boolean).join(", ");
  gates.push({
    gate: opts.dryRun ? "Load — Check only (rolled back, nothing written)" : "Load — Data Warehouse (bronze, then silver)",
    passed: Boolean(kept) && loaded.rowsFailed === 0,
    details: loaded.errors.length
      ? loaded.errors.join(" ")
      : `${opts.dryRun ? "Would write" : "Wrote"} ${counts} in '${loaded.tableName}'${pub.length ? `; ${pub.join("; ")}` : ""} (${(loaded.durationMs / 1000).toFixed(1)} s).`,
  });

  const warnings = [...cleaned.warnings, ...held];
  if (loaded.rowsAlreadyLoaded > 0) {
    warnings.push(`${rows(loaded.rowsAlreadyLoaded)} already in the warehouse (same record key), not written twice.`);
  }
  if (classification.type === "stalled_vehicle" && kept) {
    warnings.push("Stalled vehicles are read directly from public.nlex_stalled_vehicles: no publish step is needed.");
  }

  return {
    success: Boolean(kept) && loaded.errors.length === 0,
    dryRun: Boolean(opts.dryRun),
    filename: extraction.sourceName,
    fileFormat: format,
    source: extraction.source,
    datasetType: classification.type,
    classification,
    totalRowsParsed: extraction.rows.length,
    rowsAccepted: cleaned.accepted.length,
    rowsRejected: rejectedCount,
    rowsInserted: loaded.rowsInserted,
    rowsUpdated: loaded.rowsUpdated,
    rowsAlreadyLoaded: loaded.rowsAlreadyLoaded,
    rowsFailed: loaded.rowsFailed,
    rowsSkippedTransform: transformed.skipped,
    destination: loaded.tableName,
    published: loaded.published,
    comparison: loaded.comparison,
    dayScreen: null,
    profile: null,
    undoBatch: loaded.undoBatch,
    rejectedSample: cleaned.rejected.slice(0, 10),
    loadErrors: [...loaded.errors, ...loaded.failures],
    parseErrors: extraction.extractionErrors,
    warnings,
    durationMs: Date.now() - start,
    pipelineGates: gates,
  };
}

// ── Hourly toll transactions ─────────────────────────────────────────

/**
 * Gates 3 and 4 and the load for an nlex_traffic_hourly file. Same gates as
 * every other dataset, so the page reads the same; what differs is that the
 * rows are aggregated to the warehouse grain and replace the days they cover
 * in four tables at once (see toll-hourly.ts).
 */
async function runTollHourlyPipeline(
  extraction: ExtractionResult,
  classification: ClassifyResult,
  gates: PipelineGateLog[],
  start: number,
  opts: PipelineOptions,
): Promise<PipelineResult> {
  const agg = aggregateTollHourly(extraction.rows);
  return finishTollHourly(agg, extraction.sourceName, extraction.metadata?.detectedFormat ?? "csv", extraction.source, classification, gates, start, opts, extraction.rows.length, []);
}

/**
 * NLEX's own hourly export: Gate 1 and 2 from its header, the client's rules applied while it streams in
 * (toll-tir.ts), then the same Gates 3-4 and load as every toll file.
 */
async function runTirPipeline(filePath: string, originalFilename: string, gates: PipelineGateLog[], start: number, opts: PipelineOptions): Promise<PipelineResult> {
  const adjust = await readLevelAdjustment();
  let agg: TollHourlyAggregate, stats: TirStats;
  try {
    ({ agg, stats } = aggregateTir(filePath, adjust));
  } catch (e: any) {
    gates.push({ gate: "Gate 1 — Source Availability & Schema Check", passed: false, details: `Could not read the file: ${e.message}` });
    return buildFailResult(originalFilename, "csv", "file_upload", "toll_hourly", gates, [e.message], start, opts, 0);
  }
  gates.push({
    gate: "Gate 1 — Source Availability & Schema Check",
    passed: stats.lines > 0,
    details: `Read ${n(stats.lines)} rows from NLEX's hourly toll export (${stats.year ?? "no year"}), streamed: the file is never held whole.`,
  });
  const classification: ClassifyResult = {
    type: "toll_hourly",
    confidence: 1,
    reason: "Detected NLEX's hourly toll export (TrxDate, Trx_Hour, Entry_Plaza, Exit_Plaza, Bound, Class, Trx_Count): one row per entry plaza, exit plaza, hour and class, plaza codes named from the earlier files and the client's plaza reference (23 Oct 2026).",
  };
  gates.push({ gate: GATE_2, passed: true, details: classification.reason });

  const rules: string[] = [];
  if (stats.class0) rules.push(`${rows(stats.class0)} of Class 0 (${n(stats.trips.class0)} trips) disregarded, as the client advised`);
  if (stats.entryZero) rules.push(`${rows(stats.entryZero)} with entry plaza 0 (${n(stats.trips.entryZero)} trips) kept: no entry recorded, usually an RFID read at a barrier (client, 23 Oct 2026)`);
  if (stats.samePlaza) rules.push(`${rows(stats.samePlaza)} with the same entry and exit plaza (${n(stats.trips.samePlaza)} trips) kept: valid trips, cash or RFID (client, 23 Oct 2026)`);
  if (stats.otherExpressway) rules.push(`${rows(stats.otherExpressway)} paid at SCTEX, SFEX or NLEX Connector plazas (${n(stats.trips.otherExpressway)} trips) held back: not NLEX exit transactions (client's plaza reference)`);
  if (stats.badClass) rules.push(`${rows(stats.badClass)} with no readable class rejected`);
  if (stats.spill) rules.push(`${rows(stats.spill)} dated in ${stats.spillYears.join(", ")} held back: this file is ${stats.year}, and a few stray rows would replace those days' whole record`);
  if (stats.adjusted) {
    const a = stats.adjusted;
    rules.push(`LEVEL ADJUSTED (the client cannot re-extract 2022-2024, 23 Oct 2026; the year is set to the level of his own daily files): ${n(a.rows)} rows paid at exits listed in gold.toll_level_adjustment for ${stats.year} were scaled by ${a.minFactor.toFixed(3)}-${a.maxFactor.toFixed(3)} (${n(Math.round(a.before))} trips as delivered, ${n(Math.round(a.after))} loaded). Delete those rows and load the file again to have it exactly as delivered`);
  }
  // NLEX's export holds every trip of every day it covers: it replaces those days whole.
  return finishTollHourly(agg, originalFilename, "csv", "file_upload", classification, gates, start, opts, stats.lines, rules, true);
}

async function finishTollHourly(
  agg: TollHourlyAggregate,
  sourceName: string,
  format: string,
  source: ExtractionResult["source"],
  classification: ClassifyResult,
  gates: PipelineGateLog[],
  start: number,
  opts: PipelineOptions,
  totalRows: number,
  rules: string[],
  replaceDays = false,
): Promise<PipelineResult> {
  const extraction = { sourceName, source, rows: { length: totalRows }, extractionErrors: [] as string[] };
  const first = agg.dates[0];
  const last = agg.dates[agg.dates.length - 1];

  const held: string[] = [...rules];
  if (agg.heldBack.late > 0 && agg.lateDates) {
    held.push(`${rows(agg.heldBack.late)} dated ${agg.lateDates.first} to ${agg.lateDates.last} (${agg.lateDates.days} days) held back: they are after ${agg.cutoff.date}, ${agg.cutoff.why === "today" ? "today" : "where the corridor's record ends"}`);
  }
  if (agg.heldBack.offCorridorExit > 0) {
    held.push(`${rows(agg.heldBack.offCorridorExit)} whose exit is not one of the 20 NLEX exits (Lingunan, the SCTEX/TPLEX exits, unnamed codes) held back, as Lingunan always has been`);
  }
  if (agg.heldBack.malformed > 0) held.push(`${rows(agg.heldBack.malformed)} malformed, rejected`);
  gates.push({
    gate: "Gate 3 — NLEX Corridor Filter & Referential Integrity",
    passed: agg.rowsAccepted > 0,
    details: agg.rowsAccepted > 0
      ? `Accepted ${n(agg.rowsAccepted)} rows on ${agg.dates.length} days (${first} to ${last}).${held.length ? " " + held.join(". ") + "." : ""}`
      : `No row can be loaded. ${held.join(". ")}.`,
  });
  if (agg.rowsAccepted === 0) {
    return buildFailResult(extraction.sourceName, format, extraction.source, "toll_hourly", gates, held, start, opts, extraction.rows.length);
  }

  /* Which days may be loaded (day-screen.ts): the chosen dates only, and, for a file that replaces whole days, only
     complete days. A day left out here is never staged, so it cannot replace anything. */
  const screen = screenDays(agg, { window: opts.window, completeness: replaceDays });
  {
    const heldDays = screen.days.filter((d) => d.status === "held");
    const missingDays = screen.days.filter((d) => d.status === "missing");
    const parts: string[] = [];
    if (screen.window) parts.push(`Dates chosen: ${screen.window.from ?? "the file's start"} to ${screen.window.to ?? "the file's end"}; ${screen.outside} ${screen.outside === 1 ? "day" : "days"} outside them left out`);
    if (replaceDays) {
      parts.push(heldDays.length
        ? `${heldDays.length} incomplete ${heldDays.length === 1 ? "day" : "days"} held back, so they cannot replace a full day of record: ${heldDays.slice(0, 8).map((d) => `${d.date} (${d.reason})`).join("; ")}${heldDays.length > 8 ? `; and ${heldDays.length - 8} more` : ""}`
        : "Every day is complete: all 24 hours (bar toll-holiday hours), a usual volume for its weekday and the usual plazas");
    }
    if (missingDays.length) parts.push(`${missingDays.length} ${missingDays.length === 1 ? "day is" : "days are"} not in the file at all: ${missingDays.slice(0, 10).map((d) => d.date).join(", ")}${missingDays.length > 10 ? ", ..." : ""}`);
    parts.push(`${screen.loaded} ${screen.loaded === 1 ? "day" : "days"} to load`);
    gates.push({
      gate: replaceDays ? "Gate 3b — Day Completeness & Dates Chosen" : "Gate 3b — Dates Chosen",
      passed: agg.dates.length > 0,
      details: parts.join(". ") + ".",
    });
    if (heldDays.length) held.push(`${heldDays.length} incomplete ${heldDays.length === 1 ? "day" : "days"} held back (${heldDays.map((d) => d.date).join(", ")}): ask for them again rather than load part of a day`);
    if (missingDays.length) held.push(`${missingDays.length} ${missingDays.length === 1 ? "day" : "days"} missing from the file (${missingDays.map((d) => d.date).join(", ")})`);
  }
  if (agg.dates.length === 0) {
    const r = buildFailResult(extraction.sourceName, format, extraction.source, "toll_hourly", gates, ["No day is left to load: every day is outside the dates chosen or incomplete."], start, opts, extraction.rows.length);
    r.dayScreen = screen;
    return r;
  }

  gates.push({
    gate: "Gate 4 — Schema Transformation & Business Rule Enforcement",
    passed: agg.fact.size > 0,
    details: `Aggregated to the warehouse grain: ${n(agg.fact.size)} hourly rows by the plaza each trip paid at, ${n(agg.origin.size)} by the plaza it entered. ${replaceDays ? "The file is a complete record of its days, so it replaces each day whole (every plaza-hour of it)." : "Each plaza-hour in the file replaces the warehouse's figure for it; plazas and hours it does not hold are left alone."}`,
  });

  const loaded = await loadTollHourly(agg, { dryRun: opts.dryRun, replaceDays });
  const kept = loaded.committed || (opts.dryRun && loaded.errors.length === 0);
  gates.push({
    gate: opts.dryRun ? "Load — Check only (rolled back, nothing written)" : "Load — Gold Layer (Data Warehouse)",
    passed: Boolean(kept) && loaded.errors.length === 0,
    details: kept
      ? `${opts.dryRun ? "Would write" : "Wrote"} ${n(loaded.factRows)} plaza-hours over ${loaded.days} ${loaded.days === 1 ? "day" : "days"} in ${(loaded.durationMs / 1000).toFixed(0)} s: ${n(loaded.factRows)} rows into gold.fact_traffic_hourly, ${n(loaded.originRows)} into gold.fact_traffic_hourly_origin, ${n(loaded.dailyRows)} into gold.daily_traffic_volume_corrected, ${n(loaded.emissionRows)} into gold.fact_emissions_hourly.${loaded.viewRefreshed ? " Descriptive view refreshed." : ""}`
      : loaded.errors.join(" "),
  });

  const warnings = [...held];
  if (agg.unplacedOrigins > 0) {
    warnings.push(`${n(agg.unplacedOrigins)} rows are in the traffic record but not in the origin table: their entry plaza (Lingunan) is not one of the NLEX exits`);
  }
  if (loaded.committed) {
    warnings.push("The forecasts do not move until the models are retrained: each starts the day after its last training day.");
  }

  return {
    success: Boolean(kept) && loaded.errors.length === 0,
    dryRun: Boolean(opts.dryRun),
    filename: extraction.sourceName,
    fileFormat: format,
    source: extraction.source,
    datasetType: "toll_hourly",
    classification,
    totalRowsParsed: extraction.rows.length,
    rowsAccepted: agg.rowsAccepted,
    rowsRejected: agg.rowsRejected,
    rowsInserted: loaded.factRows,
    rowsUpdated: 0,
    rowsAlreadyLoaded: 0,
    rowsFailed: 0,
    rowsSkippedTransform: 0,
    destination: "gold.fact_traffic_hourly",
    published: [
      { table: "gold.fact_traffic_hourly_origin", rows: loaded.originRows },
      { table: "gold.daily_traffic_volume_corrected", rows: loaded.dailyRows },
      { table: "gold.fact_emissions_hourly", rows: loaded.emissionRows },
    ],
    comparison: loaded.comparison,
    dayScreen: screen,
    profile: loaded.profile,
    undoBatch: loaded.undoBatch,
    rejectedSample: agg.rejectedSample,
    loadErrors: loaded.errors,
    parseErrors: extraction.extractionErrors,
    warnings,
    durationMs: Date.now() - start,
    pipelineGates: gates,
  };
}

// ── Helpers ──────────────────────────────────────────────────────────

function buildFailResult(
  filename: string,
  format: string,
  source: SourceType,
  datasetType: DatasetType,
  gates: PipelineGateLog[],
  errors: string[],
  start: number,
  opts: PipelineOptions,
  parsedRows = 0,
): PipelineResult {
  return {
    success: false,
    dryRun: Boolean(opts.dryRun),
    filename,
    fileFormat: format,
    source,
    datasetType,
    classification: { type: datasetType, confidence: 0, reason: errors[0] ?? "Pipeline halted at validation gate." },
    totalRowsParsed: parsedRows,
    rowsAccepted: 0,
    rowsRejected: 0,
    rowsInserted: 0,
    rowsUpdated: 0,
    rowsAlreadyLoaded: 0,
    rowsFailed: 0,
    rowsSkippedTransform: 0,
    destination: null,
    published: [],
    comparison: null,
    dayScreen: null,
    profile: null,
    undoBatch: null,
    rejectedSample: [],
    loadErrors: [],
    parseErrors: errors,
    warnings: [],
    durationMs: Date.now() - start,
    pipelineGates: gates,
  };
}

// Re-export types for convenience
export type { DatasetType, ClassifyResult, CleanResult, TransformResult, LoadResult };
export type { SourceType, ExtractionResult };
