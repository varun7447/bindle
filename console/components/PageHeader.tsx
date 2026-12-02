import type { ReactNode } from 'react';

export function PageHeader({
  icon,
  eyebrow,
  title,
  description,
  breadcrumb,
  meta,
  actions,
  className,
}: {
  icon: ReactNode;
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  breadcrumb?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={`app-page-head ${className ?? ''}`.trim()}>
      <div className="app-page-head-main">
        {breadcrumb ? <div className="crumbs app-page-head-breadcrumbs">{breadcrumb}</div> : null}
        {eyebrow ? <div className="app-page-head-eyebrow">{eyebrow}</div> : null}
        <h1 className="title">
          <span className="title-icon" aria-hidden="true">
            {icon}
          </span>
          {title}
        </h1>
        {description ? <div className="sub app-page-head-description">{description}</div> : null}
      </div>
      {meta || actions ? (
        <div className="app-page-head-actions">
          {meta ? <div className="app-page-head-meta">{meta}</div> : null}
          {actions ? <div className="app-page-head-buttons">{actions}</div> : null}
        </div>
      ) : null}
    </header>
  );
}
