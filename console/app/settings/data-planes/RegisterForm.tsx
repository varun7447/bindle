'use client';

import { useActionState, useState } from 'react';
import { Button, Input, Label, ListBox, Modal, Select, TextField } from '@heroui/react';
import { DATA_PLANE_PROFILES } from '@/lib/dataplanes';
import { registerDataPlaneAction, type DataPlaneActionState } from './actions';

const idle: DataPlaneActionState = { kind: 'idle' };

export function RegisterDataPlaneForm() {
  const [state, action, pending] = useActionState(registerDataPlaneAction, idle);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="primary" className="settings-action-button" onPress={() => setOpen(true)}>
        Register data plane
      </Button>
      <Modal.Backdrop isOpen={open} isDismissable variant="opaque" onOpenChange={setOpen}>
          <Modal.Container size="lg" scroll="inside">
            <Modal.Dialog aria-labelledby="register-data-plane-title">
              <Modal.Header>
                <div>
                  <span className="review-section-label">Infrastructure</span>
                  <Modal.Heading id="register-data-plane-title">Register a data plane</Modal.Heading>
                  <p>Register a deployment profile before routing new ingest to it.</p>
                </div>
                <Modal.CloseTrigger aria-label="Close dialog">Close</Modal.CloseTrigger>
              </Modal.Header>
              <Modal.Body>
                <form action={action} className="data-plane-dialog-form">
                  <TextField name="data_plane_id" isRequired>
                    <Label>ID</Label>
                    <Input placeholder="prod-us-east-1" maxLength={64} variant="secondary" />
                  </TextField>
                  <Select name="profile" defaultSelectedKey="local" variant="secondary">
                    <Label>Profile</Label>
                    <Select.Trigger>
                      <Select.Value />
                      <Select.Indicator />
                    </Select.Trigger>
                    <Select.Popover>
                      <ListBox>
                        {DATA_PLANE_PROFILES.map((profile) => (
                          <ListBox.Item key={profile.value} id={profile.value} textValue={profile.label}>
                            {profile.label}
                            <ListBox.ItemIndicator />
                          </ListBox.Item>
                        ))}
                      </ListBox>
                    </Select.Popover>
                  </Select>
                  <TextField name="region">
                    <Label>Region</Label>
                    <Input placeholder="us-east-1" maxLength={64} variant="secondary" />
                  </TextField>
                  <TextField name="ingest_endpoint">
                    <Label>Ingest endpoint</Label>
                    <Input placeholder="https://ingest.example.com" maxLength={512} variant="secondary" />
                  </TextField>
                  <TextField name="contract_version" defaultValue="bindle.data.v1" isRequired>
                    <Label>Contract</Label>
                    <Input maxLength={64} variant="secondary" />
                  </TextField>
                  <TextField name="retention_days" defaultValue="30" isRequired>
                    <Label>Retention (days)</Label>
                    <Input type="number" min={1} max={3650} variant="secondary" />
                  </TextField>
                  <div className="data-plane-dialog-actions">
                    <Button type="button" variant="secondary" onPress={() => setOpen(false)}>Cancel</Button>
                    <Button type="submit" variant="primary" isDisabled={pending}>
                      {pending ? 'Registering…' : 'Register data plane'}
                    </Button>
                  </div>
                  {state.kind === 'saved' ? <div className="notice notice-ok" role="status">Data plane registered.</div> : null}
                  {state.kind === 'error' ? <div className="notice notice-error" role="alert">{state.message}</div> : null}
                </form>
              </Modal.Body>
            </Modal.Dialog>
          </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}
