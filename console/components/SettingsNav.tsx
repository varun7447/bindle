'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CheckCircleIcon, CoinIcon, DataPlaneIcon, KeyIcon, PlugIcon, ShieldIcon, SlidersIcon } from './Icons';

const TABS = [
  { href: '/settings/connect', label: 'Connect an agent', icon: PlugIcon },
  { href: '/settings/keys', label: 'Ingest keys', icon: KeyIcon },
  { href: '/settings/sdk', label: 'SDK settings', icon: SlidersIcon },
  { href: '/settings/limits', label: 'Agent limits', icon: ShieldIcon },
  { href: '/settings/prices', label: 'Model prices', icon: CoinIcon },
  { href: '/settings/data-planes', label: 'Data planes', icon: DataPlaneIcon },
];

// Tabs for features that are off by default (operator-set flags).
const FLAGGED_TABS = [{ href: '/settings/outcomes', label: 'Outcomes', icon: CheckCircleIcon, feature: 'outcome_grading' }];

export function SettingsNav({ features = [] }: { features?: string[] }) {
  const path = usePathname();
  const governance = FLAGGED_TABS.filter((t) => features.includes(t.feature));
  return (
    <nav className="settings-nav" aria-label="Settings">
      <div className="settings-nav-title">Configuration</div>
      <div className="settings-nav-group">
        {TABS.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} aria-current={path.startsWith(href) ? 'page' : undefined}>
            <span className="settings-nav-icon"><Icon /></span>
            <span>{label}</span>
          </Link>
        ))}
      </div>
      {governance.length ? (
        <>
          <div className="settings-nav-title settings-nav-title-spaced">Governance</div>
          <div className="settings-nav-group">
            {governance.map(({ href, label, icon: Icon }) => (
              <Link key={href} href={href} aria-current={path.startsWith(href) ? 'page' : undefined}>
                <span className="settings-nav-icon"><Icon /></span>
                <span>{label}</span>
                <span className="settings-nav-badge">Beta</span>
              </Link>
            ))}
          </div>
        </>
      ) : null}
      <div className="settings-nav-note">
        <span className="settings-nav-note-dot" aria-hidden="true" />
        Changes are scoped to this workspace.
      </div>
    </nav>
  );
}
