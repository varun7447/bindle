package query

// PassportPreflightViolation is an observed mismatch between a proposed
// passport and a redacted historical step. Payloads are never returned.
type PassportPreflightViolation struct {
	Kind     string                     `json:"kind"`
	Detail   string                     `json:"detail"`
	Steps    uint64                     `json:"steps"`
	Runs     uint64                     `json:"runs"`
	Examples []PassportPreflightExample `json:"examples,omitempty"`
}

type PassportPreflightExample struct {
	TraceID string `json:"trace_id"`
	StepID  string `json:"step_id"`
	Name    string `json:"name"`
}

// PassportPreflight is deliberately honest about evidence coverage. Unknown
// lists areas that cannot be simulated from the redacted step index.
type PassportPreflight struct {
	Agent      string                       `json:"agent"`
	Window     string                       `json:"window"`
	Steps      uint64                       `json:"steps"`
	Runs       uint64                       `json:"runs"`
	Violations []PassportPreflightViolation `json:"violations,omitempty"`
	Unknown    []string                     `json:"unknown,omitempty"`
	Truncated  bool                         `json:"truncated"`
}
