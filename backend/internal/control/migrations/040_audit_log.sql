-- Append-only, tenant-scoped audit evidence for security and compliance
-- controls. Payloads and secrets must never be placed in metadata.
CREATE TABLE control.audit_log (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id   text NOT NULL REFERENCES control.tenants (id),
    actor_id    text NOT NULL DEFAULT '',
    action      text NOT NULL CHECK (char_length(action) BETWEEN 1 AND 120),
    resource    text NOT NULL DEFAULT '' CHECK (char_length(resource) <= 240),
    metadata    jsonb NOT NULL DEFAULT '{}'::jsonb
                CHECK (jsonb_typeof(metadata) = 'object'),
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_log_tenant_created
    ON control.audit_log (tenant_id, created_at DESC, id DESC);

ALTER TABLE control.audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON control.audit_log
    USING (tenant_id = current_setting('bindle.tenant', true))
    WITH CHECK (tenant_id = current_setting('bindle.tenant', true));

REVOKE UPDATE, DELETE ON control.audit_log FROM PUBLIC;
GRANT SELECT, INSERT ON control.audit_log TO {{api}};

CREATE FUNCTION control.audit_log_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'audit_log is append-only';
END;
$$;

CREATE TRIGGER audit_log_immutable
    BEFORE UPDATE OR DELETE ON control.audit_log
    FOR EACH ROW EXECUTE FUNCTION control.audit_log_immutable();
