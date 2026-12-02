-- The private API uses the same management-key resolver as ingest for
-- narrowly scoped runtime operations such as data-plane health.
GRANT EXECUTE ON FUNCTION control.resolve_mgmt_key(bytea) TO {{api}};
