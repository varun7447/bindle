-- One active ingest destination per tenant. The assignment is control-plane
-- metadata; existing traces remain in the data plane that accepted them.
CREATE TABLE control.tenant_data_plane_assignments (
    tenant_id     text PRIMARY KEY REFERENCES control.tenants (id),
    data_plane_id text NOT NULL,
    assigned_at   timestamptz NOT NULL DEFAULT now(),
    assigned_by   text NOT NULL DEFAULT '',
    FOREIGN KEY (tenant_id, data_plane_id)
        REFERENCES control.data_planes (tenant_id, data_plane_id)
);

ALTER TABLE control.tenant_data_plane_assignments ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON control.tenant_data_plane_assignments
    USING (tenant_id = current_setting('bindle.tenant', true))
    WITH CHECK (tenant_id = current_setting('bindle.tenant', true));

GRANT SELECT, INSERT, UPDATE ON control.tenant_data_plane_assignments TO {{api}};
