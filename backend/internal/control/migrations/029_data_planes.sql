-- Tenant-scoped deployment profiles and payload-free health metadata.
CREATE TABLE control.data_planes (
    tenant_id          text NOT NULL REFERENCES control.tenants (id),
    data_plane_id      text NOT NULL CHECK (data_plane_id ~ '^[a-z][a-z0-9_-]{2,63}$'),
    profile            text NOT NULL CHECK (profile IN ('local', 'aws_single_account', 'aws_dedicated', 'self_hosted')),
    region             text NOT NULL DEFAULT '',
    ingest_endpoint    text NOT NULL DEFAULT '',
    contract_version   text NOT NULL,
    registered_at      timestamptz NOT NULL,
    health_state       text NOT NULL DEFAULT 'unknown'
                       CHECK (health_state IN ('healthy', 'degraded', 'unavailable', 'unknown')),
    checked_at         timestamptz,
    last_accepted_at   timestamptz,
    queue_lag_seconds  integer NOT NULL DEFAULT 0 CHECK (queue_lag_seconds >= 0),
    failure_class      text NOT NULL DEFAULT ''
                       CHECK (failure_class IN ('', 'control_plane', 'storage', 'queue', 'ingest', 'configuration')),
    created_by         text NOT NULL DEFAULT '',
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, data_plane_id)
);

CREATE INDEX data_planes_tenant_updated
    ON control.data_planes (tenant_id, updated_at DESC, data_plane_id);

ALTER TABLE control.data_planes ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON control.data_planes
    USING (tenant_id = current_setting('bindle.tenant', true))
    WITH CHECK (tenant_id = current_setting('bindle.tenant', true));

GRANT SELECT, INSERT, UPDATE ON control.data_planes TO {{api}};
