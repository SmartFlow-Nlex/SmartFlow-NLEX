-- C2: ramps per exit and direction (silver.nlex_exit_reference) next to the waze exit ids (bronze.nlex_exits).
SELECT e.id AS nlex_exit_id, e.exit_name, r.nb_entry, r.nb_exit, r.sb_entry, r.sb_exit,
       lower(regexp_replace(e.exit_name, '[^A-Za-z0-9]', '', 'g')) AS key
FROM bronze.nlex_exits e
LEFT JOIN silver.nlex_exit_reference r ON lower(regexp_replace(r.exit_name, '[^A-Za-z0-9]', '', 'g')) = lower(regexp_replace(e.exit_name, '[^A-Za-z0-9]', '', 'g'))
ORDER BY e.id
