-- Immutable, tenant-scoped release attestations for verified Proof Packs.
CREATE TABLE control.release_attestations (
    tenant_id        text NOT NULL REFERENCES control.tenants (id),
    attestation_id   text NOT NULL,
    proof_id         text NOT NULL,
    evidence_sha256  text NOT NULL,
    attestation      jsonb NOT NULL,
    created_at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, attestation_id)
);

CREATE INDEX release_attestations_tenant_proof
    ON control.release_attestations (tenant_id, proof_id, created_at DESC);

ALTER TABLE control.release_attestations ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON control.release_attestations
    USING (tenant_id = current_setting('bindle.tenant', true))
    WITH CHECK (tenant_id = current_setting('bindle.tenant', true));

GRANT SELECT, INSERT ON control.release_attestations TO {{api}};
