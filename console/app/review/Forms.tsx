'use client';

import { useActionState } from 'react';
import { Button } from '@heroui/react';
import type { ReviewActionState } from './actions';
import { decideReviewAction, promoteReviewAction } from './actions';

const idle: ReviewActionState = { kind: 'idle' };

export function ReviewForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(decideReviewAction, idle);
  return (
    <form action={action} className="review-form">
      <input type="hidden" name="id" value={id} />
      <fieldset>
        <legend>Make a decision</legend>
        <div className="review-decision-options">
          <label className="review-decision-option review-decision-accepted">
            <input type="radio" name="decision" value="accepted" defaultChecked />
            <span><b>Accept</b><small>Real problem worth preserving</small></span>
          </label>
          <label className="review-decision-option review-decision-rejected">
            <input type="radio" name="decision" value="rejected" />
            <span><b>Reject</b><small>False positive or expected behavior</small></span>
          </label>
          <label className="review-decision-option review-decision-uncertain">
            <input type="radio" name="decision" value="uncertain" />
            <span><b>Uncertain</b><small>Needs more evidence</small></span>
          </label>
        </div>
      </fieldset>
      <div className="review-form-fields">
        <label>Short label <input name="label" maxLength={120} placeholder="e.g. refund tool timed out" /></label>
        <label>Business outcome
          <select name="outcome_success" defaultValue="">
            <option value="">Not adjudicated</option>
            <option value="true">Successful</option>
            <option value="false">Not successful</option>
          </select>
        </label>
      </div>
      <label>Reviewer note <textarea name="comment" maxLength={1000} rows={3} placeholder="What did the evidence show?" /></label>
      <div className="review-form-footer">
        <span className="sub">This decision is preserved in the review history.</span>
        <Button type="submit" variant="primary" className="review-action-button" isDisabled={pending}>{pending ? 'Saving…' : 'Save decision'}</Button>
      </div>
      {state.kind === 'error' ? <span className="sub" role="alert" style={{ color: 'var(--critical-text)' }}>{state.message}</span> : null}
      {state.kind === 'done' ? <span className="sub" role="status">✓ {state.message}</span> : null}
    </form>
  );
}

export function PromoteForm({ id, datasets }: { id: string; datasets: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(promoteReviewAction, idle);
  return (
    <form action={action} className="review-promote-form">
      <input type="hidden" name="id" value={id} />
      <label>Dataset
        <select name="dataset_id" defaultValue={datasets[0]?.id}>
          {datasets.map((dataset) => <option key={dataset.id} value={dataset.id}>{dataset.name}</option>)}
        </select>
      </label>
      <Button type="submit" size="sm" variant="primary" className="review-action-button" isDisabled={pending}>{pending ? 'Adding…' : 'Add to dataset'}</Button>
      {state.kind === 'error' ? <span className="sub" role="alert" style={{ color: 'var(--critical-text)' }}>{state.message}</span> : null}
      {state.kind === 'done' ? <span className="sub" role="status">✓ {state.message}</span> : null}
    </form>
  );
}
