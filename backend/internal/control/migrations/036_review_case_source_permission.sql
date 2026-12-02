-- Ensure the review queue's idempotent upsert can refresh its source label.
GRANT UPDATE (source) ON control.review_cases TO {{api}};
