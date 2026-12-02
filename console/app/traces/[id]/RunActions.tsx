'use client';

import { useActionState, useEffect } from 'react';
import { ActionButton } from '@/components/DesignSystem';
import { buttonVariants } from '@heroui/styles';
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

  useEffect(() => {
    function closeMenusOutside(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;

      document.querySelectorAll<HTMLDetailsElement>('details.action-menu[open]').forEach((menu) => {
        if (!menu.contains(target)) menu.removeAttribute('open');
      });
    }

    function closeMenusOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      document.querySelectorAll<HTMLDetailsElement>('details.action-menu[open]').forEach((menu) => {
        menu.removeAttribute('open');
      });
    }

    document.addEventListener('pointerdown', closeMenusOutside);
    document.addEventListener('keydown', closeMenusOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeMenusOutside);
      document.removeEventListener('keydown', closeMenusOnEscape);
    };
  }, []);

  const at = state.kind === 'stopped' ? (state.at ?? stoppedAt) : stoppedAt;
  const stopped = state.kind === 'stopped' || Boolean(stoppedAt);
  const wait = Math.max(1, Math.round((state.kind === 'stopped' ? state.pollSeconds : pollSeconds) / 60));
  return (
    <span className="run-actions">
      <details className="action-menu">
        <summary className={`${buttonVariants({ variant: 'outline', size: 'sm' })} run-action-button`}>
          <MoreIcon />
          Actions
        </summary>
        <div className="action-menu-panel">
          <a
            className={`${buttonVariants({ variant: 'secondary', size: 'sm' })} run-action-button`}
            href={`/console-api/traces/${traceId}/cassette`}
            download={`run-${traceId}.cassette.json`}
            title="Download this run's input and every tool call's arguments and result, to re-run your agent with bindle.Cassette"
          >
            <DownloadIcon />
            Replay
          </a>
          {!stopped && canStop ? (
            <form action={action} style={{ display: 'inline' }}>
              <input type="hidden" name="trace_id" value={traceId} />
              <ActionButton
                type="submit"
                variant="danger"
                size="sm"
                className="run-action-button"
                icon={<StopIcon />}
                isDisabled={pending}
                aria-label={`The agent stops at its next bindle.check_limits() call, within about ${wait} minute${wait === 1 ? '' : 's'}`}
              >
                {pending ? 'Stopping…' : 'Stop'}
              </ActionButton>
            </form>
          ) : null}
        </div>
      </details>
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
