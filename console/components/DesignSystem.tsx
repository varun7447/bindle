import { Button, Card, Breadcrumbs } from '@heroui/react';
import type { ButtonProps } from '@heroui/react';
import type { ReactNode } from 'react';

type ActionButtonProps = Omit<ButtonProps, 'children'> & {
  icon?: ReactNode;
  children: ReactNode;
};

/**
 * Bindle's shared action contract.
 *
 * Keep the icon as a separate slot so every action gets the same optical
 * spacing and baseline alignment, regardless of the icon's source.
 */
export function ActionButton({ icon, children, className, ...props }: ActionButtonProps) {
  return (
    <Button {...props} className={`bindle-action ${className ?? ''}`.trim()}>
      {icon ? <span className="bindle-action-icon" aria-hidden="true">{icon}</span> : null}
      <span className="bindle-action-label">{children}</span>
    </Button>
  );
}

export type BindleBreadcrumbItem = {
  label: ReactNode;
  href?: string;
};

export function BindleBreadcrumbs({ items }: { items: BindleBreadcrumbItem[] }) {
  return (
    <Breadcrumbs className="bindle-breadcrumbs">
      {items.map((item, index) => (
        <Breadcrumbs.Item key={`${index}-${String(item.label)}`} href={item.href}>
          {item.label}
        </Breadcrumbs.Item>
      ))}
    </Breadcrumbs>
  );
}

export function FilterBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <Card className={`bindle-filter-bar ${className ?? ''}`.trim()} variant="default">
      <div className="bindle-filter-bar-content">{children}</div>
    </Card>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <Card className={`bindle-empty-state ${className ?? ''}`.trim()} variant="default">
      {icon ? <span className="bindle-empty-state-icon" aria-hidden="true">{icon}</span> : null}
      <div className="bindle-empty-state-copy">
        <h2>{title}</h2>
        {description ? <p className="sub">{description}</p> : null}
      </div>
      {action ? <div className="bindle-empty-state-action">{action}</div> : null}
    </Card>
  );
}

export function WorkflowCard({
  children,
  className,
  'aria-label': ariaLabel,
}: {
  children: ReactNode;
  className?: string;
  'aria-label'?: string;
}) {
  return (
    <Card
      className={`bindle-workflow-card ${className ?? ''}`.trim()}
      variant="default"
      role="navigation"
      aria-label={ariaLabel}
    >
      {children}
    </Card>
  );
}
