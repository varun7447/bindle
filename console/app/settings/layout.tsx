import { Card } from '@heroui/react';
import { SettingsNav } from '@/components/SettingsNav';
import { GearIcon } from '@/components/Icons';
import { settle } from '@/components/ui';
import { api } from '@/lib/api';

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const features = await settle(api.features());
  return (
    <>
      <div className="settings-page-head">
        <div>
          <div className="eyebrow">Workspace administration</div>
          <h1 className="title"><span className="title-icon" aria-hidden="true"><GearIcon /></span>Settings</h1>
          <div className="sub">Connect agents, manage ingest keys, and control what the SDK sends.</div>
        </div>
      </div>
      <div className="settings-layout">
        <Card className="settings-nav-card" variant="default">
          <SettingsNav features={features.ok ? features.data.features : []} />
        </Card>
        <div className="settings-content workspace-page">{children}</div>
      </div>
    </>
  );
}
