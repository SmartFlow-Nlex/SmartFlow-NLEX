# Panel revisions (December 2026) — read-only studies

Queries behind the numbers added to the manuscript after the 6 December 2026 defense
(panel comments M1–M4, C2, C3). Every query is a plain SELECT run inside
`BEGIN READ ONLY … ROLLBACK`, so it cannot change the database.

Run one query (from the `Back-End` folder, so its `.env` is used; credentials are never printed):

```bash
cd Back-End
SF_DB_MODULE="file:///<repo>/Back-End/src/config/db.ts" \
  node_modules/.bin/tsx ../smartflow_scripts/4_studies_audits/panel_revisions_2026-12/run_readonly.mts \
  <query.sql> <output.csv>
```

Each sub-folder holds the `.sql` files, the `.csv` results they produced, and a `RESULTS.md`
that names the query behind every number.
