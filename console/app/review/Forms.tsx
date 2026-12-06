'use client';

import { useActionState } from 'react';
import { Button, Input, Label, ListBox, Radio, RadioGroup, Select, TextArea, TextField } from '@heroui/react';
import type { ReviewActionState } from './actions';
import { decideReviewAction, promoteReviewAction } from './actions';

const idle: ReviewActionState = { kind: 'idle' };

export function ReviewForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(decideReviewAction, idle);
  return (
    <form action={action} className="review-form">
      <input type="hidden" name="id" value={id} />
      <fieldset>
        <RadioGroup name="decision" defaultValue="accepted" variant="secondary" aria-label="Make a decision">
          <Label>Make a decision</Label>
          <Radio value="accepted" className="review-decision-option review-decision-accepted">
            <Radio.Content>
              <Radio.Control><Radio.Indicator /></Radio.Control>
              <span><b>Accept</b><small>Real problem worth preserving</small></span>
            </Radio.Content>
          </Radio>
          <Radio value="rejected" className="review-decision-option review-decision-rejected">
            <Radio.Content>
              <Radio.Control><Radio.Indicator /></Radio.Control>
              <span><b>Reject</b><small>False positive or expected behavior</small></span>
            </Radio.Content>
          </Radio>
          <Radio value="uncertain" className="review-decision-option review-decision-uncertain">
            <Radio.Content>
              <Radio.Control><Radio.Indicator /></Radio.Control>
              <span><b>Uncertain</b><small>Needs more evidence</small></span>
            </Radio.Content>
          </Radio>
        </RadioGroup>
      </fieldset>
      <div className="review-form-fields">
        <TextField name="label" maxLength={120} variant="secondary">
          <Label>Short label</Label>
          <Input placeholder="e.g. refund tool timed out" />
        </TextField>
        <Select name="outcome_success" defaultSelectedKey="none" variant="secondary">
          <Label>Business outcome</Label>
          <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
          <Select.Popover>
            <ListBox>
              <ListBox.Item id="none" textValue="Not adjudicated">Not adjudicated<ListBox.ItemIndicator /></ListBox.Item>
              <ListBox.Item id="true" textValue="Successful">Successful<ListBox.ItemIndicator /></ListBox.Item>
              <ListBox.Item id="false" textValue="Not successful">Not successful<ListBox.ItemIndicator /></ListBox.Item>
            </ListBox>
          </Select.Popover>
        </Select>
      </div>
      <TextField name="comment" maxLength={1000} variant="secondary">
        <Label>Reviewer note</Label>
        <TextArea rows={3} placeholder="What did the evidence show?" />
      </TextField>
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
      <Select name="dataset_id" defaultSelectedKey={datasets[0]?.id} variant="secondary">
        <Label>Dataset</Label>
        <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
        <Select.Popover>
          <ListBox>
            {datasets.map((dataset) => (
              <ListBox.Item key={dataset.id} id={dataset.id} textValue={dataset.name}>
                {dataset.name}
                <ListBox.ItemIndicator />
              </ListBox.Item>
            ))}
          </ListBox>
        </Select.Popover>
      </Select>
      <Button type="submit" size="sm" variant="primary" className="review-action-button" isDisabled={pending}>{pending ? 'Adding…' : 'Add to dataset'}</Button>
      {state.kind === 'error' ? <span className="sub" role="alert" style={{ color: 'var(--critical-text)' }}>{state.message}</span> : null}
      {state.kind === 'done' ? <span className="sub" role="status">✓ {state.message}</span> : null}
    </form>
  );
}
