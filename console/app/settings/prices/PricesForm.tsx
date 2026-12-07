'use client';

import { useActionState, useState } from 'react';
import { Button, Card, Input, Label, Modal, Table, TextField } from '@heroui/react';
import { ConsoleTable } from '@/components/ConsoleTable';
import { formatCount } from '@/lib/format';
import { type AWSPrice, type ModelUsage, type PriceRow, type PricesResponse, MAX_PRICES, covers, emptyRow, fromAWS, parseRows, toRow } from '@/lib/prices';
import { savePricesAction, type SaveState } from './actions';

export function PricesForm({ data, models, canEdit, aws }: { data: PricesResponse; models: ModelUsage[]; canEdit: boolean; aws?: { region: string; prices: AWSPrice[] } | { region: string; error: string } }) {
  const [state, action, pending] = useActionState<SaveState, FormData>(savePricesAction, { kind: 'idle' });
  const [rows, setRows] = useState<PriceRow[]>(data.prices.length ? data.prices.map(toRow) : [emptyRow()]);
  const [open, setOpen] = useState(false);
  const set = (i: number, patch: Partial<PriceRow>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const preview = parseRows(rows);
  const add = (provider = '', model = '') =>
    setRows((rs) => {
      const blank = rs.findIndex((r) => !r.model.trim() && !r.input.trim() && !r.output.trim());
      if (blank >= 0) return rs.map((r, j) => (j === blank ? emptyRow(provider, model) : r));
      return [...rs, emptyRow(provider, model)];
    });
  const uncovered = models.filter((m) => !preview.prices.some((p) => covers(p, m)));
  const [q, setQ] = useState('');
  const useAWS = (p: AWSPrice) =>
    setRows((rs) => {
      const row = fromAWS(p);
      const blank = rs.findIndex((r) => !r.model.trim() && !r.input.trim() && !r.output.trim());
      return blank >= 0 ? rs.map((r, j) => (j === blank ? row : r)) : [...rs, row];
    });
  const awsRows = aws && 'prices' in aws ? aws.prices.filter((p) => `${p.provider} ${p.model} ${p.tier}`.toLowerCase().includes(q.trim().toLowerCase())) : [];

  return (
    <>
      <Button type="button" variant="primary" className="settings-action-button" onPress={() => setOpen(true)} isDisabled={!canEdit}>Edit model prices</Button>
      <Modal.Backdrop isOpen={open} isDismissable variant="opaque" onOpenChange={setOpen}>
          <Modal.Container size="full" scroll="inside">
            <Modal.Dialog aria-labelledby="edit-model-prices-title">
              <Modal.Header>
                <div>
                  <span className="review-section-label">Cost governance</span>
                  <Modal.Heading id="edit-model-prices-title">Edit model prices</Modal.Heading>
                  <p>Set workspace prices and review the public Bedrock list.</p>
                </div>
                <Modal.CloseTrigger aria-label="Close dialog">Close</Modal.CloseTrigger>
              </Modal.Header>
              <Modal.Body>
    <form action={action} key={data.version} className="stack">
      <input type="hidden" name="version" value={data.version} />
      <input type="hidden" name="rows" value={JSON.stringify(rows)} />
      <Card variant="default" className="settings-form-card settings-form-card-flush">
        <fieldset disabled={!canEdit || pending} style={{ border: 0, padding: 0, margin: 0 }}>
          <div style={{ overflowX: 'auto' }}>
            <ConsoleTable ariaLabel="Edit workspace prices" className="limits-table">
              <Table.Header>
                <Table.Column isRowHeader>Provider</Table.Column>
                <Table.Column>Model</Table.Column>
                <Table.Column className="num">Input</Table.Column>
                <Table.Column className="num">Output</Table.Column>
                <Table.Column className="num">Cached input</Table.Column>
                <Table.Column>Note</Table.Column>
                <Table.Column aria-label="Remove" />
              </Table.Header>
              <Table.Body>
                {rows.map((r, i) => (
                  <Table.Row key={i} id={`price-row-${i}`}>
                    <Table.Cell>
                      <Input aria-label={`Row ${i + 1} provider`} value={r.provider} onChange={(e) => set(i, { provider: e.target.value })} placeholder="any" style={{ width: 110 }} variant="secondary" />
                    </Table.Cell>
                    <Table.Cell>
                      <Input aria-label={`Row ${i + 1} model`} value={r.model} onChange={(e) => set(i, { model: e.target.value })} placeholder="model ID" style={{ width: 230 }} variant="secondary" />
                    </Table.Cell>
                    <Table.Cell className="num">
                      <Input aria-label={`Row ${i + 1} input price`} inputMode="decimal" value={r.input} onChange={(e) => set(i, { input: e.target.value })} style={{ width: 80 }} variant="secondary" />
                    </Table.Cell>
                    <Table.Cell className="num">
                      <Input aria-label={`Row ${i + 1} output price`} inputMode="decimal" value={r.output} onChange={(e) => set(i, { output: e.target.value })} style={{ width: 80 }} variant="secondary" />
                    </Table.Cell>
                    <Table.Cell className="num">
                      <Input aria-label={`Row ${i + 1} cached input price`} inputMode="decimal" value={r.cached} onChange={(e) => set(i, { cached: e.target.value })} placeholder="unknown" style={{ width: 90 }} variant="secondary" />
                    </Table.Cell>
                    <Table.Cell>
                      <Input aria-label={`Row ${i + 1} note`} value={r.note} onChange={(e) => set(i, { note: e.target.value })} placeholder="e.g. 2026 contract" style={{ width: 170 }} variant="secondary" />
                    </Table.Cell>
                    <Table.Cell>
                      <Button type="button" variant="secondary" size="sm" onPress={() => setRows((rs) => rs.filter((_, j) => j !== i))} aria-label={`Remove row ${i + 1}`}>
                        ✕
                      </Button>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </ConsoleTable>
          </div>
          <div className="sub" style={{ padding: '8px 18px 0' }}>USD per million tokens.</div>
        </fieldset>
        {canEdit ? (
          <div style={{ padding: '10px 18px 16px' }}>
            <Button type="button" variant="secondary" onPress={() => add()} isDisabled={pending || rows.length >= MAX_PRICES}>
              + Add a model price
            </Button>
          </div>
        ) : null}
      </Card>
      {canEdit ? (
        <div className="filters" style={{ marginBottom: 0 }}>
          <Button type="submit" variant="primary" isDisabled={pending || Boolean(preview.error)}>
            {pending ? 'Saving…' : 'Save prices'}
          </Button>
          {preview.error ? <span className="sub" role="status">{preview.error}</span> : null}
          {state.kind === 'saved' && !preview.error ? (
            <span className="sub" role="status">
              <span aria-hidden="true" style={{ color: 'var(--good)' }}>✓</span> Saved (version {state.version}). New runs use these prices within a minute.
            </span>
          ) : null}
        </div>
      ) : null}
      {state.kind === 'error' ? (
        <div className="notice notice-error" role="alert">
          <span aria-hidden="true">✕</span>
          <div>{state.message}</div>
        </div>
      ) : null}

      <Card variant="default" className="settings-form-card settings-form-card-flush">
        <div className="section-title">
          <h2>Amazon Bedrock list prices</h2>
          <span className="sub">From AWS&apos;s public price list; pick the row for how you call the model</span>
        </div>
        <div style={{ padding: '10px 18px 0' }} className="eval-form">
          <TextField name="aws_region">
            <Label>Region</Label>
            <Input form="aws-region" defaultValue={aws?.region ?? ''} placeholder="us-east-1" className="settings-region-input" spellCheck={false} variant="secondary" />
          </TextField>
          <Button type="submit" form="aws-region" variant="secondary">
            Show prices
          </Button>
          {aws && 'prices' in aws ? (
            <TextField value={q} onChange={setQ}>
              <Label>Filter</Label>
              <Input placeholder="claude, nova, llama…" className="settings-price-filter" variant="secondary" />
            </TextField>
          ) : null}
        </div>
        {aws && 'error' in aws ? (
          <div className="sub" role="alert" style={{ padding: '10px 18px', color: 'var(--critical-text)' }}>
            {aws.error}
          </div>
        ) : aws && 'prices' in aws ? (
          <div style={{ maxHeight: 360, overflowY: 'auto', marginTop: 8 }}>
            <ConsoleTable ariaLabel="AWS model list prices">
              <Table.Header>
                <Table.Column isRowHeader>Model</Table.Column>
                <Table.Column>Tier</Table.Column>
                <Table.Column className="num">Input</Table.Column>
                <Table.Column className="num">Output</Table.Column>
                <Table.Column className="num">Cache read</Table.Column>
                <Table.Column aria-label="Use" />
              </Table.Header>
              <Table.Body>
                {awsRows.map((p, i) => (
                  <Table.Row key={`${p.provider}/${p.model}/${p.tier}/${i}`} id={`aws-price-${i}`}>
                    <Table.Cell>
                      {p.model}
                      <span className="sub"> · {p.provider}</span>
                    </Table.Cell>
                    <Table.Cell>{p.tier || 'standard'}</Table.Cell>
                    <Table.Cell className="num">{p.input_per_mtok ?? '–'}</Table.Cell>
                    <Table.Cell className="num">{p.output_per_mtok ?? '–'}</Table.Cell>
                    <Table.Cell className="num">{p.cache_read_per_mtok ?? '–'}</Table.Cell>
                    <Table.Cell>
                      {canEdit && p.input_per_mtok !== null && p.output_per_mtok !== null ? (
                        <Button type="button" variant="secondary" size="sm" onPress={() => useAWS(p)}>
                          Use
                        </Button>
                      ) : null}
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </ConsoleTable>
          </div>
        ) : null}
        <p className="sub" style={{ padding: '8px 18px 14px', margin: 0 }}>
          “Global” is global cross-region inference; “standard” is in-region. <b>Use</b> copies the prices into a row above; enter the Bedrock model ID as it
          appears in your runs (see “Models used” below) and save. USD per million tokens.
        </p>
      </Card>

      <Card variant="default" className="settings-form-card settings-form-card-flush">
        <div className="section-title">
          <h2>Models used in the last 7 days</h2>
          <span className="sub">Without a workspace price, list prices apply</span>
        </div>
        {models.length === 0 ? (
          <div className="empty">No LLM calls yet.</div>
        ) : (
          <ConsoleTable ariaLabel="Models used in the last 7 days">
            <Table.Header>
              <Table.Column isRowHeader>Model</Table.Column>
              <Table.Column className="num">Calls</Table.Column>
              <Table.Column className="num">Unpriced</Table.Column>
              <Table.Column>Price</Table.Column>
              <Table.Column aria-label="Action" />
            </Table.Header>
            <Table.Body>
              {models.map((m) => {
                const own = !uncovered.includes(m);
                return (
                  <Table.Row key={`${m.provider}/${m.model}`} id={`${m.provider}/${m.model}`}>
                    <Table.Cell className="truncate">
                      <code>{m.model}</code>
                      {m.provider ? <span className="sub"> · {m.provider}</span> : null}
                    </Table.Cell>
                    <Table.Cell className="num">{formatCount(m.calls)}</Table.Cell>
                    <Table.Cell className="num">{m.unpriced_calls ? <span className="badge badge-warn">{formatCount(m.unpriced_calls)}</span> : '0'}</Table.Cell>
                    <Table.Cell>{own ? <span className="badge badge-ok">Workspace</span> : m.unpriced_calls === m.calls ? <span className="badge">Unknown</span> : <span className="badge">List</span>}</Table.Cell>
                    <Table.Cell>
                      {canEdit && !own ? (
                        <Button type="button" variant="secondary" size="sm" onPress={() => add(m.provider, m.model)}>
                          Set price
                        </Button>
                      ) : null}
                    </Table.Cell>
                  </Table.Row>
                );
              })}
            </Table.Body>
          </ConsoleTable>
        )}
      </Card>
    </form>
              </Modal.Body>
            </Modal.Dialog>
          </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}
