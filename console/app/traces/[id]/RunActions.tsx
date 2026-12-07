'use client';

import { useActionState, useRef } from 'react';
import { Button, Dropdown, Label } from '@heroui/react';
import { formatTime } from '@/lib/format';
import { DownloadIcon, MoreIcon, StopIcon } from '@/components/Icons';
import { stopRunAction, type StopState } from './actions';

/**
 * Stop run and Download for replay, on the run page. A stop reaches the
 * agent at its next bindle.check_limits() call after the SDK refreshes its
 * settings (about once a minute).
 */
export function RunActions({
  traceId,
  stoppedAt,
  pollSeconds,
  canStop,
}: {
  traceId: string;
  stoppedAt?: string;
  pollSeconds: number;
  canStop: boolean;
}) {
  const [state, action, pending] = useActionState<StopState, FormData>(stopRunAction, { kind: 'idle' });
  const stopFormRef = useRef<HTMLFormElement>(null);

  const at = state.kind === 'stopped' ? (state.at ?? stoppedAt) : stoppedAt;
  const stopped = state.kind === 'stopped' || Boolean(stoppedAt);
  const wait = Math.max(1, Math.round((state.kind === 'stopped' ? state.pollSeconds : pollSeconds) / 60));
  return (
    <span className="run-actions">
      <Dropdown className="run-action-dropdown">
        <Button variant="outline" size="sm" className="run-action-button">
          <MoreIcon />
          Actions
        </Button>
        <Dropdown.Popover className="run-action-popover">
          <Dropdown.Menu
            onAction={(key) => {
              if (key === 'stop') stopFormRef.current?.requestSubmit();
            }}
          >
            <Dropdown.Item
              id="replay"
              textValue="Replay"
              href={`/console-api/traces/${traceId}/cassette`}
              download={`run-${traceId}.cassette.json`}
            >
              <DownloadIcon />
              <Label>Replay</Label>
            </Dropdown.Item>
            {!stopped && canStop ? (
              <Dropdown.Item id="stop" textValue="Stop" variant="danger">
                <StopIcon />
                <Label>{pending ? 'Stopping…' : 'Stop'}</Label>
              </Dropdown.Item>
            ) : null}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      <form ref={stopFormRef} action={action} hidden>
        <input type="hidden" name="trace_id" value={traceId} />
        <button type="submit" aria-hidden="true" tabIndex={-1} />
      </form>
      {stopped ? (
        <span className="badge badge-warn" role="status" title={at ? `Stopped ${formatTime(at)}` : undefined}>
          Stop requested
        </span>
      ) : null}
      {stopped ? (
        <span className="sub">
          The agent stops at its next <code>check_limits()</code> call, within about {wait} minute{wait === 1 ? '' : 's'}.
        </span>
      ) : null}
      {state.kind === 'error' ? (
        <span className="sub" role="alert">
          {state.message}
        </span>
      ) : null}
    </span>
  );
}
