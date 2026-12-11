// Usage (from Back-End, so its .env is loaded): node_modules/.bin/tsx ../smartflow_scripts/4_studies_audits/panel_revisions_2026-12/m2_seasonal_peaks/dump_sql.mts
// Writes the seasonal-peaks service's own SQL to the study folder, so the endpoint's queries are on file and can be
// run through the read-only runner exactly as the dashboard runs them.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
const svc = await import(new URL("../../../../Back-End/src/services/seasonal-peaks.service.ts", import.meta.url).href);
const dir = fileURLToPath(new URL(".", import.meta.url));
const head = (what: string) => `-- The dashboard endpoint's own query (GET /api/traffic/seasonal-peaks, Back-End/src/services/seasonal-peaks.service.ts),\n-- written out verbatim so it can be run through the read-only runner: ${what}\n`;
fs.writeFileSync(dir + "15a_service_months.sql", head("month x year (SEASONAL_MONTHS_SQL).") + svc.SEASONAL_MONTHS_SQL.trim() + ";\n");
fs.writeFileSync(dir + "15b_service_peak_hours.sql", head("peak hour by year (PEAK_HOURS_SQL; year 0 = whole record).") + svc.PEAK_HOURS_SQL.trim() + ";\n");
fs.writeFileSync(dir + "15c_service_window_days.sql", head("holiday-window days (holidayWindowDaysSql(true)).") + svc.holidayWindowDaysSql(true).trim() + ";\n");
console.log("written");
process.exit(0);
