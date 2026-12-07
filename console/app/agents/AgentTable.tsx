import { Table } from '@heroui/react';
import type { ReactNode } from 'react';

export function AgentTable({
  ariaLabel,
  children,
  className,
}: {
  ariaLabel: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Table variant="secondary" className={`console-table agent-table ${className ?? ''}`.trim()}>
      <Table.ScrollContainer>
        <Table.Content aria-label={ariaLabel}>{children}</Table.Content>
      </Table.ScrollContainer>
    </Table>
  );
}
