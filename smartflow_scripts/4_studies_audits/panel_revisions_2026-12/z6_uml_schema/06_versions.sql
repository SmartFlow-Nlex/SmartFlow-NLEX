-- Z6 deployment diagram: server and extension versions (pg_catalog only, read-only).
SELECT 'server_version' AS item, pg_catalog.current_setting('server_version') AS value
UNION ALL
SELECT 'extension:' || e.extname, e.extversion
FROM pg_catalog.pg_extension e
ORDER BY 1;
