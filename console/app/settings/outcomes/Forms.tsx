'use client';

import { useActionState, useState } from 'react';
import { Button, Description, Input, Label, ListBox, Modal, Select, TextArea, TextField } from '@heroui/react';
import { createEndpointAction, revokeEndpointAction, saveOutcomeSettingsAction, type OutcomeActionState } from './actions';

const idle: OutcomeActionState = { kind: 'idle' };

function Status({ state }: { state: OutcomeActionState }) {
  if (state.kind === 'error')
    return (
      <div className="notice notice-error" role="alert">
        <span aria-hidden="true">✕</span>
        <div>{state.message}</div>
      </div>
    );
  if (state.kind === 'saved')
    return (
      <div className="notice" role="status">
        <span aria-hidden="true">✓</span>
        <div>Saved. Grading on the Agents page uses the new reversal list right away.</div>
      </div>
    );
  return null;
}

export function SettingsForm({ reversals, pendingHours, canManage }: { reversals: string[]; pendingHours: number; canManage: boolean }) {
  const [state, action, pending] = useActionState(saveOutcomeSettingsAction, idle);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="primary" className="settings-action-button" onPress={() => setOpen(true)} isDisabled={!canManage}>Edit reversal policy</Button>
      <Modal.Backdrop isOpen={open} isDismissable variant="opaque" onOpenChange={setOpen}>
          <Modal.Container size="lg">
            <Modal.Dialog aria-labelledby="edit-reversal-policy-title">
              <Modal.Header>
                <div>
                  <span className="review-section-label">Business outcomes</span>
                  <Modal.Heading id="edit-reversal-policy-title">Edit reversal policy</Modal.Heading>
                  <p>Define the business events that can reverse a completed run.</p>
                </div>
                <Modal.CloseTrigger aria-label="Close dialog">Close</Modal.CloseTrigger>
              </Modal.Header>
              <Modal.Body>
    <form action={action} className="stack">
      <div className="outcome-editor">
        <TextField name="reversals" className="outcome-field" isDisabled={!canManage}>
          <Label>Outcome names</Label>
          <Description>One per line. These outcomes mark a run as reversed even when its steps and evals passed.</Description>
          <TextArea
            rows={4}
            className="outcome-textarea"
            defaultValue={reversals.join('\n')}
            placeholder={'ticket_reopened\nrefund_reversed\nescalated_to_human'}
            aria-describedby="outcome-examples"
            variant="secondary"
          />
          <span id="outcome-examples" className="field-hint">
            Examples: <code>ticket_reopened</code> <code>refund_reversed</code> <code>escalated_to_human</code>
          </span>
        </TextField>
        <aside className="outcome-callout" aria-label="How reversal outcomes work">
          <span className="outcome-callout-icon" aria-hidden="true">↗</span>
          <div>
            <strong>Business truth wins</strong>
            <p className="sub">Late events can change the outcome grade after the run has finished.</p>
          </div>
        </aside>
      </div>
      <div className="outcome-retry">
        <div>
          <span className="field-label">Unmatched event window</span>
          <span className="sub">Keep retrying events that have not found a matching run. Maximum 7 days.</span>
        </div>
        <TextField name="pending_hours" className="unit-input" isDisabled={!canManage}>
          <Label>Retry window in hours</Label>
          <div className="unit-input-control">
            <Input type="number" min={1} max={168} defaultValue={pendingHours} variant="secondary" />
            <span>hours</span>
          </div>
        </TextField>
      </div>
      {canManage ? (
        <div className="form-actions">
          <Button type="submit" variant="primary" isDisabled={pending}>
            {pending ? 'Saving…' : 'Save'}
          </Button>
          <span className="sub">Changes apply to new and already matched outcome evidence.</span>
        </div>
      ) : null}
      <Status state={state} />
    </form>
              </Modal.Body>
            </Modal.Dialog>
          </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}

export function CreateEndpointForm({ ingestUrl }: { ingestUrl: string }) {
  const [state, action, pending] = useActionState(createEndpointAction, idle);
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="primary" className="settings-action-button" onPress={() => setOpen(true)}>Create webhook endpoint</Button>
      <Modal.Backdrop isOpen={open} isDismissable variant="opaque" onOpenChange={setOpen}>
          <Modal.Container size="lg">
            <Modal.Dialog aria-labelledby="create-webhook-title">
              <Modal.Header>
                <div>
                  <span className="review-section-label">Business outcomes</span>
                  <Modal.Heading id="create-webhook-title">Create a signed webhook</Modal.Heading>
                  <p>Use a signed endpoint when the source system should not store a Bindle key.</p>
                </div>
                <Modal.CloseTrigger aria-label="Close dialog">Close</Modal.CloseTrigger>
              </Modal.Header>
              <Modal.Body>
                <form action={action} className="settings-dialog-form">
                  <TextField name="name" isRequired>
                    <Label>Endpoint name</Label>
                    <Input placeholder="e.g. Helpdesk" maxLength={80} variant="secondary" />
                  </TextField>
                  <div className="settings-dialog-actions">
                    <Button type="button" variant="secondary" onPress={() => setOpen(false)}>Cancel</Button>
                    <Button type="submit" variant="primary" isDisabled={pending}>{pending ? 'Creating…' : 'Create endpoint'}</Button>
                  </div>
                  {state.kind === 'created' ? (
                    <div className="notice notice-warn" role="status">
                      <span aria-hidden="true">⚠</span>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <strong>Copy the signing secret for “{state.name}” now. It won&apos;t be shown again.</strong>
                        <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
                          <code className="mono" style={{ overflowWrap: 'anywhere', flex: 1 }}>
                            {state.secret}
                          </code>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onPress={async () => {
                              await navigator.clipboard.writeText(state.secret);
                              setCopied(true);
                            }}
                          >
                            {copied ? 'Copied' : 'Copy'}
                          </Button>
                        </div>
                        <div className="sub" style={{ marginTop: 6 }}>
                          POST events to <code>{ingestUrl + state.path}</code> with <code>{state.header}: t=&lt;unix seconds&gt;,v1=&lt;hex HMAC-SHA256(secret, t + &quot;.&quot; + body)&gt;</code>.
                          Requests more than 5 minutes old are rejected.
                        </div>
                      </div>
                    </div>
                  ) : (
                    <Status state={state} />
                  )}
                </form>
              </Modal.Body>
            </Modal.Dialog>
          </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}

export function RevokeEndpointForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(revokeEndpointAction, idle);
  return (
    <form action={action} style={{ display: 'inline' }}>
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="danger-soft" size="sm" isDisabled={pending}>
        {pending ? 'Revoking…' : 'Revoke'}
      </Button>
      <Status state={state} />
    </form>
  );
}
