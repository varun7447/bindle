-- A deterministic comparison of two agent versions over a preserved dataset.
-- The metric snapshots and evidence hash make the release decision reproducible
-- after the underlying traces or checks change.
CREATE TABLE control.experiments (
    id                    text PRIMARY KEY CHECK (id ~ '^ex_[0-9a-f]{20}$'),
    tenant_id             text NOT NULL REFERENCES control.tenants (id),
    dataset_id            text NOT NULL,
    baseline_version      text NOT NULL,
    candidate_version     text NOT NULL,
    decision              text NOT NULL CHECK (decision IN ('approved', 'blocked', 'inconclusive')),
    reason                text NOT NULL DEFAULT '',
    max_pass_rate_drop    double precision NOT NULL DEFAULT 0.05,
    max_cost_increase     double precision NOT NULL DEFAULT 0.10,
    max_duration_increase double precision NOT NULL DEFAULT 0.20,
    baseline              jsonb NOT NULL DEFAULT '{}',
    candidate             jsonb NOT NULL DEFAULT '{}',
    evidence_sha256       text NOT NULL CHECK (evidence_sha256 ~ '^[0-9a-f]{64}$'),
    created_by            text REFERENCES control.users (id),
    created_at            timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (dataset_id, tenant_id) REFERENCES control.datasets (id, tenant_id) ON DELETE CASCADE
);

CREATE INDEX experiments_dataset ON control.experiments (tenant_id, dataset_id, created_at DESC);

ALTER TABLE control.experiments ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON control.experiments
    USING (tenant_id = current_setting('bindle.tenant', true))
    WITH CHECK (tenant_id = current_setting('bindle.tenant', true));

GRANT SELECT, INSERT ON control.experiments TO {{api}};
