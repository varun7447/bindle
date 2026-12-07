-- Durable hourly spend accounting for the optional LLM gateway.
-- Unknown provider pricing is not recorded, so the gateway never estimates.
CREATE TABLE control.gateway_spend (
    tenant_id  text             NOT NULL REFERENCES control.tenants (id),
    provider   text             NOT NULL,
    hour       timestamptz      NOT NULL,
    spent_usd  double precision NOT NULL CHECK (spent_usd >= 0),
    updated_at timestamptz      NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, provider, hour)
);

ALTER TABLE control.gateway_spend ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON control.gateway_spend
    USING (tenant_id = current_setting('bindle.tenant', true))
    WITH CHECK (tenant_id = current_setting('bindle.tenant', true));

CREATE FUNCTION control.gateway_spend_for(t text, p text, h timestamptz)
RETURNS double precision
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT COALESCE((
        SELECT spent_usd
        FROM control.gateway_spend
        WHERE tenant_id = t AND provider = p AND hour = h
    ), 0)
$$;

CREATE FUNCTION control.record_gateway_spend(t text, p text, h timestamptz, amount double precision)
RETURNS double precision
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
    INSERT INTO control.gateway_spend (tenant_id, provider, hour, spent_usd)
    VALUES (t, p, h, amount)
    ON CONFLICT (tenant_id, provider, hour) DO UPDATE
      SET spent_usd = control.gateway_spend.spent_usd + EXCLUDED.spent_usd,
          updated_at = now()
    RETURNING spent_usd
$$;

REVOKE ALL ON FUNCTION control.gateway_spend_for(text, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION control.record_gateway_spend(text, text, timestamptz, double precision) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION control.gateway_spend_for(text, text, timestamptz),
                 control.record_gateway_spend(text, text, timestamptz, double precision)
TO {{ingest}};
