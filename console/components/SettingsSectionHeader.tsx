export function SettingsSectionHeader({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: React.ReactNode;
}) {
  return (
    <div className="settings-section-header">
      <span className="eyebrow">{eyebrow}</span>
      <h2>{title}</h2>
      <p className="sub">{description}</p>
    </div>
  );
}
