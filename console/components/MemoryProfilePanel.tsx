import Link from 'next/link';
import { Card, Table } from '@heroui/react';
import { fmtBytes } from '@/lib/context';
import { formatDuration } from '@/lib/format';
import type { MemoryProfile } from '@/lib/memory';

export function MemoryProfilePanel({ profile, traceId }: { profile: MemoryProfile; traceId: string }) {
  return (
    <Card className="memory-profile-panel" variant="default" aria-labelledby="memory-profile-heading">
      <div className="memory-profile-heading">
        <div>
          <div className="sub">Retrieval evidence</div>
          <h2 id="memory-profile-heading">Memory and retrieval</h2>
        </div>
      </div>
      <p className="memory-profile-summary">
        {profile.retrievals.length} retrieval{profile.retrievals.length === 1 ? '' : 's'} returned {fmtBytes(profile.totalBytes)} in{' '}
        {formatDuration(profile.totalDurationMs)}.
      </p>
      <div className="memory-profile-stats" aria-label="Memory and retrieval summary">
        <span>
          Retrievals <b>{profile.retrievals.length}</b>
        </span>
        <span>
          Returned <b>{fmtBytes(profile.totalBytes)}</b>
        </span>
        <span>
          Failed <b>{profile.failures}</b>
        </span>
        <span>
          Redacted <b>{profile.redacted}</b>
        </span>
        {profile.largest ? (
          <span>
            Largest <b>{profile.largest.name} · {fmtBytes(profile.largest.outputBytes)}</b>
          </span>
        ) : null}
      </div>
      <Table variant="secondary">
        <Table.ScrollContainer>
          <Table.Content aria-label="Retrieval steps">
            <Table.Header>
              <Table.Column isRowHeader>Retrieval</Table.Column>
              <Table.Column>Status</Table.Column>
              <Table.Column className="text-right">Duration</Table.Column>
              <Table.Column className="text-right">Returned</Table.Column>
            </Table.Header>
            <Table.Body>
              {profile.retrievals.map((retrieval) => (
                <Table.Row key={retrieval.stepId}>
                  <Table.Cell>
                    <Link href={`/traces/${traceId}?step=${retrieval.stepId}`} scroll={false}>
                      {retrieval.name}
                    </Link>
                  </Table.Cell>
                  <Table.Cell>
                    <span className={`memory-status memory-status-${retrieval.status}`}>
                      {retrieval.status === 'failure' ? 'Failed' : 'Completed'}
                    </span>
                  </Table.Cell>
                  <Table.Cell className="text-right">{formatDuration(retrieval.durationMs)}</Table.Cell>
                  <Table.Cell className="text-right">{fmtBytes(retrieval.outputBytes)}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Content>
        </Table.ScrollContainer>
      </Table>
    </Card>
  );
}
