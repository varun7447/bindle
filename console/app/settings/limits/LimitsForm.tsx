'use client';

import { useActionState, useState } from 'react';
import { Button, Card, Checkbox, Input, Modal, Table } from '@heroui/react';
import { ConsoleTable } from '@/components/ConsoleTable';
import { formatCost } from '@/lib/format';
import { type LimitRow, type LimitsResponse, MAX_LIMITS, emptyRow, parseRows, rowState, toRow } from '@/lib/limits';
import { saveLimitsAction, type SaveState } from './actions';

const TONE = { ok: 'badge-ok', warning: 'badge-warn', critical: 'badge-failed' } as const;

export function LimitsForm({ data, agents, canEdit }: { data: LimitsResponse; agents: string[]; canEdit: boolean }) {
  const [state, action, pending] = useActionState<SaveState, FormData>(saveLimitsAction, { kind: 'idle' });
  const initial = data.limits.length ? data.limits.map(toRow) : [emptyRow('*')];
  const [rows, setRows] = useState<LimitRow[]>(initial);
  const [open, setOpen] = useState(false);
  const set = (i: number, patch: Partial<LimitRow>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const spend = data.spend_today ?? {};
  const preview = parseRows(rows);

  return (
    <>
      <Button type="button" variant="primary" className="settings-action-button" onPress={() => setOpen(true)} isDisabled={!canEdit}>Edit agent limits</Button>
      <Modal.Backdrop isOpen={open} isDismissable variant="opaque" onOpenChange={setOpen}>
          <Modal.Container size="full" scroll="inside">
            <Modal.Dialog aria-labelledby="edit-agent-limits-title">
              <Modal.Header>
                <div>
                  <span className="review-section-label">Runtime governance</span>
                  <Modal.Heading id="edit-agent-limits-title">Edit agent limits</Modal.Heading>
                  <p>Pause agents, cap usage, and set daily budgets.</p>
                </div>
                <Modal.CloseTrigger aria-label="Close dialog">Close</Modal.CloseTrigger>
              </Modal.Header>
              <Modal.Body>
    <form action={action} key={data.version} className="stack">
      <input type="hidden" name="version" value={data.version} />
      <input type="hidden" name="rows" value={JSON.stringify(rows)} />
      <datalist id="known-agents">
        <option value="*">All agents</option>
        {agents.map((a) => (
          <option key={a} value={a} />
        ))}
      </datalist>
      <Card variant="default" className="settings-form-card">
        <fieldset disabled={!canEdit || pending} style={{ border: 0, padding: 0, margin: 0 }}>
          <div style={{ overflowX: 'auto' }}>
            <ConsoleTable ariaLabel="Edit agent limits" className="limits-table">
              <Table.Header>
                <Table.Column isRowHeader>Agent</Table.Column>
                <Table.Column>Paused</Table.Column>
                <Table.Column className="num">Max steps / run</Table.Column>
                <Table.Column className="num">Max tokens / run</Table.Column>
                <Table.Column className="num">Max repeated calls</Table.Column>
                <Table.Column className="num">Daily budget (USD)</Table.Column>
                <Table.Column>Pause over budget</Table.Column>
                <Table.Column>Today</Table.Column>
                <Table.Column aria-label="Remove" />
              </Table.Header>
              <Table.Body>
                {rows.map((r, i) => {
                  const agent = r.agent.trim();
                  const st = rowState(
                    { agent, paused: r.paused, daily_budget_usd: Number(r.budget) || 0, pause_over_budget: r.pauseOverBudget },
                    data,
                  );
                  const spent = agent && agent !== '*' ? spend[agent] : undefined;
                  return (
                    <Table.Row key={i} id={`limit-row-${i}`}>
                      <Table.Cell>
                        <Input
                          aria-label={`Row ${i + 1} agent`}
                          list="known-agents"
                          value={r.agent}
                          onChange={(e) => set(i, { agent: e.target.value })}
                          placeholder="agent name or *"
                          style={{ width: 180 }}
                          variant="secondary"
                        />
                      </Table.Cell>
                      <Table.Cell>
                        <Checkbox aria-label={`Row ${i + 1} paused`} isSelected={r.paused} onChange={(checked) => set(i, { paused: checked })} variant="secondary">
                          <Checkbox.Content><Checkbox.Control><Checkbox.Indicator /></Checkbox.Control></Checkbox.Content>
                        </Checkbox>
                      </Table.Cell>
                      <Table.Cell className="num">
                        <Input aria-label={`Row ${i + 1} max steps`} inputMode="numeric" value={r.maxSteps} onChange={(e) => set(i, { maxSteps: e.target.value })} placeholder="no limit" style={{ width: 100 }} variant="secondary" />
                      </Table.Cell>
                      <Table.Cell className="num">
                        <Input aria-label={`Row ${i + 1} max tokens`} inputMode="numeric" value={r.maxTokens} onChange={(e) => set(i, { maxTokens: e.target.value })} placeholder="no limit" style={{ width: 120 }} variant="secondary" />
                      </Table.Cell>
                      <Table.Cell className="num">
                        <Input
                          aria-label={`Row ${i + 1} max repeated calls`}
                          inputMode="numeric"
                          value={r.maxRepeats}
                          onChange={(e) => set(i, { maxRepeats: e.target.value })}
                          placeholder="no limit"
                          style={{ width: 100 }}
                          variant="secondary"
                        />
                      </Table.Cell>
                      <Table.Cell className="num">
                        <Input aria-label={`Row ${i + 1} daily budget`} inputMode="decimal" value={r.budget} onChange={(e) => set(i, { budget: e.target.value })} placeholder="none" style={{ width: 100 }} variant="secondary" />
                      </Table.Cell>
                      <Table.Cell>
                        <Checkbox
                          aria-label={`Row ${i + 1} pause over budget`}
                          isSelected={r.pauseOverBudget}
                          onChange={(checked) => set(i, { pauseOverBudget: checked })}
                          variant="secondary"
                        >
                          <Checkbox.Content><Checkbox.Control><Checkbox.Indicator /></Checkbox.Control></Checkbox.Content>
                        </Checkbox>
                      </Table.Cell>
                      <Table.Cell>
                        <span className={`badge ${TONE[st.tone]}`}>{st.label}</span>
                        {spent !== undefined ? <div className="sub">{formatCost(spent, false)} spent today</div> : null}
                      </Table.Cell>
                      <Table.Cell>
                        <Button type="button" variant="secondary" size="sm" onPress={() => setRows((rs) => rs.filter((_, j) => j !== i))} aria-label={`Remove row ${i + 1}`}>
                          ✕
                        </Button>
                      </Table.Cell>
                    </Table.Row>
                  );
                })}
              </Table.Body>
            </ConsoleTable>
          </div>
        </fieldset>
        {canEdit ? (
          <div style={{ padding: '10px 18px 16px' }}>
            <Button type="button" variant="secondary" onPress={() => setRows((rs) => [...rs, emptyRow()])} isDisabled={pending || rows.length >= MAX_LIMITS}>
              + Add a limit
            </Button>
          </div>
        ) : null}
      </Card>
      {canEdit ? (
        <div className="filters" style={{ marginBottom: 0 }}>
          <Button type="submit" variant="primary" isDisabled={pending || Boolean(preview.error)}>
            {pending ? 'Saving…' : 'Save limits'}
          </Button>
          {preview.error ? <span className="sub" role="status">{preview.error}</span> : null}
          {state.kind === 'saved' && !preview.error ? (
            <span className="sub" role="status">
              <span aria-hidden="true" style={{ color: 'var(--good)' }}>✓</span> Saved (version {state.version}). Agents pick it up within two minutes.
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
    </form>
              </Modal.Body>
            </Modal.Dialog>
          </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}
