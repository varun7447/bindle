-- Dataset revisions make curated evidence snapshots explicit. Every item
-- mutation advances the revision; experiments record the revision they used.
ALTER TABLE control.datasets
    ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK (revision > 0);

ALTER TABLE control.experiments
    ADD COLUMN dataset_revision integer NOT NULL DEFAULT 1 CHECK (dataset_revision > 0);

CREATE INDEX experiments_dataset_revision
    ON control.experiments (tenant_id, dataset_id, dataset_revision, created_at DESC);

GRANT UPDATE (revision) ON control.datasets TO {{api}};
