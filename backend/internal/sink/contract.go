package sink

import (
	"context"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/dataplane"
	"github.com/bindle-ai/bindle/backend/internal/model"
)

// Contract validates the data-plane envelope before forwarding a local batch
// to its storage sink. The local path does not need to serialize the envelope,
// but it must enforce the same tenant, trace and normalized-event contract as
// the Kinesis path.
type Contract struct {
	Inner interface {
		Write(context.Context, []model.Step) error
	}
	Source string
}

func (s *Contract) Write(ctx context.Context, steps []model.Step) error {
	source := s.Source
	if source == "" {
		source = dataplane.SourceOTLP
	}
	event, err := dataplane.NewEvent(steps, source, time.Now())
	if err != nil {
		return err
	}
	return s.Inner.Write(ctx, event.Steps)
}
