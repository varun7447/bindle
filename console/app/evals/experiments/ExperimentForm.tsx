'use client';

import { useActionState, useState } from 'react';
import { Button } from '@heroui/react';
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
              <label>
                Baseline
                <select name="baseline_version" required defaultValue="">
                  <option value="">Choose version</option>
                  {versions.map((version) => <option key={version} value={version}>{version || 'unversioned'}</option>)}
                </select>
              </label>
              <label>
                Candidate
                <select name="candidate_version" required defaultValue="">
                  <option value="">Choose version</option>
                  {versions.map((version) => <option key={version} value={version}>{version || 'unversioned'}</option>)}
                </select>
              </label>
              <label>
                Max pass-rate drop (%)
                <input name="max_pass_rate_drop" type="number" min="0" max="100" step="1" defaultValue="5" />
              </label>
              <label>
                Max cost increase (%)
                <input name="max_cost_increase" type="number" min="0" max="1000" step="1" defaultValue="10" />
              </label>
              <label>
                Max duration increase (%)
                <input name="max_duration_increase" type="number" min="0" max="1000" step="1" defaultValue="20" />
              </label>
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
