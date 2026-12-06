'use client';

import { useActionState, useEffect, useState, type ReactNode } from 'react';
import { Button, Checkbox, FieldError, Form, Input, Label, ListBox, Modal, Select, TextField } from '@heroui/react';
import { KINDS } from '@/lib/evals';
import { LayersIcon } from '@/components/Icons';
import { RouteButton } from '@/components/RouteButton';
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
  trigger,
  isOpen = true,
  onClose,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  trigger?: ReactNode;
  isOpen?: boolean;
  onClose?: () => void;
  children: ReactNode;
}) {
  const content = (
    <Modal.Backdrop
      isOpen={trigger ? undefined : isOpen}
      isDismissable={!trigger}
      variant="opaque"
    >
      <Modal.Container size="lg" scroll="inside">
        <Modal.Dialog aria-labelledby="quality-dialog-title">
          <Modal.Header className="quality-dialog-header">
            <span className="review-section-label">{eyebrow}</span>
            <Modal.Heading id="quality-dialog-title">{title}</Modal.Heading>
            <p className="quality-dialog-description">{description}</p>
            {trigger ? (
              <Button slot="close" variant="tertiary" size="sm" className="quality-action-button" aria-label="Close dialog">
                Close
              </Button>
            ) : (
              <Button type="button" variant="tertiary" size="sm" className="quality-action-button" aria-label="Close dialog" onPress={() => onClose?.()}>
                Close
              </Button>
            )}
          </Modal.Header>
          <Modal.Body className="quality-dialog-content">
            <div className="quality-dialog-form">{children}</div>
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
  return trigger ? <Modal>{trigger}{content}</Modal> : content;
}

export function NewCheckForm({ agents }: { agents: string[] }) {
  const [state, action, pending] = useActionState(createScorerAction, idle);
  const [kind, setKind] = useState('contains');
  const k = KINDS[kind]!;
  return (
    <Form
      className="quality-check-form"
      render={(props) => <form {...props} data-form="new-check" />}
      validationBehavior="native"
      onSubmit={(event) => {
        event.preventDefault();
        action(new FormData(event.currentTarget));
      }}
    >
      <datalist id="eval-agents">
        {agents.map((a) => (
          <option key={a} value={a} />
        ))}
      </datalist>
      <TextField name="name" isRequired>
        <Label>Name</Label>
        <Input maxLength={80} placeholder="e.g. mentions the refund" variant="secondary" />
        <FieldError />
      </TextField>
      <Select name="kind" selectedKey={kind} onSelectionChange={(key) => setKind(String(key))} variant="secondary">
        <Label>Check</Label>
        <Select.Trigger>
          <Select.Value />
          <Select.Indicator />
        </Select.Trigger>
        <Select.Popover className="quality-select-popover">
          <ListBox>
            {Object.entries(KINDS).map(([v, info]) => (
              <ListBox.Item key={v} id={v} textValue={info.label}>
                {info.label}
                <ListBox.ItemIndicator />
              </ListBox.Item>
            ))}
          </ListBox>
        </Select.Popover>
      </Select>
      {k.input === 'text' || k.input === 'pattern' || k.input === 'tool' ? (
        <TextField name="value" isRequired>
          <Label>{k.input === 'tool' ? 'Tool' : k.input === 'pattern' ? 'Pattern (RE2)' : 'Text'}</Label>
          <Input maxLength={500} spellCheck={false} className={k.input === 'pattern' ? 'mono' : undefined} variant="secondary" />
          <FieldError />
        </TextField>
      ) : null}
      {k.input === 'number' ? (
        <TextField name="number" isRequired className="quality-number-field">
          <Label>Limit ({k.unit})</Label>
          <Input inputMode="decimal" variant="secondary" />
          <FieldError />
        </TextField>
      ) : null}
      {k.input === 'text' || k.input === 'pattern' ? (
        <Checkbox name="case_sensitive" variant="secondary">
          <Checkbox.Content>
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            Case-sensitive
          </Checkbox.Content>
        </Checkbox>
      ) : null}
      <TextField name="agent" className="quality-agent-field">
        <Label>Agent</Label>
        <Input list="eval-agents" placeholder="all agents" variant="secondary" />
      </TextField>
      <Button type="submit" variant="primary" className="quality-action-button" isDisabled={pending}>
        {pending ? 'Adding…' : 'Add check'}
      </Button>
      <Status state={state} />
    </Form>
  );
}

export function NewCheckDialog({
  agents,
  trigger,
}: {
  agents: string[];
  trigger: ReactNode;
}) {
  return (
    <QualityDialog
      eyebrow="New check"
      title="Define a quality rule"
      description="Create a deterministic rule that can grade preserved runs."
      trigger={trigger}
    >
      <NewCheckForm agents={agents} />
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
      <EditCheckForm scorer={scorer} agents={agents} />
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
      <TextField name="name" isRequired defaultValue={scorer.name}>
        <Label>Name</Label>
        <Input maxLength={80} variant="secondary" />
      </TextField>
      {k.input === 'text' || k.input === 'pattern' || k.input === 'tool' ? (
        <TextField name="value" isRequired defaultValue={scorer.value}>
          <Label>{k.input === 'tool' ? 'Tool' : k.input === 'pattern' ? 'Pattern (RE2)' : 'Text'}</Label>
          <Input maxLength={500} spellCheck={false} className={k.input === 'pattern' ? 'mono' : undefined} variant="secondary" />
        </TextField>
      ) : null}
      {k.input === 'number' ? (
        <TextField name="number" isRequired defaultValue={String(scorer.number)} className="quality-number-field">
          <Label>Limit ({k.unit})</Label>
          <Input inputMode="decimal" variant="secondary" />
        </TextField>
      ) : null}
      {k.input === 'text' || k.input === 'pattern' ? (
        <Checkbox name="case_sensitive" variant="primary" className="check-form-checkbox" defaultSelected={scorer.case_sensitive}>
          <Checkbox.Content>
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            Case-sensitive
          </Checkbox.Content>
        </Checkbox>
      ) : null}
      <TextField name="agent" defaultValue={scorer.agent} className="quality-agent-field">
        <Label>Agent</Label>
        <Input list={`edit-eval-agents-${scorer.id}`} placeholder="all agents" variant="secondary" />
      </TextField>
      <Checkbox name="enabled" variant="primary" className="check-form-checkbox" defaultSelected={scorer.enabled}>
        <Checkbox.Content>
          <Checkbox.Control>
            <Checkbox.Indicator />
          </Checkbox.Control>
          Enabled
        </Checkbox.Content>
      </Checkbox>
      <Button type="submit" name="op" value="update" variant="primary" className="quality-action-button" isDisabled={pending}>
        {pending ? 'Saving…' : 'Save changes'}
      </Button>
      <Status state={state} />
    </form>
  );
}

export function BulkCheckActions({
  ids,
  onClear,
  onEdit,
}: {
  ids: string[];
  onClear: () => void;
  onEdit?: () => void;
}) {
  const [state, action, pending] = useActionState(bulkScorerAction, idle);
  const completed = state.kind === 'done';

  useEffect(() => {
    if (completed) onClear();
  }, [completed, onClear]);

  return (
    <form action={action} className="check-bulk-actions">
      {ids.map((id) => <input key={id} type="hidden" name="id" value={id} />)}
      <span className="check-selection-count">{ids.length} selected</span>
      {onEdit ? (
        <Button type="button" variant="secondary" size="sm" className="quality-action-button" onPress={onEdit} isDisabled={pending}>
          Edit
        </Button>
      ) : null}
      <Button
        type="submit"
        name="op"
        value="delete"
        variant="danger-soft"
        size="sm"
        className="quality-action-button"
        isDisabled={pending}
        onClick={(event) => {
          if (!window.confirm(`Delete ${ids.length} selected checks?`)) event.preventDefault();
        }}
      >
        Delete
      </Button>
      {state.kind === 'error' ? <Status state={state} /> : null}
      <Button type="button" variant="tertiary" size="sm" className="quality-action-button" onPress={onClear} isDisabled={pending}>
        Clear
      </Button>
    </form>
  );
}

export function NewDatasetForm({ empty = false, placement = 'section' }: { empty?: boolean; placement?: 'section' | 'header' }) {
  const [state, action, pending] = useActionState(createDatasetAction, idle);
  const trigger = empty ? (
    <div className="quality-empty-action">
      <div>
        <span className="review-section-label">No datasets configured</span>
        <h3>Preserve evidence for repeatable evaluation.</h3>
        <p>Create a named collection, or start from a production failure.</p>
      </div>
      <Button type="button" variant="primary" className="quality-action-button">Create dataset</Button>
    </div>
  ) : placement === 'header' ? (
    <Button type="button" variant="primary" size="sm" className="quality-action-button">Create dataset</Button>
  ) : (
    <div className="quality-addbar">
      <div>
        <strong>Create another dataset</strong>
        <span className="sub">Keep a durable set of runs for checks and comparisons.</span>
      </div>
      <Button type="button" variant="secondary" className="quality-action-button">Create dataset</Button>
    </div>
  );
  return (
    <QualityDialog
      eyebrow="Preserved evidence"
      title="Create a dataset"
      description="Give the collection a name now; you can add runs from the dataset or from a failure later."
      trigger={trigger}
    >
      <form action={action} className="quality-dialog-form">
        <TextField name="name" isRequired>
          <Label>Name</Label>
          <Input maxLength={80} placeholder="e.g. refund regressions" variant="secondary" />
        </TextField>
        <TextField name="description">
          <Label>Description</Label>
          <Input maxLength={500} placeholder="Optional context for this collection" variant="secondary" />
        </TextField>
        <div className="quality-dialog-actions">
          <Button type="submit" variant="primary" className="quality-action-button" isDisabled={pending}>
            {pending ? 'Creating…' : 'Create dataset'}
          </Button>
        </div>
        <Status state={state} />
      </form>
    </QualityDialog>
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
          <Button type="button" variant="primary" onPress={() => setOpen(true)}>Add runs</Button>
        </div>
      ) : placement === 'header' || placement === 'button' ? (
        <Button type="button" size="sm" variant={placement === 'header' ? 'primary' : 'secondary'} onPress={() => setOpen(true)}>{buttonLabel}</Button>
      ) : (
        <div className="quality-addbar">
          <div>
            <strong>Add more runs</strong>
            <span className="sub">Bring another slice of production evidence into this dataset.</span>
          </div>
          <Button type="button" variant="secondary" onPress={() => setOpen(true)}>Add runs</Button>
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
              <Select name="agent" defaultSelectedKey="" variant="secondary">
                <Label>Agent</Label>
                <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
                <Select.Popover><ListBox>
                  <ListBox.Item id="" textValue="Any agent">Any agent<ListBox.ItemIndicator /></ListBox.Item>
                  {agents.map((a) => <ListBox.Item key={a} id={a} textValue={a}>{a}<ListBox.ItemIndicator /></ListBox.Item>)}
                </ListBox></Select.Popover>
              </Select>
              <Select name="status" defaultSelectedKey="" variant="secondary">
                <Label>Run outcome</Label>
                <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
                <Select.Popover><ListBox>
                  <ListBox.Item id="" textValue="All runs">All runs<ListBox.ItemIndicator /></ListBox.Item>
                  <ListBox.Item id="failed" textValue="Failed">Failed<ListBox.ItemIndicator /></ListBox.Item>
                  <ListBox.Item id="ok" textValue="Succeeded">Succeeded<ListBox.ItemIndicator /></ListBox.Item>
                </ListBox></Select.Popover>
              </Select>
              <Select name="range" defaultSelectedKey="7d" variant="secondary">
                <Label>Lookback</Label>
                <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
                <Select.Popover><ListBox>
                  <ListBox.Item id="24h" textValue="24 hours">24 hours<ListBox.ItemIndicator /></ListBox.Item>
                  <ListBox.Item id="7d" textValue="7 days">7 days<ListBox.ItemIndicator /></ListBox.Item>
                  <ListBox.Item id="30d" textValue="30 days">30 days<ListBox.ItemIndicator /></ListBox.Item>
                </ListBox></Select.Popover>
              </Select>
              <TextField name="limit" defaultValue="20" className="quality-number-field">
                <Label>Maximum runs</Label>
                <Input inputMode="numeric" variant="secondary" />
              </TextField>
            </div>
            <div className="quality-dialog-actions">
              <Button type="button" variant="secondary" onPress={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" variant="primary" isDisabled={pending}>
                {pending ? 'Adding…' : 'Add runs'}
              </Button>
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
      <Button type="submit" name="op" value="evaluate" variant="primary" isDisabled={pending}>
        {pending ? 'Running…' : 'Evaluate'}
      </Button>
      <RouteButton variant="secondary" size="sm" href={`/evals/experiments?dataset=${datasetId}`}>
        Compare
      </RouteButton>
      <RouteButton variant="secondary" size="sm" href={`/console-api/datasets/${datasetId}/export`}>
        Export JSONL
      </RouteButton>
      <Select className="dataset-status-select" name="status" defaultSelectedKey={status} aria-label="Dataset status" variant="secondary">
        <Label>Status</Label>
        <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
        <Select.Popover><ListBox>
          <ListBox.Item id="collecting" textValue="Collecting">Collecting<ListBox.ItemIndicator /></ListBox.Item>
          <ListBox.Item id="ready" textValue="Ready for evaluation">Ready for evaluation<ListBox.ItemIndicator /></ListBox.Item>
          <ListBox.Item id="baseline" textValue="Baseline">Baseline<ListBox.ItemIndicator /></ListBox.Item>
          <ListBox.Item id="archived" textValue="Archived">Archived<ListBox.ItemIndicator /></ListBox.Item>
        </ListBox></Select.Popover>
      </Select>
      <Button type="submit" name="op" value="set_status" variant="secondary" size="sm" isDisabled={pending}>
        Save status
      </Button>
      {canDelete ? (
        <Button type="submit" name="op" value="delete" variant="danger" size="sm" isDisabled={pending}>
          Delete dataset
        </Button>
      ) : null}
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
      <Button type="submit" name="op" value="remove" variant="secondary" size="sm" isDisabled={pending} aria-label="Remove from dataset">
        ✕
      </Button>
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
      <Select name="dataset_id" className="run-dataset-select" aria-label="Dataset" defaultSelectedKey={datasets[0]!.id} variant="secondary">
        <Label className="visually-hidden">Dataset</Label>
        <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
        <Select.Popover>
          <ListBox>
            {datasets.map((d) => (
              <ListBox.Item key={d.id} id={d.id} textValue={d.name}>
                {d.name}
                <ListBox.ItemIndicator />
              </ListBox.Item>
            ))}
          </ListBox>
        </Select.Popover>
      </Select>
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
      <Select name="dataset_id" aria-label="Dataset" defaultSelectedKey={datasets[0]!.id} variant="secondary">
        <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
        <Select.Popover><ListBox>
          {datasets.map((d) => <ListBox.Item key={d.id} id={d.id} textValue={d.name}>{d.name}<ListBox.ItemIndicator /></ListBox.Item>)}
        </ListBox></Select.Popover>
      </Select>
      <Button type="submit" variant="secondary" size="sm" isDisabled={pending}>
        Add all to dataset
      </Button>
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
              <Checkbox name="check" value={JSON.stringify(sg.scorer)} defaultSelected={!sg.exists} isDisabled={sg.exists} variant="secondary">
                <Checkbox.Content><Checkbox.Control><Checkbox.Indicator /></Checkbox.Control></Checkbox.Content>
              </Checkbox>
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
        <Select name="dataset_id" selectedKey={target} onSelectionChange={(key) => setTarget(String(key))} variant="secondary">
          <Label>Dataset</Label>
          <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
          <Select.Popover><ListBox>
            {datasets.map((d) => <ListBox.Item key={d.id} id={d.id} textValue={d.name}>{d.name}<ListBox.ItemIndicator /></ListBox.Item>)}
            <ListBox.Item id="new" textValue="New dataset…">New dataset…<ListBox.ItemIndicator /></ListBox.Item>
          </ListBox></Select.Popover>
        </Select>
        {target === 'new' ? (
          <TextField name="new_name" isRequired defaultValue={defaultName}>
            <Label>Name</Label>
            <Input maxLength={80} />
          </TextField>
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
