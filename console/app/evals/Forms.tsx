'use client';

import { useActionState, useEffect, useState, type ReactNode } from 'react';
import { Button, Modal } from '@heroui/react';
import { KINDS } from '@/lib/evals';
import { LayersIcon } from '@/components/Icons';
import type { Suggestion } from '@/lib/outcomes';
import {
  type EvalActionState,
  addProblemsAction,
  addRunAction,
  addRunsAction,
  addTracesAction,
  bulkScorerAction,
  createDatasetAction,
  createScorerAction,
  datasetAction,
  scorerAction,
  updateScorerAction,
} from './actions';

const idle: EvalActionState = { kind: 'idle' };

function Status({ state }: { state: EvalActionState }) {
  if (state.kind === 'idle') return null;
  return state.kind === 'error' ? (
    <span className="sub" role="alert" style={{ color: 'var(--critical-text)' }}>
      {state.message}
    </span>
  ) : (
    <span className="sub" role="status">
      <span aria-hidden="true" style={{ color: 'var(--good)' }}>✓</span> {state.message}
    </span>
  );
}

export function QualityDialog({
  eyebrow,
  title,
  description,
  onClose,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal.Backdrop isOpen isDismissable variant="opaque" onOpenChange={(open) => { if (!open) onClose(); }}>
      <Modal.Container size="lg" scroll="inside">
        <Modal.Dialog aria-labelledby="quality-dialog-title">
          <Modal.Header>
            <div>
              <span className="review-section-label">{eyebrow}</span>
              <Modal.Heading id="quality-dialog-title">{title}</Modal.Heading>
              <p>{description}</p>
            </div>
            <Modal.CloseTrigger aria-label="Close dialog">Close</Modal.CloseTrigger>
          </Modal.Header>
          <Modal.Body>{children}</Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

export function NewCheckForm({ agents }: { agents: string[] }) {
  const [state, action, pending] = useActionState(createScorerAction, idle);
  const [kind, setKind] = useState('contains');
  const k = KINDS[kind]!;
  return (
    <form action={action} className="eval-form">
      <datalist id="eval-agents">
        {agents.map((a) => (
          <option key={a} value={a} />
        ))}
      </datalist>
      <label>
        Name <input name="name" required maxLength={80} placeholder="e.g. mentions the refund" />
      </label>
      <label>
        Check{' '}
        <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
          {Object.entries(KINDS).map(([v, info]) => (
            <option key={v} value={v}>
              {info.label}
            </option>
          ))}
        </select>
      </label>
      {k.input === 'text' || k.input === 'pattern' || k.input === 'tool' ? (
        <label>
          {k.input === 'tool' ? 'Tool' : k.input === 'pattern' ? 'Pattern (RE2)' : 'Text'}{' '}
          <input name="value" required maxLength={500} spellCheck={false} className={k.input === 'pattern' ? 'mono' : undefined} />
        </label>
      ) : null}
      {k.input === 'number' ? (
        <label>
          Limit ({k.unit}) <input name="number" required inputMode="decimal" style={{ width: 100 }} />
        </label>
      ) : null}
      {k.input === 'text' || k.input === 'pattern' ? (
        <label className="inline">
          <input type="checkbox" name="case_sensitive" /> Case-sensitive
        </label>
      ) : null}
      <label>
        Agent <input name="agent" list="eval-agents" placeholder="all agents" style={{ width: 150 }} />
      </label>
      <Button type="submit" variant="primary" className="quality-action-button" isDisabled={pending}>
        {pending ? 'Adding…' : 'Add check'}
      </Button>
      <Status state={state} />
    </form>
  );
}

export function NewCheckDialog({ agents, onClose }: { agents: string[]; onClose: () => void }) {
  return (
    <QualityDialog
      eyebrow="New check"
      title="Define a quality rule"
      description="Create a deterministic rule that can grade preserved runs."
      onClose={onClose}
    >
      <div className="quality-dialog-form">
        <NewCheckForm agents={agents} />
      </div>
    </QualityDialog>
  );
}

export function EditCheckDialog({ scorer, agents, onClose }: { scorer: import('@/lib/evals').Scorer; agents: string[]; onClose: () => void }) {
  return (
    <QualityDialog
      eyebrow="Check configuration"
      title={`Edit ${scorer.name}`}
      description="Changes apply to future evaluations and do not rewrite existing results."
      onClose={onClose}
    >
      <div className="quality-dialog-form">
        <EditCheckForm scorer={scorer} agents={agents} />
      </div>
    </QualityDialog>
  );
}

export function EditCheckForm({ scorer, agents }: { scorer: import('@/lib/evals').Scorer; agents: string[] }) {
  const [state, action, pending] = useActionState(updateScorerAction, idle);
  const k = KINDS[scorer.kind]!;
  return (
    <form action={action} className="eval-form check-edit-form">
      <input type="hidden" name="id" value={scorer.id} />
      <input type="hidden" name="kind" value={scorer.kind} />
      <datalist id={`edit-eval-agents-${scorer.id}`}>
        {agents.map((a) => <option key={a} value={a} />)}
      </datalist>
      <label>
        Name <input name="name" required maxLength={80} defaultValue={scorer.name} />
      </label>
      {k.input === 'text' || k.input === 'pattern' || k.input === 'tool' ? (
        <label>
          {k.input === 'tool' ? 'Tool' : k.input === 'pattern' ? 'Pattern (RE2)' : 'Text'}{' '}
          <input name="value" required maxLength={500} defaultValue={scorer.value} spellCheck={false} className={k.input === 'pattern' ? 'mono' : undefined} />
        </label>
      ) : null}
      {k.input === 'number' ? (
        <label>
          Limit ({k.unit}) <input name="number" required inputMode="decimal" defaultValue={scorer.number} style={{ width: 100 }} />
        </label>
      ) : null}
      {k.input === 'text' || k.input === 'pattern' ? (
        <label className="inline">
          <input type="checkbox" name="case_sensitive" defaultChecked={scorer.case_sensitive} /> Case-sensitive
        </label>
      ) : null}
      <label>
        Agent <input name="agent" list={`edit-eval-agents-${scorer.id}`} defaultValue={scorer.agent} placeholder="all agents" style={{ width: 150 }} />
      </label>
      <label className="inline">
        <input type="checkbox" name="enabled" defaultChecked={scorer.enabled} /> Enabled
      </label>
      <Button type="submit" name="op" value="update" variant="primary" className="quality-action-button" isDisabled={pending}>
        {pending ? 'Saving…' : 'Save changes'}
      </Button>
      <Button
        type="submit"
        name="op"
        value="delete"
        variant="danger"
        className="quality-action-button"
        isDisabled={pending}
        onClick={(event) => {
          if (!window.confirm(`Delete “${scorer.name}”?`)) event.preventDefault();
        }}
      >
        Delete check
      </Button>
      <Status state={state} />
    </form>
  );
}

export function CheckButtons({
  id,
  enabled,
  canEdit,
  onEdit,
}: {
  id: string;
  enabled: boolean;
  canEdit: boolean;
  onEdit?: () => void;
}) {
  const [state, action, pending] = useActionState(scorerAction, idle);
  if (!canEdit) return null;
  return (
    <form action={action} className="check-row-actions">
      <input type="hidden" name="id" value={id} />
      {onEdit ? (
        <Button type="button" variant="secondary" size="sm" onPress={onEdit}>
          Edit
        </Button>
      ) : null}
      <Button type="submit" name="op" value="toggle" variant="secondary" size="sm" isDisabled={pending}>
        {enabled ? 'Disable' : 'Enable'}
      </Button>
      <Button type="submit" name="op" value="delete" variant="danger-soft" size="sm" isDisabled={pending} aria-label="Delete check">
        Delete
      </Button>
      {state.kind === 'error' ? <Status state={state} /> : null}
    </form>
  );
}

export function BulkCheckActions({ ids, onClear }: { ids: string[]; onClear: () => void }) {
  const [state, action, pending] = useActionState(bulkScorerAction, idle);
  const completed = state.kind === 'done';

  useEffect(() => {
    if (completed) onClear();
  }, [completed, onClear]);

  return (
    <form action={action} className="check-bulk-actions">
      {ids.map((id) => <input key={id} type="hidden" name="id" value={id} />)}
      <span className="check-selection-count">{ids.length} selected</span>
      <Button type="submit" name="op" value="enable" variant="secondary" size="sm" isDisabled={pending}>
        Enable
      </Button>
      <Button type="submit" name="op" value="disable" variant="secondary" size="sm" isDisabled={pending}>
        Disable
      </Button>
      <Button
        type="submit"
        name="op"
        value="delete"
        variant="danger-soft"
        size="sm"
        isDisabled={pending}
        onClick={(event) => {
          if (!window.confirm(`Delete ${ids.length} selected checks?`)) event.preventDefault();
        }}
      >
        Delete
      </Button>
      {state.kind === 'error' ? <Status state={state} /> : null}
      <Button type="button" variant="tertiary" size="sm" onPress={onClear} isDisabled={pending}>
        Clear
      </Button>
    </form>
  );
}

export function NewDatasetForm({ empty = false, placement = 'section' }: { empty?: boolean; placement?: 'section' | 'header' }) {
  const [state, action, pending] = useActionState(createDatasetAction, idle);
  const [open, setOpen] = useState(false);
  return (
    <>
      {empty ? (
        <div className="quality-empty-action">
          <div>
            <span className="review-section-label">No datasets configured</span>
            <h3>Preserve evidence for repeatable evaluation.</h3>
            <p>Create a named collection, or start from a production failure.</p>
          </div>
          <Button type="button" variant="primary" className="quality-action-button" onPress={() => setOpen(true)}>Create dataset</Button>
        </div>
      ) : placement === 'header' ? (
        <Button type="button" variant="primary" size="sm" className="quality-action-button" onPress={() => setOpen(true)}>Create dataset</Button>
      ) : (
        <div className="quality-addbar">
          <div>
            <strong>Create another dataset</strong>
            <span className="sub">Keep a durable set of runs for checks and comparisons.</span>
          </div>
          <Button type="button" variant="secondary" className="quality-action-button" onPress={() => setOpen(true)}>Create dataset</Button>
        </div>
      )}
      {open ? (
        <QualityDialog
          eyebrow="Preserved evidence"
          title="Create a dataset"
          description="Give the collection a name now; you can add runs from the dataset or from a failure later."
          onClose={() => setOpen(false)}
        >
          <form action={action} className="quality-dialog-form">
            <label>
              Name <input name="name" required maxLength={80} placeholder="e.g. refund regressions" />
            </label>
            <label>
              Description <input name="description" maxLength={500} placeholder="Optional context for this collection" />
            </label>
            <div className="quality-dialog-actions">
              <Button type="button" variant="secondary" className="quality-action-button" onPress={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" variant="primary" className="quality-action-button" isDisabled={pending}>
                {pending ? 'Creating…' : 'Create dataset'}
              </Button>
            </div>
            <Status state={state} />
          </form>
        </QualityDialog>
      ) : null}
    </>
  );
}

export function AddRunsForm({
  datasetId,
  agents,
  empty = false,
  placement = 'section',
  buttonLabel = 'Add runs',
}: {
  datasetId: string;
  agents: string[];
  empty?: boolean;
  placement?: 'section' | 'header' | 'button';
  buttonLabel?: string;
}) {
  const [state, action, pending] = useActionState(addRunsAction, idle);
  const [open, setOpen] = useState(false);
  return (
    <>
      {empty ? (
        <div className="quality-empty-action">
          <div>
            <span className="review-section-label">Dataset is empty</span>
            <h3>Add preserved runs to make this evidence useful.</h3>
            <p>Filter recent runs by agent and outcome, then keep the cases you want to re-check.</p>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>Add runs</button>
        </div>
      ) : placement === 'header' || placement === 'button' ? (
        <button type="button" className={`btn ${placement === 'header' ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}`} onClick={() => setOpen(true)}>{buttonLabel}</button>
      ) : (
        <div className="quality-addbar">
          <div>
            <strong>Add more runs</strong>
            <span className="sub">Bring another slice of production evidence into this dataset.</span>
          </div>
          <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)}>Add runs</button>
        </div>
      )}
      {open ? (
        <QualityDialog
          eyebrow="Dataset evidence"
          title={buttonLabel === 'Add another version' ? 'Add another version' : 'Add runs'}
          description={buttonLabel === 'Add another version' ? 'Preserve runs from a different agent version so the release comparison has a second candidate.' : 'Choose the slice of recent runs to preserve in this dataset.'}
          onClose={() => setOpen(false)}
        >
          <form action={action} className="quality-dialog-form">
            <input type="hidden" name="dataset_id" value={datasetId} />
            <div className="quality-dialog-grid">
              <label>
                Agent
                <select name="agent" defaultValue="">
                  <option value="">Any agent</option>
                  {agents.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
              </label>
              <label>
                Run outcome
                <select name="status" defaultValue="">
                  <option value="">All runs</option>
                  <option value="failed">Failed</option>
                  <option value="ok">Succeeded</option>
                </select>
              </label>
              <label>
                Lookback
                <select name="range" defaultValue="7d">
                  <option value="24h">24 hours</option>
                  <option value="7d">7 days</option>
                  <option value="30d">30 days</option>
                </select>
              </label>
              <label>
                Maximum runs
                <input name="limit" inputMode="numeric" defaultValue="20" />
              </label>
            </div>
            <div className="quality-dialog-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={pending}>
                {pending ? 'Adding…' : 'Add runs'}
              </button>
            </div>
            <Status state={state} />
          </form>
        </QualityDialog>
      ) : null}
    </>
  );
}

export function DatasetButtons({ datasetId, status, canDelete }: { datasetId: string; status: string; canDelete: boolean }) {
  const [state, action, pending] = useActionState(datasetAction, idle);
  return (
    <form action={action} className="dataset-actions">
      <input type="hidden" name="dataset_id" value={datasetId} />
      <button type="submit" name="op" value="evaluate" className="btn btn-primary" disabled={pending}>
        {pending ? 'Running…' : 'Evaluate'}
      </button>
      <a className="btn btn-secondary btn-sm" href={`/evals/experiments?dataset=${datasetId}`}>
        Compare
      </a>
      <details className="action-menu">
        <summary className="btn btn-sm">More actions</summary>
        <div className="action-menu-panel">
          <a className="btn btn-sm" href={`/console-api/datasets/${datasetId}/export`}>
            Export JSONL
          </a>
          <label className="sub action-menu-field">
            Status
            <select name="status" defaultValue={status} aria-label="Dataset status">
              <option value="collecting">Collecting</option>
              <option value="ready">Ready for evaluation</option>
              <option value="baseline">Baseline</option>
              <option value="archived">Archived</option>
            </select>
          </label>
          <button type="submit" name="op" value="set_status" className="btn btn-sm btn-secondary" disabled={pending}>
            Save status
          </button>
          {canDelete ? (
            <button type="submit" name="op" value="delete" className="btn btn-sm btn-danger" disabled={pending}>
              Delete dataset
            </button>
          ) : null}
        </div>
      </details>
      <Status state={state} />
    </form>
  );
}

export function RemoveItemButton({ datasetId, traceId }: { datasetId: string; traceId: string }) {
  const [state, action, pending] = useActionState(datasetAction, idle);
  return (
    <form action={action}>
      <input type="hidden" name="dataset_id" value={datasetId} />
      <input type="hidden" name="trace_id" value={traceId} />
      <button type="submit" name="op" value="remove" className="btn btn-sm" disabled={pending} aria-label="Remove from dataset">
        ✕
      </button>
      {state.kind === 'error' ? <Status state={state} /> : null}
    </form>
  );
}

export function AddToDataset({ traceId, datasets }: { traceId: string; datasets: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(addRunAction, idle);
  if (datasets.length === 0) return null;
  return (
    <form action={action} className="run-dataset-action">
      <input type="hidden" name="trace_id" value={traceId} />
      <select name="dataset_id" aria-label="Dataset" defaultValue={datasets[0]!.id}>
        {datasets.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
      <Button type="submit" size="sm" variant="secondary" className="run-action-button" isDisabled={pending}>
        <LayersIcon />
        {pending ? 'Adding…' : 'Add'}
      </Button>
      <Status state={state} />
    </form>
  );
}

export function AddTracesToDataset({ traceIds, datasets }: { traceIds: string[]; datasets: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(addTracesAction, idle);
  if (datasets.length === 0) return null;
  return (
    <form action={action} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
      <input type="hidden" name="trace_ids" value={JSON.stringify(traceIds)} />
      <select name="dataset_id" aria-label="Dataset" defaultValue={datasets[0]!.id}>
        {datasets.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
      <button type="submit" className="btn btn-sm" disabled={pending}>
        Add all to dataset
      </button>
      <Status state={state} />
    </form>
  );
}

/** Problem runs -> dataset, with the suggested checks to keep. */
export function FromProblemsForm({
  source,
  datasets,
  suggestions,
  defaultName,
}: {
  source: Record<string, string>;
  datasets: { id: string; name: string }[];
  suggestions: Suggestion[];
  defaultName: string;
}) {
  const [state, action, pending] = useActionState(addProblemsAction, idle);
  const [target, setTarget] = useState(datasets.length ? datasets[0]!.id : 'new');
  const newSuggestions = suggestions.filter((suggestion) => !suggestion.exists);
  const bestCoverage = suggestions.reduce((best, suggestion) => Math.max(best, suggestion.graded ? suggestion.catches / suggestion.graded : 0), 0);
  return (
    <form action={action} className="stack">
      {Object.entries(source).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="sub" style={{ marginBottom: 6 }}>
          Candidate checks
        </legend>
        <div className="problem-candidate-summary" aria-label="Candidate check impact">
          <div>
            <strong>{newSuggestions.length}</strong>
            <span>new checks to review</span>
          </div>
          <div>
            <strong>{suggestions.length ? `${Math.round(bestCoverage * 100)}%` : '—'}</strong>
            <span>best problem coverage</span>
          </div>
          <div>
            <strong>{suggestions.filter((suggestion) => suggestion.exists).length}</strong>
            <span>already configured</span>
          </div>
        </div>
        {suggestions.length === 0 ? (
          <div className="sub">No check would catch these runs yet: add the runs, then write a check (or send a judge score with bindle.score()).</div>
        ) : (
          suggestions.map((sg) => (
            <label key={sg.scorer.name} className="inline" style={{ alignItems: 'flex-start' }}>
              <input type="checkbox" name="check" value={JSON.stringify(sg.scorer)} defaultChecked={!sg.exists} disabled={sg.exists} />
              <span>
                <b>{sg.scorer.name}</b>
                {sg.exists ? <span className="badge" style={{ marginLeft: 6 }}>already saved</span> : null}
                <div className="sub">
                  Fails {sg.catches} of {sg.graded} of these runs · {sg.reason}
                  {sg.scorer.agent ? ` · ${sg.scorer.agent} only` : ''}
                </div>
              </span>
            </label>
          ))
        )}
      </fieldset>
      <div className="eval-form">
        <label>
          Dataset{' '}
          <select name="dataset_id" value={target} onChange={(e) => setTarget(e.target.value)}>
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
            <option value="new">New dataset…</option>
          </select>
        </label>
        {target === 'new' ? (
          <label>
            Name <input name="new_name" required maxLength={80} defaultValue={defaultName} />
          </label>
        ) : null}
        <Button type="submit" variant="primary" className="quality-action-button" isDisabled={pending}>
          <LayersIcon />
          {pending ? 'Adding…' : 'Preserve runs and checks'}
        </Button>
        <Status state={state} />
      </div>
    </form>
  );
}
