-- Provenance and lifecycle state for datasets created from operational evidence.
ALTER TABLE control.datasets
    ADD COLUMN status text NOT NULL DEFAULT 'collecting'
        CHECK (status IN ('collecting', 'ready', 'baseline', 'archived')),
    ADD COLUMN source_incident_id text NOT NULL DEFAULT '',
    ADD COLUMN source_label text NOT NULL DEFAULT '';

ALTER TABLE control.dataset_items
    ADD COLUMN source_incident_id text NOT NULL DEFAULT '';

CREATE INDEX datasets_source_incident ON control.datasets (tenant_id, source_incident_id)
    WHERE source_incident_id <> '';
CREATE INDEX dataset_items_source_incident ON control.dataset_items (tenant_id, source_incident_id)
    WHERE source_incident_id <> '';

GRANT UPDATE (status, source_incident_id, source_label) ON control.datasets TO {{api}};
