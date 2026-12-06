'use client';

import { useActionState, useState } from 'react';
import { Button, Input, Label, ListBox, Select, TextField } from '@heroui/react';
import { createExperimentAction, type EvalActionState } from '../actions';
import { QualityDialog } from '../Forms';

const idle: EvalActionState = { kind: 'idle' };

export function ExperimentForm({ datasetId, versions, placement = 'section' }: { datasetId: string; versions: string[]; placement?: 'section' | 'header' }) {
  const [state, action, pending] = useActionState(createExperimentAction, idle);
  const [open, setOpen] = useState(false);
  return (
    <>
      {placement === 'header' ? (
        <Button type="button" variant="primary" onPress={() => setOpen(true)}>Run experiment</Button>
      ) : (
        <div className="experiment-actionbar">
          <div>
            <strong>Ready to compare versions</strong>
            <span className="sub">Choose the baseline, candidate, and release tolerances when you are ready.</span>
          </div>
          <Button type="button" variant="primary" onPress={() => setOpen(true)}>Run experiment</Button>
        </div>
      )}
      {open ? (
        <QualityDialog
          eyebrow="Release comparison"
          title="Configure the experiment"
          description="Compare both versions on the same preserved evidence using explicit release tolerances."
          onClose={() => setOpen(false)}
        >
          <form action={action} className="quality-dialog-form">
            <input type="hidden" name="dataset_id" value={datasetId} />
            <div className="quality-dialog-grid">
              <Select name="baseline_version" isRequired variant="secondary">
                <Label>Baseline</Label>
                <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
                <Select.Popover><ListBox>
                  {versions.map((version) => <ListBox.Item key={version} id={version} textValue={version || 'unversioned'}>{version || 'unversioned'}<ListBox.ItemIndicator /></ListBox.Item>)}
                </ListBox></Select.Popover>
              </Select>
              <Select name="candidate_version" isRequired variant="secondary">
                <Label>Candidate</Label>
                <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
                <Select.Popover><ListBox>
                  {versions.map((version) => <ListBox.Item key={version} id={version} textValue={version || 'unversioned'}>{version || 'unversioned'}<ListBox.ItemIndicator /></ListBox.Item>)}
                </ListBox></Select.Popover>
              </Select>
              <TextField name="max_pass_rate_drop" defaultValue="5">
                <Label>Max pass-rate drop (%)</Label>
                <Input type="number" min="0" max="100" step="1" variant="secondary" />
              </TextField>
              <TextField name="max_cost_increase" defaultValue="10">
                <Label>Max cost increase (%)</Label>
                <Input type="number" min="0" max="1000" step="1" variant="secondary" />
              </TextField>
              <TextField name="max_duration_increase" defaultValue="20">
                <Label>Max duration increase (%)</Label>
                <Input type="number" min="0" max="1000" step="1" variant="secondary" />
              </TextField>
            </div>
            <div className="quality-dialog-actions">
              <Button type="button" variant="secondary" onPress={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" variant="primary" isDisabled={pending}>
                {pending ? 'Comparing…' : 'Run experiment'}
              </Button>
            </div>
            {state.kind === 'error' ? <span className="sub" role="alert" style={{ color: 'var(--critical-text)' }}>{state.message}</span> : null}
          </form>
        </QualityDialog>
      ) : null}
    </>
  );
}
