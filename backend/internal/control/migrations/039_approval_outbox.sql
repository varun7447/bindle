-- Durable approval requests for executions that pause before continuing.
CREATE TABLE control.approval_requests (
    id           text PRIMARY KEY CHECK (id ~ '^ar_[0-9a-f]{20}$'),
    tenant_id    text NOT NULL REFERENCES control.tenants (id),
    trace_id     text NOT NULL CHECK (trace_id ~ '^[0-9a-f]{32}$'),
    title        text NOT NULL,
    reason       text NOT NULL DEFAULT '',
    ref          text NOT NULL DEFAULT '',
    status       text NOT NULL DEFAULT 'open'
                         CHECK (status IN ('open', 'approved', 'rejected', 'expired')),
    decision     text NOT NULL DEFAULT '',
    comment      text NOT NULL DEFAULT '',
    requested_by text NOT NULL DEFAULT 'sdk',
    decided_by   text NOT NULL DEFAULT '',
    expires_at   timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now(),
    decided_at   timestamptz,
    UNIQUE (tenant_id, trace_id, ref)
);

CREATE TABLE control.approval_decisions (
    id            text PRIMARY KEY CHECK (id ~ '^ad_[0-9a-f]{20}$'),
    tenant_id     text NOT NULL REFERENCES control.tenants (id),
    request_id    text NOT NULL REFERENCES control.approval_requests (id) ON DELETE CASCADE,
    previous_status text NOT NULL,
    decision      text NOT NULL CHECK (decision IN ('approved', 'rejected')),
    comment       text NOT NULL DEFAULT '',
    decided_by    text NOT NULL DEFAULT '',
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE control.approval_outbox (
    id           bigserial PRIMARY KEY,
    tenant_id    text NOT NULL REFERENCES control.tenants (id),
    request_id   text NOT NULL REFERENCES control.approval_requests (id) ON DELETE CASCADE,
    event_type   text NOT NULL CHECK (event_type IN ('requested', 'decided')),
    payload      jsonb NOT NULL,
    status       text NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending', 'delivered', 'failed')),
    attempts     integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    available_at timestamptz NOT NULL DEFAULT now(),
    delivered_at timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (request_id, event_type)
);

CREATE INDEX approval_requests_queue ON control.approval_requests
    (tenant_id, status, created_at DESC);
CREATE INDEX approval_outbox_pending ON control.approval_outbox
    (tenant_id, status, available_at, id);

ALTER TABLE control.approval_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE control.approval_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE control.approval_outbox ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON control.approval_requests
    USING (tenant_id = current_setting('bindle.tenant', true))
    WITH CHECK (tenant_id = current_setting('bindle.tenant', true));
CREATE POLICY tenant_isolation ON control.approval_decisions
    USING (tenant_id = current_setting('bindle.tenant', true))
    WITH CHECK (tenant_id = current_setting('bindle.tenant', true));
CREATE POLICY tenant_isolation ON control.approval_outbox
    USING (tenant_id = current_setting('bindle.tenant', true))
    WITH CHECK (tenant_id = current_setting('bindle.tenant', true));

GRANT SELECT, INSERT, UPDATE ON control.approval_requests TO {{api}};
GRANT SELECT, INSERT ON control.approval_decisions TO {{api}};
GRANT SELECT, UPDATE ON control.approval_outbox TO {{api}};

-- The ingest role can create requests and their notification outbox entry,
-- but cannot read or mutate approval decisions.
CREATE FUNCTION control.record_approval_request(
    t text, trace text, request_title text, request_reason text, request_ref text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, control
AS $$
DECLARE
    request_id text;
BEGIN
    IF t IS NULL OR t = '' OR trace !~ '^[0-9a-f]{32}$'
       OR request_title IS NULL OR length(request_title) = 0 THEN
        RAISE EXCEPTION 'invalid approval request';
    END IF;
    SELECT id INTO request_id FROM control.approval_requests
     WHERE tenant_id = t AND trace_id = trace AND ref = COALESCE(request_ref, '');
    IF request_id IS NOT NULL THEN
        RETURN request_id;
    END IF;
    request_id := 'ar_' || substr(md5(random()::text || clock_timestamp()::text), 1, 20);
    INSERT INTO control.approval_requests
        (id, tenant_id, trace_id, title, reason, ref)
    VALUES
        (request_id, t, trace, left(request_title, 200),
         left(COALESCE(request_reason, ''), 2000), left(COALESCE(request_ref, ''), 256));
    INSERT INTO control.approval_outbox (tenant_id, request_id, event_type, payload)
    VALUES (t, request_id, 'requested',
            jsonb_build_object('request_id', request_id, 'trace_id', trace,
                               'title', left(request_title, 200),
                               'reason', left(COALESCE(request_reason, ''), 2000),
                               'ref', left(COALESCE(request_ref, ''), 256)));
    RETURN request_id;
END;
$$;

REVOKE ALL ON FUNCTION control.record_approval_request(text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION control.record_approval_request(text, text, text, text, text) TO {{ingest}};
