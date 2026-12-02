-- Persistent review state for grouped alert evidence. Alert events remain
-- append-only; this table stores the operator's current triage state.
CREATE TABLE control.alert_incidents (
    tenant_id     text        NOT NULL REFERENCES control.tenants (id),
    id            text        NOT NULL CHECK (id ~ '^in_[0-9a-f]{20}$'),
    rule_id       text        NOT NULL,
    kind          text        NOT NULL,
    summary       text        NOT NULL,
    status        text        NOT NULL DEFAULT 'open'
                              CHECK (status IN ('open', 'acknowledged', 'in_review', 'fixed', 'closed', 'muted')),
    assigned_to   text        NOT NULL DEFAULT '' CHECK (length(assigned_to) <= 200),
    note          text        NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
    last_seen_at  timestamptz NOT NULL DEFAULT now(),
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, id),
    UNIQUE (tenant_id, rule_id, kind, summary),
    FOREIGN KEY (rule_id, tenant_id) REFERENCES control.alert_rules (id, tenant_id)
);
CREATE INDEX alert_incidents_tenant_updated ON control.alert_incidents (tenant_id, updated_at DESC);

ALTER TABLE control.alert_incidents ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON control.alert_incidents
    USING (tenant_id = current_setting('bindle.tenant', true))
    WITH CHECK (tenant_id = current_setting('bindle.tenant', true));

-- Make existing alert history reviewable immediately after migration.
INSERT INTO control.alert_incidents (tenant_id, id, rule_id, kind, summary, last_seen_at)
SELECT DISTINCT ON (e.tenant_id, e.rule_id, e.kind, e.summary)
    e.tenant_id,
    'in_' || substr(md5(e.tenant_id || ':' || e.rule_id || ':' || e.kind || ':' || e.summary), 1, 20),
    e.rule_id,
    e.kind,
    e.summary,
    e.fired_at
FROM control.alert_events e
ORDER BY e.tenant_id, e.rule_id, e.kind, e.summary, e.fired_at DESC, e.id DESC
ON CONFLICT (tenant_id, rule_id, kind, summary) DO UPDATE
SET last_seen_at = GREATEST(control.alert_incidents.last_seen_at, EXCLUDED.last_seen_at);

GRANT SELECT, UPDATE (status, assigned_to, note, updated_at) ON control.alert_incidents TO {{api}};
GRANT USAGE ON SCHEMA control TO {{alerts}};
GRANT INSERT, SELECT ON control.alert_incidents TO {{alerts}};
GRANT UPDATE (last_seen_at, updated_at) ON control.alert_incidents TO {{alerts}};
