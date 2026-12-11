# Z6 UML: warehouse schema read for CLS-01 and DEP-01

Panel comment Z6: "Use UML diagrams instead of flowcharts in Chapter 3." This folder holds the read-only catalog queries used to draw
`docs/uml/structural/CLS-01_warehouse_class.puml`, the class diagram of the warehouse that replaces the notation of Fig 3.10.1 (p. 200).
It also confirms the database versions shown in `DEP-01_deployment.puml`.

Every query reads only `information_schema` or `pg_catalog`. No table data was read. All queries ran through
`../run_readonly.mts` against the database configured in `Back-End/src/config/db.ts`, on 11 Dec 2026.

## Files

| Query | Result | What it reads |
|---|---|---|
| 01_tables.sql | 01_tables.csv | every table and view in bronze, silver, gold, public, etl_undo, with column counts |
| 02_columns.sql | 02_columns.csv | column name, type, nullability for the 28 tables drawn or checked |
| 03_constraints.sql | 03_constraints.csv | PRIMARY KEY, UNIQUE and FOREIGN KEY constraints in bronze, silver, gold, public |
| 04_indexes.sql | 04_indexes.csv | indexes on the CLS-01 fact tables and two silver tables |
| 05_views.sql | 05_views.csv | definitions of v_nlex_galaxy_hourly, dim_holiday, dim_location, fact_waze_jams, nlex_exits (public) |
| 06_versions.sql | 06_versions.csv | server version and installed extensions |
| 07_weather_view.sql | 07_weather_view.csv | definition of public.fact_hourly_weather and the columns of silver.hourly_weather_clean |

## Findings

1. **Size of the warehouse:** 143 tables and views (01_tables.csv, one row each). By `table_schema` and `table_type`:
   - bronze: 14 base tables
   - silver: 18 base tables
   - gold: 60 base tables and 4 views
   - public: 20 base tables and 19 views
   - etl_undo: 8 base tables (the undo journal)
2. **Declared constraints:** 110 (03_constraints.csv, one row each). By `contype`:
   - 87 primary keys (`p`)
   - 19 unique constraints (`u`)
   - 4 foreign keys (`f`)
3. **The 4 foreign keys** (03_constraints.csv, `definition`, rows with `contype` = f):
   - silver.fact_incident_log.location_id → silver.dim_location(location_id)
   - silver.fact_incident_log.incident_type_id → silver.dim_incident_type(incident_type_id)
   - silver.fact_waze_jams.location_id → silver.dim_location(location_id)
   - gold.ml_forecast_hourly_48h.run_id → gold.ml_forecast_48h_runs(run_id)

   The first 3 are the solid arrows in CLS-01. The 4th links two ML tables and is not drawn.
4. **The gold toll facts have no declared key.** The four tables are gold.fact_traffic_hourly, fact_traffic_hourly_origin, fact_vkm_hourly and fact_emissions_hourly.
   - 03_constraints.csv has no row whose `table_name` starts with `fact_` in schema gold.
   - 04_indexes.csv lists 8 indexes on these tables (`indexdef`). None is UNIQUE; they index only date, (date, hour), exit_canonical or entry_canonical.
   - Their grain is therefore the key columns the ETL replaces by (Back-End/src/etl/toll-hourly.ts). This matches manuscript p. 199, where these keys are described as "not enforced by foreign keys".
5. **Keys of the dimensions drawn** (03_constraints.csv, `definition`):
   - dim_time: PRIMARY KEY (time_id) and UNIQUE (timestamp_utc)
   - dim_location: PRIMARY KEY (location_id) and UNIQUE (segment_name)
   - dim_incident_type: PRIMARY KEY (incident_type_id) and UNIQUE (category, severity_level, report_source)
   - nlex_exit_reference: PRIMARY KEY (id) and UNIQUE (exit_name)
   - ph_holidays: PRIMARY KEY (date_day)
   - arena_events_verified: PRIMARY KEY (id)
   - exit_name_map: PRIMARY KEY (source_name)
   - hourly_weather: PRIMARY KEY (id) and UNIQUE (location_name, timestamp_utc)
   - silver.nlex_exits_clean and silver.nlex_emission_factors have no row in 03_constraints.csv. Only their bronze sources have primary keys there.
6. **Column counts quoted in CLS-01** (01_tables.csv, `n_columns`):
   - silver.fact_waze_jams: 21
   - silver.fact_incident_log: 25
   - public.hourly_weather: 34
   - silver.nlex_accident_events_clean: 22
   - silver.nlex_breakdown_events_clean: 22

   Attribute names and types in CLS-01 come from 02_columns.csv (`column_name`, `data_type`). There are 343 rows for 28 tables.
7. **How the galaxy view joins** (05_views.csv, `definition` of public.v_nlex_galaxy_hourly):
   - It builds every hour × segment row with `dim_time CROSS JOIN dim_location`.
   - It LEFT JOINs weather, Waze jams and incidents on `(location_id, time_id)`.
   - For jams and incidents, time_id is `to_char(published_at, 'YYYYMMDDHH24')::bigint`.
   - It LEFT JOINs arena events on `timestamp_pht::date = event_date`.
8. **How weather gets its keys** (07_weather_view.csv, `detail` of the `view` row):
   - public.fact_hourly_weather derives time_id as `to_char(timestamp_utc, 'YYYYMMDDHH24')::bigint`.
   - It gets location_id from `dim_location` with `location_name = start_node`. Sta. Ines maps to location_id 19.
   - The other 21 rows of 07_weather_view.csv list the columns of silver.hourly_weather_clean. That table is not used by the view.
9. **Versions shown in DEP-01** (06_versions.csv, `value`):
   - `server_version` 18.3
   - `extension:postgis` 3.6.3
   - also installed: `extension:pgcrypto` 1.4, `extension:uuid-ossp` 1.1, `extension:plpgsql` 1.0
