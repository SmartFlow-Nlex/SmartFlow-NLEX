// Writes the C2/C3 query texts from the service that serves them, so the study and the dashboard run the same SQL.
// Usage (from Back-End): node_modules/.bin/tsx ../smartflow_scripts/4_studies_audits/panel_revisions_2026-12/dump_sql.mts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  exposureRatesSql, exposureCoverageSql, exposureFlowCheckSql, trafficStateSql,
} from "../../../Back-End/src/services/incident-exposure.service.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const out: [string, string][] = [
  ["c2_exposure_rates/10_exposure_rates.sql", exposureRatesSql()],
  ["c2_exposure_rates/11_exposure_coverage.sql", exposureCoverageSql()],
  ["c2_exposure_rates/12_flow_check.sql", exposureFlowCheckSql()],
  ["c3_traffic_state/10_traffic_state.sql", trafficStateSql()],
];
for (const [rel, sql] of out) {
  fs.writeFileSync(path.join(here, rel), sql + "\n");
  console.log("wrote", rel, sql.length, "chars");
}
