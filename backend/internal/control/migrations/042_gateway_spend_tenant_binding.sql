-- Bind durable gateway spend operations to the authenticated tenant context.
-- The gateway sets bindle.tenant transaction-locally before calling these
-- functions; a mismatched tenant argument becomes a no-op.
CREATE OR REPLACE FUNCTION control.gateway_spend_for(t text, p text, h timestamptz)
RETURNS double precision
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT COALESCE((
        SELECT spent_usd
        FROM control.gateway_spend
        WHERE tenant_id = t
          AND tenant_id = current_setting('bindle.tenant', true)
          AND provider = p
          AND hour = h
    ), 0)
$$;

CREATE OR REPLACE FUNCTION control.record_gateway_spend(t text, p text, h timestamptz, amount double precision)
RETURNS double precision
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    total double precision;
BEGIN
    IF current_setting('bindle.tenant', true) IS DISTINCT FROM t THEN
        RETURN 0;
    END IF;
    INSERT INTO control.gateway_spend (tenant_id, provider, hour, spent_usd)
    VALUES (t, p, h, amount)
    ON CONFLICT (tenant_id, provider, hour) DO UPDATE
      SET spent_usd = control.gateway_spend.spent_usd + EXCLUDED.spent_usd,
          updated_at = now()
    RETURNING spent_usd INTO total;
    RETURN total;
END
$$;
