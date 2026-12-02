-- Data-plane runtimes use a narrowly scoped management key to publish
-- payload-free liveness/readiness signals.
ALTER TABLE control.mgmt_keys
    DROP CONSTRAINT mgmt_keys_scopes_check,
    ADD CONSTRAINT mgmt_keys_scopes_check
    CHECK (cardinality(scopes) > 0 AND scopes <@
        ARRAY['passport:write', 'vault:sync', 'skills:write', 'data-plane:health']);
