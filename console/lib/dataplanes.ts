export type DataPlaneProfile = 'local' | 'aws_single_account' | 'aws_dedicated' | 'self_hosted';
export type DataPlaneHealthState = 'healthy' | 'degraded' | 'unavailable' | 'unknown';

export interface DataPlaneHealth {
  schema: string;
  data_plane_id: string;
  profile: DataPlaneProfile;
  state: DataPlaneHealthState;
  checked_at: string;
  last_accepted_at?: string;
  queue_lag_seconds?: number;
  contract_version: string;
  failure_class?: string;
}

export interface DataPlane {
  data_plane_id: string;
  schema: string;
  profile: DataPlaneProfile;
  region?: string;
  ingest_endpoint?: string;
  retention_days: number;
  registered_at: string;
  contract_version: string;
  health: DataPlaneHealth;
  created_by?: string;
  created_at: string;
  updated_at: string;
  assigned: boolean;
}

export const DATA_PLANE_PROFILES: { value: DataPlaneProfile; label: string; hint: string }[] = [
  { value: 'local', label: 'Local', hint: 'Direct local stack' },
  { value: 'aws_single_account', label: 'AWS · shared account', hint: 'Single-account deployment' },
  { value: 'aws_dedicated', label: 'AWS · dedicated', hint: 'Dedicated customer data plane' },
  { value: 'self_hosted', label: 'Self-hosted', hint: 'Customer-operated deployment' },
];

export function profileLabel(profile: DataPlaneProfile): string {
  return DATA_PLANE_PROFILES.find((p) => p.value === profile)?.label ?? profile;
}
