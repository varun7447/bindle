-- Versioned, tenant-scoped release policies and explicit exceptions.
CREATE TABLE control.release_policies (
    id          text NOT NULL,
    tenant_id   text NOT NULL REFERENCES control.tenants (id),
    name        text NOT NULL,
    version     integer NOT NULL CHECK (version > 0),
    schema      text NOT NULL,
    description text NOT NULL DEFAULT '',
    rules       jsonb NOT NULL,
    owner       text NOT NULL,
    expires_at  timestamptz,
    created_by  text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, id),
    UNIQUE (tenant_id, name, version)
);

CREATE INDEX release_policies_tenant_name
    ON control.release_policies (tenant_id, name, version DESC);

ALTER TABLE control.release_policies ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON control.release_policies
    USING (tenant_id = current_setting('bindle.tenant', true))
    WITH CHECK (tenant_id = current_setting('bindle.tenant', true));

CREATE TABLE control.release_policy_exceptions (
    id          text NOT NULL,
    tenant_id   text NOT NULL REFERENCES control.tenants (id),
    policy_id   text NOT NULL,
    scope       text NOT NULL,
    reason      text NOT NULL,
    expires_at  timestamptz NOT NULL,
    approved_by text NOT NULL,
    created_by  text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, id),
    FOREIGN KEY (tenant_id, policy_id)
        REFERENCES control.release_policies (tenant_id, id)
);

CREATE INDEX release_policy_exceptions_policy
    ON control.release_policy_exceptions (tenant_id, policy_id, created_at DESC);

ALTER TABLE control.release_policy_exceptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON control.release_policy_exceptions
    USING (tenant_id = current_setting('bindle.tenant', true))
    WITH CHECK (tenant_id = current_setting('bindle.tenant', true));

GRANT SELECT, INSERT ON control.release_policies TO {{api}};
GRANT SELECT, INSERT ON control.release_policy_exceptions TO {{api}};
