'use client';

import { useActionState, useState } from 'react';
import { Button, Checkbox, Input, Label, ListBox, Select, TextField } from '@heroui/react';
import { SendIcon } from '@/components/Icons';
import { CHANNEL_KINDS, FEATURE_KINDS, HAS_MIN, RULE_KINDS, WINDOWS, describeRule, incidentStatusLabel, thresholdInput, type AlertRule, type ChannelKind, type IncidentStatus, type RuleKind } from '@/lib/alerting';
import { channelAction, createChannelAction, createRuleAction, incidentAction, updateRuleAction, type AlertActionState } from './actions';

const idle: AlertActionState = { kind: 'idle' };

function Status({ state }: { state: AlertActionState }) {
  const [copied, setCopied] = useState(false);
  if (state.kind === 'error')
    return (
      <div className="notice notice-error" role="alert">
        <span aria-hidden="true">✕</span>
        <div>{state.message}</div>
      </div>
    );
  if (state.kind !== 'done') return null;
  if (!state.secret)
    return (
      <span className="sub" role="status">
        ✓ {state.message}
      </span>
    );
  const secret = state.secret;
  return (
    <div className="notice notice-warn" role="status">
      <span aria-hidden="true">⚠</span>
      <div style={{ minWidth: 0, flex: 1 }}>
        <strong>{state.message} Copy the signing secret now. It won&apos;t be shown again.</strong>
        <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
          <code className="mono" style={{ overflowWrap: 'anywhere', flex: 1 }}>
            {secret}
          </code>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="alert-action-button"
            onPress={async () => {
              await navigator.clipboard.writeText(secret);
              setCopied(true);
            }}
          >
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
        <div className="sub" style={{ marginTop: 6 }}>
          Verify each request: HMAC-SHA256 of <code>X-Bindle-Timestamp + &quot;.&quot; + body</code> with this secret must equal{' '}
          <code>X-Bindle-Signature</code> (after <code>sha256=</code>). Reject timestamps older than 5 minutes.
        </div>
      </div>
    </div>
  );
}

