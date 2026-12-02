package api

import (
	"net/http"

	"github.com/bindle-ai/bindle/backend/internal/evaluator"
)

type evaluatorCalibrationResponse struct {
	DatasetID   string                `json:"dataset_id"`
	Calibration evaluator.Calibration `json:"calibration"`
}

func (s *Server) evaluatorCalibration(w http.ResponseWriter, r *http.Request) {
	if !s.evaluatorResultsOn(w) {
		return
	}
	datasetID := r.PathValue("id")
	if !datasetIDRe.MatchString(datasetID) {
		badRequest(w, "invalid dataset ID")
		return
	}
	records, err := s.EvaluatorResults.ListEvaluatorResults(r.Context(), tenantFrom(r.Context()), datasetID)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	observations := make([]evaluator.Observation, 0, len(records))
	for _, record := range records {
		subject := record.TraceID
		if record.DatasetItemID != "" {
			subject = record.DatasetItemID
		}
		observations = append(observations, evaluator.Observation{
			Subject: subject, Dimension: record.Dimension, Evaluator: record.EvaluatorID + "@" + record.EvaluatorVersion,
			Passed: record.Passed, Score: record.Score,
		})
	}
	writeJSON(w, http.StatusOK, evaluatorCalibrationResponse{
		DatasetID: datasetID, Calibration: evaluator.Calibrate(observations),
	})
}
