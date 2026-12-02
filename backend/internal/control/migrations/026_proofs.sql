-- Proof Packs are immutable, tenant-scoped release evidence.
CREATE TABLE control.proofs (
    id              text PRIMARY KEY CHECK (id ~ '^proof_[0-9a-f]{20}$'),
    tenant_id       text NOT NULL REFERENCES control.tenants (id),
    evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[0-9a-f]{64}$'),
    pack            jsonb NOT NULL CHECK (jsonb_typeof(pack) = 'object'),
    created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX proofs_tenant_created
    ON control.proofs (tenant_id, created_at DESC, id DESC);

ALTER TABLE control.proofs ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON control.proofs
    USING (tenant_id = current_setting('bindle.tenant', true))
    WITH CHECK (tenant_id = current_setting('bindle.tenant', true));

GRANT SELECT, INSERT ON control.proofs TO {{api}};
