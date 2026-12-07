'use client';

import { useActionState, useState } from 'react';
import { Button, Card, Checkbox, Description, Input, Label, Modal, TextArea, TextField } from '@heroui/react';
import { formatPatterns, type SDKConfig } from '@/lib/sdksettings';
import { saveSettingsAction, type SaveState } from './actions';

export function SettingsForm({ config, canEdit }: { config: SDKConfig; canEdit: boolean }) {
  const [state, action, pending] = useActionState<SaveState, FormData>(saveSettingsAction, { kind: 'idle' });
  const [open, setOpen] = useState(false);
  // After a save, the page re-renders with the new version; keep the key in
  // sync so the form resets to the stored values.
  return (
    <>
      <Button type="button" variant="primary" className="settings-action-button" onPress={() => setOpen(true)} isDisabled={!canEdit}>Edit SDK settings</Button>
      <Modal.Backdrop isOpen={open} isDismissable variant="opaque" onOpenChange={setOpen}>
          <Modal.Container size="lg" scroll="inside">
            <Modal.Dialog aria-labelledby="edit-sdk-settings-title">
              <Modal.Header>
                <div>
                  <span className="review-section-label">Data controls</span>
                  <Modal.Heading id="edit-sdk-settings-title">Edit SDK settings</Modal.Heading>
                  <p>These settings apply to new traces and can only be made stricter by agent code.</p>
                </div>
                <Modal.CloseTrigger aria-label="Close dialog">Close</Modal.CloseTrigger>
              </Modal.Header>
              <Modal.Body>
    <form action={action} key={config.version} className="stack" style={{ maxWidth: 720 }}>
      <input type="hidden" name="version" value={config.version} />
      <fieldset disabled={!canEdit || pending} style={{ border: 0, padding: 0, margin: 0 }} className="stack">
        <Card variant="default">
          <h2>Sampling</h2>
          <TextField name="sample_percent" defaultValue={String(Math.round(config.sample_rate * 100000) / 1000)}>
            <Label>Trace sampling</Label>
            <Input type="number" min={0} max={100} step="any" aria-describedby="sample-help" />
            <Description>Keep this percentage of traces.</Description>
          </TextField>
          <p id="sample-help" className="sub" style={{ marginBottom: 0 }}>
            Whole traces are kept or dropped together, using the same rule in the SDK and in Bindle&apos;s ingest.
          </p>
        </Card>
        <Card variant="default">
          <h2>Content capture</h2>
          <Checkbox name="capture_content" defaultSelected={config.capture_content}>
            Send prompts, outputs and reasoning
          </Checkbox>
          <p className="sub" style={{ marginBottom: 0 }}>
            When off, steps keep their timing, status, tokens and errors, and their content is removed in the SDK and again by
            Bindle before storage.
          </p>
        </Card>
        <Card variant="default">
          <h2>Extra redaction patterns</h2>
          <TextField name="patterns">
            <Label>Custom patterns</Label>
            <TextArea
              rows={6}
              defaultValue={formatPatterns(config.redact_patterns)}
              placeholder={'ORDER_ID=\\bord_[0-9a-f]{8}\\b\nACCOUNT=acct-\\d+'}
              spellCheck={false}
              className="mono"
              aria-describedby="patterns-help"
            />
            <Description>One <code>NAME=regex</code> per line, up to 20 patterns.</Description>
          </TextField>
          <p id="patterns-help" className="sub" style={{ marginBottom: 0 }}>
            One <code>NAME=regex</code> per line, up to 20. Matches become <code>[REDACTED:NAME]</code>. These add to the
            built-in rules (emails, phone numbers, cards, secrets), which can&apos;t be turned off. Nested repetition such as{' '}
            <code>(a+)+</code> isn&apos;t allowed, so a pattern can&apos;t slow your agent down.
          </p>
        </Card>
      </fieldset>
      {canEdit ? (
        <div className="filters" style={{ marginBottom: 0 }}>
          <Button type="submit" variant="primary" isDisabled={pending}>
            {pending ? 'Saving…' : 'Save settings'}
          </Button>
          {state.kind === 'saved' ? (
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
