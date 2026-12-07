'use client';

import { useActionState, type ReactNode } from 'react';
import { Button, Checkbox, Input, Label, ListBox, Select } from '@heroui/react';
import { addReleasePolicyExceptionAction, createReleasePolicyAction, evaluateReleasePolicyAction, type PolicyActionState } from './actions';
import type { ReleasePolicyException } from '@/lib/evals';

const idle: PolicyActionState = { kind: 'idle' };

function Status({ state }: { state: PolicyActionState }) {
  if (state.kind === 'idle') return null;
  return <span className="sub" role={state.kind === 'error' ? 'alert' : 'status'} style={state.kind === 'error' ? { color: 'var(--critical-text)' } : undefined}>{state.message}</span>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="policy-field">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

const ruleLabels = [
  ['require_evaluations', 'Require evaluation evidence'],
  ['require_contract', 'Require complete contract evidence'],
  ['require_outcomes', 'Require observed outcomes'],
  ['require_approval', 'Require explicit approval'],
  ['require_no_drift', 'Require no contract drift'],
  ['require_process_safety', 'Require process safety evidence'],
  ['require_recoverability', 'Require recoverability evidence'],
] as const;

export function NewPolicyForm() {
  const [state, action, pending] = useActionState(createReleasePolicyAction, idle);
  return (
    <form action={action} className="eval-form policy-form">
      <div className="policy-form-grid">
        <Field label="Name"><Input name="name" variant="secondary" fullWidth required maxLength={100} placeholder="production-gate" /></Field>
        <Field label="Version"><Input name="version" variant="secondary" fullWidth type="number" min={1} defaultValue={1} required /></Field>
        <Field label="Owner"><Input name="owner" variant="secondary" fullWidth required maxLength={100} placeholder="platform" /></Field>
        <Field label="Expires"><Input name="expires_at" variant="secondary" fullWidth type="date" required /></Field>
      </div>
      <Field label="Description"><Input name="description" variant="secondary" fullWidth maxLength={500} placeholder="Evidence required before production release." /></Field>
      <fieldset className="policy-rules">
        <legend>Gate rules</legend>
        {ruleLabels.map(([name, label]) => (
          <Checkbox className="inline" key={name} name={name} variant="secondary">
            <Checkbox.Content>
              <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
              {label}
            </Checkbox.Content>
          </Checkbox>
        ))}
      </fieldset>
      <Button type="submit" variant="primary" className="quality-action-button" isDisabled={pending}>{pending ? 'Creating…' : 'Create policy'}</Button>
      <Status state={state} />
    </form>
  );
}

export function PolicyExceptionForm({ policyId }: { policyId: string }) {
  const [state, action, pending] = useActionState(addReleasePolicyExceptionAction, idle);
  return (
    <form action={action} className="eval-form policy-form">
      <input type="hidden" name="policy_id" value={policyId} />
      <Field label="Scope"><Input name="scope" variant="secondary" fullWidth required maxLength={200} placeholder="experiment:ex_…" /></Field>
      <Field label="Reason"><Input name="reason" variant="secondary" fullWidth required maxLength={500} placeholder="Why this release may temporarily bypass the gate." /></Field>
      <Field label="Expires"><Input name="expires_at" variant="secondary" fullWidth type="date" required /></Field>
      <Button type="submit" variant="secondary" className="quality-action-button" isDisabled={pending}>{pending ? 'Recording…' : 'Record exception'}</Button>
      <Status state={state} />
    </form>
  );
}

export function EvaluatePolicyForm({ policyId, exceptions }: { policyId: string; exceptions: ReleasePolicyException[] }) {
  const [state, action, pending] = useActionState(evaluateReleasePolicyAction, idle);
  return (
    <div className="policy-evaluation">
      <form action={action} className="eval-form policy-form">
        <input type="hidden" name="policy_id" value={policyId} />
        <Field label="Proof ID"><Input name="proof_id" variant="secondary" fullWidth required spellCheck={false} placeholder="proof_…" /></Field>
        {exceptions.length > 0 ? (
          <Select className="policy-select" name="exception_id" variant="secondary" placeholder="Do not apply an exception">
            <Label>Apply exception</Label>
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover>
              <ListBox>
                {exceptions.map((exception) => (
                  <ListBox.Item key={exception.id} id={exception.id} textValue={`${exception.scope} · ${exception.id}`}>
                    {exception.scope} · {exception.id}
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        ) : null}
        <Button type="submit" variant="secondary" className="quality-action-button" isDisabled={pending}>{pending ? 'Evaluating…' : 'Evaluate proof'}</Button>
        <Status state={state} />
      </form>
      {state.kind === 'done' && state.evaluation ? (
        <div className={`policy-evaluation-result ${state.evaluation.gate_passed ? 'is-good' : 'is-blocked'}`} role="status">
          <strong>{state.evaluation.decision}</strong>
          {state.evaluation.failures.length > 0 ? <ul>{state.evaluation.failures.map((failure) => <li key={`${failure.rule}:${failure.reason}`}><b>{failure.rule}</b> — {failure.reason}</li>)}</ul> : <span className="sub">All configured rules have evidence.</span>}
        </div>
      ) : null}
    </div>
  );
}
