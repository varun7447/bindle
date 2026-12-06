'use client';

import { Tabs } from '@heroui/react';
import { useRouter } from 'next/navigation';
import { ActivityIcon, ChartIcon, ChatIcon, CheckCircleIcon, LayersIcon, RunsIcon, SearchIcon, ShieldIcon, SparklesIcon } from './Icons';

export type PageTabIcon = 'activity' | 'chart' | 'chat' | 'check' | 'layers' | 'runs' | 'search' | 'shield' | 'sparkles';
export type PageTab = {
  href: string;
  label: string;
  detail?: string;
  icon: PageTabIcon;
};

const ICONS = {
  activity: ActivityIcon,
  chart: ChartIcon,
  chat: ChatIcon,
  check: CheckCircleIcon,
  layers: LayersIcon,
  runs: RunsIcon,
  search: SearchIcon,
  shield: ShieldIcon,
  sparkles: SparklesIcon,
} as const;

export function PageTabs({
  current,
  items,
  contextLabel,
  contextDetail,
  ariaLabel,
  className,
}: {
  current: string;
  items: readonly PageTab[];
  contextLabel: string;
  contextDetail: string;
  ariaLabel: string;
  className?: string;
}) {
  const router = useRouter();

  return (
    <Tabs
      className={`bindle-page-tabs ${className ?? ''}`.trim()}
      selectedKey={current}
      variant="secondary"
      orientation="horizontal"
      onSelectionChange={(key) => router.push(String(key))}
    >
      <div className="bindle-page-tabs-context">
        <span className="eyebrow">{contextLabel}</span>
        <span>{contextDetail}</span>
      </div>
      <Tabs.ListContainer>
        <Tabs.List aria-label={ariaLabel}>
          {items.map(({ href, label, detail, icon }) => {
            const Icon = ICONS[icon];
            return (
              <Tabs.Tab key={href} id={href} className="bindle-page-tab">
                <span className="bindle-page-tab-icon"><Icon /></span>
                <span className="bindle-page-tab-copy">
                  <b>{label}</b>
                  {detail ? <small>{detail}</small> : null}
                </span>
                <Tabs.Indicator />
              </Tabs.Tab>
            );
          })}
        </Tabs.List>
      </Tabs.ListContainer>
    </Tabs>
  );
}
