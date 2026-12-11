-- C2: where each direction label sits along the corridor. Measured km = corridor_km + 12 (lib/km-post.ts).
SELECT direction,
       CASE WHEN corridor_km + 12 < 12 THEN 'south_of_km12' ELSE (FLOOR((corridor_km + 12) / 5) * 5)::int::text END AS measured_km_bin,
       count(*)::int AS n,
       min(location) AS sample_location, max(location) AS sample_location2
FROM silver.nlex_accident_events_clean
GROUP BY 1, 2
ORDER BY 1, 2
