package control

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// GatewaySpendGuard applies an optional durable hourly spend threshold to
// gateway traffic. It blocks new calls after recorded spend reaches the
// threshold; calls already in flight can finish because provider cost is only
// known after the response. Unknown pricing is never recorded or estimated.
// Database failures fail open so the gateway cannot become a provider outage.
type GatewaySpendGuard struct {
	DB       *sql.DB
	LimitUSD float64
	Now      func() time.Time
}

var ErrGatewaySpendLimit = errors.New("gateway hourly spend limit reached")

func (g *GatewaySpendGuard) Allow(ctx context.Context, tenant, provider string) error {
	if g == nil || g.DB == nil || g.LimitUSD <= 0 {
		return nil
	}
	var spent float64
	err := g.withTenant(ctx, tenant, func(tx *sql.Tx) error {
		return tx.QueryRowContext(ctx,
			`SELECT control.gateway_spend_for($1, $2, $3)`,
			tenant, provider, g.hour(),
		).Scan(&spent)
	})
	if err != nil {
		return nil
	}
	if spent >= g.LimitUSD {
		return ErrGatewaySpendLimit
	}
	return nil
}

func (g *GatewaySpendGuard) Record(ctx context.Context, tenant, provider string, costUSD float64, known bool) error {
	if g == nil || g.DB == nil || !known || costUSD <= 0 {
		return nil
	}
	return g.withTenant(ctx, tenant, func(tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx,
			`SELECT control.record_gateway_spend($1, $2, $3, $4)`,
			tenant, provider, g.hour(), costUSD,
		)
		return err
	})
}

func (g *GatewaySpendGuard) withTenant(ctx context.Context, tenant string, fn func(*sql.Tx) error) error {
	tx, err := g.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			_ = tx.Rollback()
		}
	}()
	if _, err = tx.ExecContext(ctx, `SELECT set_config('bindle.tenant', $1, true)`, tenant); err != nil {
		return err
	}
	if err = fn(tx); err != nil {
		return err
	}
	err = tx.Commit()
	return err
}

func (g *GatewaySpendGuard) hour() time.Time {
	now := time.Now().UTC()
	if g.Now != nil {
		now = g.Now().UTC()
	}
	return now.Truncate(time.Hour)
}
