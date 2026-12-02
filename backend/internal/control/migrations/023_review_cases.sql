-- Human review cases are append-only decisions over preserved run evidence.
-- The original trace is never changed and every adjudication is auditable.
CREATE TABLE control.review_cases (
    id               text PRIMARY KEY CHECK (id ~ '^rc_[0-9a-f]{20}$'),
    tenant_id        text NOT NULL REFERENCES control.tenants (id),
    trace_id         text NOT NULL CHECK (trace_id ~ '^[0-9a-f]{32}$'),
    source           text NOT NULL,
    status           text NOT NULL DEFAULT 'open'
                             CHECK (status IN ('open', 'accepted', 'rejected', 'uncertain')),
    label            text NOT NULL DEFAULT '',
    comment          text NOT NULL DEFAULT '',
    outcome_success  boolean,
    created_by       text REFERENCES control.users (id),
    reviewed_by      text REFERENCES control.users (id),
    created_at       timestamptz NOT NULL DEFAULT now(),
    reviewed_at      timestamptz,
    UNIQUE (tenant_id, trace_id, source)
);

CREATE TABLE control.review_case_decisions (
    id               text PRIMARY KEY CHECK (id ~ '^rd_[0-9a-f]{20}$'),
    tenant_id        text NOT NULL REFERENCES control.tenants (id),
    case_id          text NOT NULL,
    previous_status  text NOT NULL,
    decision         text NOT NULL,
    label            text NOT NULL DEFAULT '',
    comment          text NOT NULL DEFAULT '',
    outcome_success  boolean,
    reviewer_id      text REFERENCES control.users (id),
    created_at       timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (case_id) REFERENCES control.review_cases (id) ON DELETE CASCADE
);

CREATE INDEX review_cases_queue ON control.review_cases (tenant_id, status, created_at DESC);
CREATE INDEX review_decisions_case ON control.review_case_decisions (tenant_id, case_id, created_at DESC);

ALTER TABLE control.review_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE control.review_case_decisions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON control.review_cases
    USING (tenant_id = current_setting('bindle.tenant', true))
    WITH CHECK (tenant_id = current_setting('bindle.tenant', true));
CREATE POLICY tenant_isolation ON control.review_case_decisions
    USING (tenant_id = current_setting('bindle.tenant', true))
    WITH CHECK (tenant_id = current_setting('bindle.tenant', true));

GRANT SELECT, INSERT, UPDATE (status, label, comment, outcome_success, reviewed_by, reviewed_at) ON control.review_cases TO {{api}};
GRANT SELECT, INSERT ON control.review_case_decisions TO {{api}};
