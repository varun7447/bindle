'use client';

import { useActionState, useState } from 'react';
import { Button, Checkbox, ComboBox, Input, Label, ListBox, Modal, TextField } from '@heroui/react';
import { GRACE_CHOICES } from '@/lib/keys';
import {
  createKeyAction,
  createMgmtKeyAction,
  revokeKeyAction,
  revokeMgmtKeyAction,
  rotateKeyAction,
  type KeyActionState,
} from './actions';
import { SCOPE_LABEL } from '@/lib/passports';

const idle: KeyActionState = { kind: 'idle' };

/** Shows a new secret exactly once, with a copy button. */
function SecretOnce({ state }: { state: KeyActionState }) {
  const [copied, setCopied] = useState(false);
  if (state.kind === 'error')
    return (
      <div className="notice notice-error" role="alert">
        <span aria-hidden="true">✕</span>
        <div>{state.message}</div>
      </div>
    );
  if (state.kind !== 'created') return null;
  return (
    <div className="notice notice-warn" role="status">
      <span aria-hidden="true">⚠</span>
      <div style={{ minWidth: 0, flex: 1 }}>
        <strong>Copy your new key for “{state.name}” now. It won&apos;t be shown again.</strong>
        {state.note ? <div>{state.note}</div> : null}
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
          {state.mgmt ? (
            <>
              Set it as <code>BINDLE_MGMT_KEY</code> in CI or your shell for the <code>bindle</code> CLI. Never give it to an agent.
            </>
          ) : (
            <>
              Set it as <code>BINDLE_API_KEY</code> in your agent&apos;s environment.
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function CreateKeyForm() {
  const [state, action, pending] = useActionState(createKeyAction, idle);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="primary" className="settings-action-button" onPress={() => setOpen(true)}>Create key</Button>
      <Modal.Backdrop isOpen={open} isDismissable variant="opaque" onOpenChange={setOpen}>
          <Modal.Container size="sm">
            <Modal.Dialog aria-labelledby="create-ingest-key-title">
              <Modal.Header>
                <div>
                  <span className="review-section-label">Access management</span>
                  <Modal.Heading id="create-ingest-key-title">Create an ingest key</Modal.Heading>
                  <p>Use this key to send traces from an agent. It will be shown once.</p>
                </div>
                <Modal.CloseTrigger aria-label="Close dialog">Close</Modal.CloseTrigger>
              </Modal.Header>
              <Modal.Body>
                <form action={action} className="settings-dialog-form">
                  <TextField name="name" isRequired>
                    <Label>Key name</Label>
                    <Input placeholder="e.g. production agents" maxLength={100} variant="secondary" />
                  </TextField>
                  <div className="settings-dialog-actions">
                    <Button type="button" variant="secondary" onPress={() => setOpen(false)}>Cancel</Button>
                    <Button type="submit" variant="primary" isDisabled={pending}>{pending ? 'Creating…' : 'Create key'}</Button>
                  </div>
                  <SecretOnce state={state} />
                </form>
              </Modal.Body>
            </Modal.Dialog>
          </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}

export function RotateKeyForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(rotateKeyAction, idle);
  const [grace, setGrace] = useState('24');
  return (
    <div>
      <form action={action} className="key-rotate-form">
        <input type="hidden" name="id" value={id} />
        <ComboBox
          name="grace"
          selectedKey={grace}
          onSelectionChange={(key) => setGrace(String(key))}
          menuTrigger="focus"
          variant="secondary"
          className="key-grace-combobox"
        >
          <Label>Expires</Label>
          <ComboBox.InputGroup>
            <Input aria-label="Expires" />
            <ComboBox.Trigger aria-label="Open expiry options" />
          </ComboBox.InputGroup>
          <ComboBox.Popover className="key-grace-popover">
            <ListBox>
              {GRACE_CHOICES.map((g) => {
                const label = g.label.replace(/^After /, '');
                return (
                  <ListBox.Item key={g.hours} id={String(g.hours)} textValue={label}>
                    <Label>{label}</Label>
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                );
              })}
            </ListBox>
          </ComboBox.Popover>
        </ComboBox>
        <Button type="submit" variant="secondary" isDisabled={pending}>
          {pending ? 'Rotating…' : 'Rotate'}
        </Button>
      </form>
      <SecretOnce state={state} />
    </div>
  );
}

/** Creates a management key for the CLI or CI, with the scopes chosen. */
export function CreateMgmtKeyForm({ scopes }: { scopes: string[] }) {
  const [state, action, pending] = useActionState(createMgmtKeyAction, idle);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="primary" className="settings-action-button" onPress={() => setOpen(true)}>Create management key</Button>
      <Modal.Backdrop isOpen={open} isDismissable variant="opaque" onOpenChange={setOpen}>
          <Modal.Container size="lg">
            <Modal.Dialog aria-labelledby="create-management-key-title">
              <Modal.Header>
                <div>
                  <span className="review-section-label">Access management</span>
                  <Modal.Heading id="create-management-key-title">Create a management key</Modal.Heading>
                  <p>Management keys are for the CLI and CI, never for agents.</p>
                </div>
                <Modal.CloseTrigger aria-label="Close dialog">Close</Modal.CloseTrigger>
              </Modal.Header>
              <Modal.Body>
                <form action={action} className="settings-dialog-form">
                  <TextField name="name" isRequired>
                    <Label>Key name</Label>
                    <Input placeholder="e.g. passports CI" maxLength={100} variant="secondary" />
                  </TextField>
                  <fieldset className="mgmt-key-scopes" aria-label="What the key may do">
                    {scopes.map((s) => (
                      <Checkbox
                        key={s}
                        className="mgmt-key-scope-checkbox"
                        name="scope"
                        value={s}
                        defaultSelected={s === 'passport:write'}
                        variant="secondary"
                      >
                        <Checkbox.Content>
                          <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
                          <span>{SCOPE_LABEL[s] ?? s}</span>
                        </Checkbox.Content>
                      </Checkbox>
                    ))}
                  </fieldset>
                  <div className="settings-dialog-actions">
                    <Button type="button" variant="secondary" onPress={() => setOpen(false)}>Cancel</Button>
                    <Button type="submit" variant="primary" isDisabled={pending}>{pending ? 'Creating…' : 'Create management key'}</Button>
                  </div>
                  <SecretOnce state={state} />
                </form>
              </Modal.Body>
            </Modal.Dialog>
          </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}

export function RevokeMgmtKeyForm({ id, name }: { id: string; name: string }) {
  const [state, action, pending] = useActionState(revokeMgmtKeyAction, idle);
  return (
    <div>
      <form
        action={action}
        onSubmit={(e) => {
          if (!confirm(`Revoke “${name}”? The CLI and CI jobs using it stop working within a minute.`)) e.preventDefault();
        }}
      >
        <input type="hidden" name="id" value={id} />
        <Button type="submit" variant="danger-soft" size="sm" isDisabled={pending}>
          {pending ? 'Revoking…' : 'Revoke'}
        </Button>
      </form>
      {state.kind === 'error' ? <SecretOnce state={state} /> : null}
    </div>
  );
}

export function RevokeKeyForm({ id, name }: { id: string; name: string }) {
  const [state, action, pending] = useActionState(revokeKeyAction, idle);
  return (
    <div>
      <form
        action={action}
        onSubmit={(e) => {
          if (!confirm(`Revoke “${name}”? Agents using it stop sending traces within a minute.`)) e.preventDefault();
        }}
      >
        <input type="hidden" name="id" value={id} />
        <Button type="submit" variant="danger-soft" size="sm" isDisabled={pending}>
          {pending ? 'Revoking…' : 'Revoke'}
        </Button>
      </form>
      {state.kind === 'error' ? <SecretOnce state={state} /> : null}
    </div>
  );
}
