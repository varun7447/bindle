-- Repair grants for the human review queue.
--
-- Keep this separate from the original table migration so existing
-- installations that applied that migration before the API grants were
-- corrected can recover without editing migration history.
GRANT SELECT, INSERT, UPDATE (status, label, comment, outcome_success, reviewed_by, reviewed_at)
    ON control.review_cases TO {{api}};
GRANT SELECT, INSERT ON control.review_case_decisions TO {{api}};
