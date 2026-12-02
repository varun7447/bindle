-- Customer-run evaluator results are signed, tenant-scoped and append-only.
CREATE TABLE control.evaluator_results (
    result_id         text PRIMARY KEY CHECK (result_id ~ '^evr_[0-9a-f]{20}$'),
    tenant_id         text NOT NULL REFERENCES control.tenants (id),
    evaluator_id      text NOT NULL,
    evaluator_version text NOT NULL,
    dimension         text NOT NULL CHECK (dimension IN
        ('correctness', 'safety', 'recoverability', 'coordination',
         'robustness', 'efficiency', 'cost', 'outcome')),
    dataset_id        text,
    dataset_revision  integer CHECK (dataset_revision IS NULL OR dataset_revision > 0),
    dataset_item_id   text,
    trace_id          text CHECK (trace_id IS NULL OR trace_id ~ '^[0-9a-f]{32}$'),
    agent             text NOT NULL DEFAULT '',
    version           text NOT NULL DEFAULT '',
    passed            boolean NOT NULL,
    score             double precision CHECK (score IS NULL OR (score >= 0 AND score <= 1)),
    evidence_sha256   text NOT NULL CHECK (evidence_sha256 ~ '^[0-9a-f]{64}$'),
    digest            text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
    envelope          jsonb NOT NULL CHECK (jsonb_typeof(envelope) = 'object'),
    created_at        timestamptz NOT NULL DEFAULT now(),
    CHECK ((dataset_item_id IS NOT NULL) <> (trace_id IS NOT NULL)),
    CHECK (dataset_item_id IS NULL OR dataset_id IS NOT NULL),
    FOREIGN KEY (dataset_id, tenant_id) REFERENCES control.datasets (id, tenant_id)
);

CREATE INDEX evaluator_results_tenant_created
    ON control.evaluator_results (tenant_id, created_at DESC, result_id DESC);
CREATE INDEX evaluator_results_trace
    ON control.evaluator_results (tenant_id, trace_id)
    WHERE trace_id IS NOT NULL;
CREATE INDEX evaluator_results_dataset_item
    ON control.evaluator_results (tenant_id, dataset_id, dataset_item_id)
    WHERE dataset_item_id IS NOT NULL;

ALTER TABLE control.evaluator_results ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON control.evaluator_results
    USING (tenant_id = current_setting('bindle.tenant', true))
    WITH CHECK (tenant_id = current_setting('bindle.tenant', true));

GRANT SELECT, INSERT ON control.evaluator_results TO {{api}};
