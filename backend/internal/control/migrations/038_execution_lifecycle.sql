-- Durable execution lifecycle state and append-only transition history.
CREATE TABLE control.execution_lifecycle (
    tenant_id   text NOT NULL REFERENCES control.tenants (id),
    trace_id    text NOT NULL CHECK (trace_id ~ '^[0-9a-f]{32}$'),
    state       text NOT NULL CHECK (state IN (
        'queued', 'running', 'waiting_for_approval', 'waiting_for_event',
        'resumed', 'completed', 'failed', 'cancelled', 'expired'
    )),
    reason      text NOT NULL DEFAULT '',
    actor       text NOT NULL DEFAULT '',
    ref         text NOT NULL DEFAULT '',
    version     bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, trace_id)
);

CREATE TABLE control.execution_lifecycle_events (
    id          bigserial PRIMARY KEY,
    tenant_id   text NOT NULL REFERENCES control.tenants (id),
    trace_id    text NOT NULL CHECK (trace_id ~ '^[0-9a-f]{32}$'),
    from_state  text NOT NULL DEFAULT '',
    to_state    text NOT NULL CHECK (to_state IN (
        'queued', 'running', 'waiting_for_approval', 'waiting_for_event',
        'resumed', 'completed', 'failed', 'cancelled', 'expired'
    )),
    reason      text NOT NULL DEFAULT '',
    actor       text NOT NULL DEFAULT '',
    ref         text NOT NULL DEFAULT '',
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX execution_lifecycle_events_trace
    ON control.execution_lifecycle_events (tenant_id, trace_id, created_at);

ALTER TABLE control.execution_lifecycle ENABLE ROW LEVEL SECURITY;
ALTER TABLE control.execution_lifecycle_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON control.execution_lifecycle
    USING (tenant_id = current_setting('bindle.tenant', true))
    WITH CHECK (tenant_id = current_setting('bindle.tenant', true));
CREATE POLICY tenant_isolation ON control.execution_lifecycle_events
    USING (tenant_id = current_setting('bindle.tenant', true))
    WITH CHECK (tenant_id = current_setting('bindle.tenant', true));

GRANT SELECT, INSERT, UPDATE ON control.execution_lifecycle TO {{api}};
GRANT SELECT, INSERT ON control.execution_lifecycle_events TO {{api}};

-- Ingest may record only validated lifecycle transitions. It does not receive
-- table access; this function is the sole SECURITY DEFINER boundary.
CREATE FUNCTION control.record_execution_lifecycle(
    t text, trace text, next_state text, transition_reason text, transition_ref text
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, control
AS $$
DECLARE
    current_state text;
    current_reason text;
    current_ref text;
    current_version bigint;
BEGIN
    IF t IS NULL OR t = '' OR trace !~ '^[0-9a-f]{32}$' THEN
        RAISE EXCEPTION 'invalid execution lifecycle identity';
    END IF;
    IF next_state NOT IN (
        'queued', 'running', 'waiting_for_approval', 'waiting_for_event',
        'resumed', 'completed', 'failed', 'cancelled', 'expired'
    ) THEN
        RAISE EXCEPTION 'invalid execution lifecycle state';
    END IF;

    SELECT state, reason, ref, version
      INTO current_state, current_reason, current_ref, current_version
      FROM control.execution_lifecycle
     WHERE tenant_id = t AND trace_id = trace
     FOR UPDATE;

    -- Exporter retries of the same event are harmless.
    IF current_state = next_state
       AND current_reason = COALESCE(transition_reason, '')
       AND current_ref = COALESCE(transition_ref, '') THEN
        RETURN true;
    END IF;

    IF current_state IS NULL THEN
        IF next_state <> 'queued' THEN
            RAISE EXCEPTION 'invalid lifecycle start';
        END IF;
        current_version := 1;
        INSERT INTO control.execution_lifecycle
            (tenant_id, trace_id, state, reason, actor, ref, version)
        VALUES (t, trace, next_state, COALESCE(transition_reason, ''), 'sdk',
                COALESCE(transition_ref, ''), current_version);
    ELSE
        IF current_state IN ('completed', 'failed', 'cancelled', 'expired')
           OR (current_state = 'queued' AND next_state NOT IN ('running', 'cancelled', 'expired'))
           OR (current_state = 'running' AND next_state NOT IN
               ('waiting_for_approval', 'waiting_for_event', 'completed', 'failed', 'cancelled'))
           OR (current_state IN ('waiting_for_approval', 'waiting_for_event')
               AND next_state NOT IN ('resumed', 'cancelled', 'expired'))
           OR (current_state = 'resumed' AND next_state <> 'running') THEN
            RAISE EXCEPTION 'invalid lifecycle transition';
        END IF;
        current_version := current_version + 1;
        UPDATE control.execution_lifecycle
           SET state = next_state, reason = COALESCE(transition_reason, ''),
               actor = 'sdk', ref = COALESCE(transition_ref, ''),
               version = current_version, updated_at = now()
         WHERE tenant_id = t AND trace_id = trace;
    END IF;

    INSERT INTO control.execution_lifecycle_events
        (tenant_id, trace_id, from_state, to_state, reason, actor, ref)
    VALUES (t, trace, COALESCE(current_state, ''), next_state,
            COALESCE(transition_reason, ''), 'sdk', COALESCE(transition_ref, ''));
    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION control.record_execution_lifecycle(text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION control.record_execution_lifecycle(text, text, text, text, text) TO {{ingest}};