function WindowSelect({ value }: { value: number }) {
  return (
    <Select name="window" defaultSelectedKey={String(value)} aria-label="Window" variant="secondary">
      <Label className="visually-hidden">Window</Label>
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {WINDOWS.map((w) => (
            <ListBox.Item key={w.minutes} id={String(w.minutes)} textValue={w.label}>
              {w.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

export function NewRuleForm({ features = [], empty = false, placement = 'section' }: { features?: string[]; empty?: boolean; placement?: 'section' | 'header' }) {
  const kinds = RULE_KINDS.filter((k) => !FEATURE_KINDS[k.kind] || features.includes(FEATURE_KINDS[k.kind]!));
  const [state, action, pending] = useActionState(createRuleAction, idle);
  const [kind, setKind] = useState<RuleKind>('run_cost');
  const [open, setOpen] = useState(false);
  const meta = RULE_KINDS.find((k) => k.kind === kind)!;
  return (
    <>
      {empty ? (
        <div className="alert-rule-empty">
          <div>
            <span className="review-section-label">No detection rules configured</span>
            <h3>Choose the signals that deserve attention.</h3>
            <p>Start with recurring failures, expensive runs, new errors, or a weekly digest.</p>
          </div>
          <Button type="button" variant="primary" className="alert-action-button" onPress={() => setOpen(true)}>Create rule</Button>
        </div>
      ) : placement === 'header' ? (
        <Button type="button" size="sm" variant="primary" className="alert-action-button" onPress={() => setOpen(true)}>Create rule</Button>
      ) : (
        <div className="alert-rule-addbar">
          <div>
            <strong>Add another detection rule</strong>
            <span className="sub">Define a signal Bindle should check every minute.</span>
          </div>
          <Button type="button" variant="secondary" className="alert-action-button" onPress={() => setOpen(true)}>Create rule</Button>
        </div>
      )}
      {open ? (
        <div className="alert-dialog-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}>
          <div className="alert-dialog" role="dialog" aria-modal="true" aria-labelledby="create-rule-title">
            <div className="alert-dialog-header">
              <div>
                <span className="review-section-label">Detection rule</span>
                <h3 id="create-rule-title">What should Bindle watch?</h3>
                <p>Rules run once per minute and group repeated signals into an actionable alert.</p>
              </div>
            </div>
            <form action={action} className="alert-rule-dialog-form">
              <Select
                name="kind"
                selectedKey={kind}
                onSelectionChange={(key) => setKind(String(key) as RuleKind)}
                aria-label="Signal"
                variant="secondary"
              >
                <Label>Signal</Label>
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    {kinds.map((k) => (
                      <ListBox.Item key={k.kind} id={k.kind} textValue={k.label}>
                        {k.label}
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
              {kind === 'weekly_digest' ? (
                <>
                  <input type="hidden" name="threshold" value="1" />
                  <input type="hidden" name="window" value="1440" />
                </>
              ) : (
                <>
                  <TextField name="threshold" isRequired variant="secondary">
                    <Label>Threshold</Label>
                    <Input inputMode="decimal" placeholder={meta.unit} />
                  </TextField>
                  <div className="alert-rule-dialog-value">
                    <WindowSelect value={kind === 'cost_regression' ? 1440 : 60} />
                    <span className="sub">{meta.unit}</span>
                  </div>
                </>
              )}
              {HAS_MIN.includes(kind) ? (
                <TextField name="min_runs" variant="secondary">
                  <Label>Minimum count</Label>
                  <Input inputMode="numeric" placeholder="Optional" />
                </TextField>
              ) : null}
              <div className="alert-dialog-help sub">{meta.help}</div>
              <div className="alert-dialog-actions">
                <Button type="button" variant="secondary" className="alert-action-button" onPress={() => setOpen(false)}>Cancel</Button>
                <Button type="submit" variant="primary" className="alert-action-button" isDisabled={pending}>
                  {pending ? 'Adding…' : 'Create rule'}
                </Button>
              </div>
              <Status state={state} />
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}

export function RuleRow({ rule, canEdit }: { rule: AlertRule; canEdit: boolean }) {
  const [state, action, pending] = useActionState(updateRuleAction, idle);
  const [editing, setEditing] = useState(false);
  const meta = RULE_KINDS.find((k) => k.kind === rule.kind);
  return (
    <div className={`alert-rule-card ${rule.enabled ? 'alert-rule-enabled' : 'alert-rule-disabled'} ${editing ? 'alert-rule-editing' : ''}`}>
      <div className="alert-rule-summary">
        <div className="alert-rule-summary-copy">
          <div className="alert-rule-meta">
            <span className={`alert-rule-state ${rule.enabled ? 'alert-rule-state-on' : ''}`}>{rule.enabled ? 'Active' : 'Paused'}</span>
            <span className="sub">{meta?.label ?? rule.kind}</span>
          </div>
          <h3>{meta?.label ?? rule.kind}</h3>
          <p>{describeRule(rule)}</p>
        </div>
        <div className="alert-rule-actions">
          {canEdit ? (
            <Button type="button" size="sm" variant="secondary" className="alert-action-button" onPress={() => setEditing((value) => !value)} aria-expanded={editing}>
              {editing ? 'Cancel' : 'Edit rule'}
            </Button>
          ) : null}
          {!canEdit ? <span className="alert-rule-readonly">Read only</span> : null}
        </div>
      </div>
      {editing && canEdit ? (
        <form action={action} className="alert-rule-editor alert-rule-edit-form">
          <input type="hidden" name="id" value={rule.id} />
          <input type="hidden" name="kind" value={rule.kind} />
          <div className="alert-rule-editor-heading">
            <div>
              <span className="review-section-label">Edit detection rule</span>
              <span className="sub">Changes apply to the next alert check.</span>
            </div>
          </div>
          <div className="alert-rule-editor-fields">
            {rule.kind === 'weekly_digest' ? (
              <>
                <input type="hidden" name="threshold" value="1" />
                <input type="hidden" name="window" value="1440" />
                <div className="alert-rule-fixed"><span className="review-section-label">Schedule</span><b>Mondays at 09:00 UTC</b></div>
              </>
            ) : (
              <>
                <TextField name="threshold" defaultValue={thresholdInput(rule.kind, rule.threshold)} variant="secondary">
                  <Label>Threshold</Label>
                  <Input inputMode="decimal" aria-label={`Threshold (${meta?.unit ?? ''})`} />
                </TextField>
                <WindowSelect value={rule.window_minutes} />
              </>
            )}
            {HAS_MIN.includes(rule.kind) ? (
              <TextField name="min_runs" defaultValue={String(rule.min_runs)} variant="secondary">
                <Label>Minimum count</Label>
                <Input inputMode="numeric" aria-label="Minimum runs" />
              </TextField>
            ) : null}
          </div>
          <div className="alert-rule-editor-actions">
            <Checkbox name="enabled" defaultSelected={rule.enabled} variant="secondary">
              <Checkbox.Content>
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                Active
              </Checkbox.Content>
            </Checkbox>
            <Button type="submit" size="sm" variant="primary" className="alert-action-button" isDisabled={pending}>{pending ? 'Saving…' : 'Save changes'}</Button>
          </div>
          <div className="alert-rule-editor-status"><Status state={state} /></div>
        </form>
      ) : null}
    </div>
  );
}

export function NewChannelForm({ empty = false, placement = 'section' }: { empty?: boolean; placement?: 'section' | 'header' }) {
  const [state, action, pending] = useActionState(createChannelAction, idle);
  const [kind, setKind] = useState<ChannelKind>('slack');
  const [open, setOpen] = useState(false);
  const meta = CHANNEL_KINDS.find((k) => k.kind === kind)!;
  return (
    <>
      {empty ? (
        <div className="alert-channel-empty">
          <span className="alert-empty-icon" aria-hidden="true"><SendIcon /></span>
          <div>
            <span className="review-section-label">No destinations configured</span>
            <h3>Choose where operational alerts should go.</h3>
            <p>Connect Slack, a webhook, or email when your team is ready to receive alert groups.</p>
          </div>
          <Button type="button" variant="primary" className="alert-action-button" onPress={() => setOpen(true)}>Add channel</Button>
        </div>
      ) : placement === 'header' ? (
        <Button type="button" size="sm" variant="primary" className="alert-action-button" onPress={() => setOpen(true)}>Add channel</Button>
      ) : (
        <div className="alert-channel-addbar">
          <div>
            <strong>Add another destination</strong>
            <span className="sub">Connect a new place for alert delivery.</span>
          </div>
          <Button type="button" variant="secondary" className="alert-action-button" onPress={() => setOpen(true)}>Add channel</Button>
        </div>
      )}
      {open ? (
        <div className="alert-dialog-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}>
          <div className="alert-dialog" role="dialog" aria-modal="true" aria-labelledby="add-channel-title">
            <div className="alert-dialog-header">
              <div>
                <span className="review-section-label">Delivery channel</span>
                <h3 id="add-channel-title">Where should alerts go?</h3>
                <p>Bindle will send alert-group notifications to this destination.</p>
              </div>
              <Button type="button" size="sm" variant="secondary" className="alert-action-button" onPress={() => setOpen(false)}>Close</Button>
            </div>
            <form action={action} className="alert-channel-dialog-form">
              <Select
                name="kind"
                selectedKey={kind}
                onSelectionChange={(key) => setKind(String(key) as ChannelKind)}
                aria-label="Channel type"
                variant="secondary"
              >
                <Label>Channel type</Label>
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    {CHANNEL_KINDS.map((k) => (
                      <ListBox.Item key={k.kind} id={k.kind} textValue={k.label}>
                        {k.label}
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
              <TextField name="name" variant="secondary">
                <Label>Name</Label>
                <Input placeholder="e.g. #agent-oncall" maxLength={100} />
              </TextField>
              <TextField name="target" isRequired type={kind === 'email' ? 'email' : 'url'} variant="secondary">
                <Label>Destination</Label>
                <Input placeholder={meta.placeholder} />
              </TextField>
              <div className="alert-dialog-actions">
                <Button type="button" variant="secondary" className="alert-action-button" onPress={() => setOpen(false)}>Cancel</Button>
                <Button type="submit" variant="primary" className="alert-action-button" isDisabled={pending}>
                  {pending ? 'Adding…' : 'Add channel'}
                </Button>
              </div>
            </form>
            <Status state={state} />
          </div>
        </div>
      ) : null}
    </>
  );
}

export function ChannelActions({ id, name, enabled }: { id: string; name: string; enabled: boolean }) {
  const [state, action, pending] = useActionState(channelAction, idle);
  return (
    <div>
      <form
        action={action}
        style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}
        onSubmit={(event) => {
          const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
          if (submitter?.value === 'delete' && !confirm(`Delete “${name}”? Alerts stop going there.`)) {
            event.preventDefault();
          }
        }}
      >
        <input type="hidden" name="id" value={id} />
        <Button type="submit" size="sm" variant="secondary" className="alert-action-button" name="op" value="test" isDisabled={pending}>
          Send test
        </Button>
        <Button type="submit" size="sm" variant="secondary" className="alert-action-button" name="op" value={enabled ? 'pause' : 'resume'} isDisabled={pending}>
          {enabled ? 'Pause' : 'Resume'}
        </Button>
        <Button
          type="submit"
          size="sm"
          variant="danger-soft"
          className="alert-action-button"
          name="op"
          value="delete"
          isDisabled={pending}
        >
          Delete
        </Button>
      </form>
      <Status state={state} />
    </div>
  );
}

export function IncidentActions({ id, status }: { id: string; status: IncidentStatus | string }) {
  const [state, action, pending] = useActionState(incidentAction, idle);
  const options: { op: 'acknowledge' | 'review' | 'fix' | 'close' | 'mute' | 'reopen'; label: string }[] =
    status === 'closed' ? [{ op: 'reopen', label: 'Reopen' }] :
    status === 'muted' ? [{ op: 'reopen', label: 'Reopen' }] :
    status === 'fixed' ? [{ op: 'close', label: 'Close' }, { op: 'reopen', label: 'Reopen' }] :
    status === 'in_review' ? [{ op: 'fix', label: 'Mark fixed' }, { op: 'mute', label: 'Mute' }] :
    status === 'acknowledged' ? [{ op: 'review', label: 'Start review' }, { op: 'mute', label: 'Mute' }] :
    [{ op: 'acknowledge', label: 'Acknowledge' }, { op: 'review', label: 'Start review' }, { op: 'mute', label: 'Mute' }];
  return (
    <div>
      <form action={action} className="incident-actions">
        <input type="hidden" name="id" value={id} />
        {options.map((option) => (
          <Button key={option.op} type="submit" size="sm" variant="secondary" className="alert-action-button" name="op" value={option.op} isDisabled={pending}>
            {pending ? 'Saving…' : option.label}
          </Button>
        ))}
        <Button type="submit" size="sm" variant="primary" className="alert-action-button" name="op" value="create_dataset" isDisabled={pending}>
          Create dataset
        </Button>
      </form>
      <span className="sr-only">{incidentStatusLabel(status)}</span>
      <Status state={state} />
    </div>
  );
}
