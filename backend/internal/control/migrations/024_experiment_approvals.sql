-- Explicit release decisions are append-only and separate from the
-- deterministic comparison.
CREATE TABLE control.experiment_approvals (
    id              text PRIMARY KEY CHECK (id ~ '^ea_[0-9a-f]{20}$'),
    tenant_id       text NOT NULL REFERENCES control.tenants (id),
    experiment_id   text NOT NULL REFERENCES control.experiments (id) ON DELETE CASCADE,
    decision        text NOT NULL CHECK (decision IN ('approved', 'blocked')),
    comment         text NOT NULL DEFAULT '',
    evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[0-9a-f]{64}$'),
    approved_by     text REFERENCES control.users (id),
    created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX experiment_approvals_latest
    ON control.experiment_approvals (tenant_id, experiment_id, created_at DESC, id DESC);

ALTER TABLE control.experiment_approvals ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON control.experiment_approvals
    USING (tenant_id = current_setting('bindle.tenant', true))
    WITH CHECK (tenant_id = current_setting('bindle.tenant', true));

GRANT SELECT, INSERT ON control.experiment_approvals TO {{api}};
