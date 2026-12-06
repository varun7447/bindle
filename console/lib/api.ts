// Server-side client for bindle-api. Only import from Server Components and
// route handlers: the console calls the API from its own server, so the API
// needs no CORS and credentials never reach the browser.
//
// The console holds no credentials of its own and never chooses a tenant.
// It forwards the signed-in user's Cognito access token; bindle-api verifies
// it and resolves the tenant. Without Cognito configured (local dev), no
// token is sent and the API's dev bypass, if enabled, applies.

import { sessionToken } from './auth';
import type { ChannelTest } from './alerting';
import type { SecurityResponse } from './security';
import type { AgentPassportResponse, DriftResponse, MgmtKey, PassportPreflight, PassportVersion } from './passports';
import type { TopicsResponse } from './topics';
import type { GradingResponse, MatchedOutcomeSignal, OutcomeEndpoint, OutcomeEvent, OutcomeEventStatus, OutcomeSettings } from './grading';
import type { AgentLimit, LimitsResponse } from './limits';
import type { AWSPrice, ModelUsage, PriceOverride, PricesResponse } from './prices';
import type { ToolHealth, VersionStats, VersionToolUsage } from './agents';
import type { ReplayMatrixResponse, ReplayMatrixVariant, ReplayMessage, ReplayResponse } from './replay';
import type { AgentChecks, Dataset, DatasetItem, EpisodePack, EvalRun, EvaluatorCalibration, Experiment, ExperimentApproval, PolicyProfile, ReleasePolicy, ReleasePolicyEvaluation, ReleasePolicyException, ReviewQueueItem, ReviewStats, Scorer, StoredReleaseAttestation } from './evals';
import { type Economics, type ProblemSource, type SuggestionsResponse, problemParams } from './outcomes';
import type { Session, SessionDetail } from './sessions';
import type { SearchHit } from './search';
import type { TraceGraph, TraceLink } from './links';
import type { ExecutionLifecycleResponse } from './lifecycle';
import type { LessonsResponse, Reviewers, VaultNote, VaultResponse } from './learning';
import type { Proof, Release, Rollback, ShipSettings } from './shipping';
import type {
  APIKey,
  AlertsResponse,
  CreatedKey,
  Insights,
  Me,
  OverviewResponse,
  RunsResponse,
  StepResponse,
  TraceResponse,
} from './types';
import { isStepId, isTraceId } from './ids';
import type { SDKConfig } from './sdksettings';
import type { AlertChannel, AlertEvent, AlertRule, ChannelKind, RuleKind } from './alerting';
import type { LedgerEntry, LedgerResult } from './ledger';
import type { EvidenceMap, ProofDiff } from './evidence-map';
import type { DataPlane, DataPlaneHealth, DataPlaneProfile } from './dataplanes';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type Params = Record<string, string | undefined>;

export function apiBase(): string {
  return (process.env.BINDLE_API_URL ?? 'http://127.0.0.1:8080').replace(/\/+$/, '');
}

/** Builds an API URL. Undefined/empty params are dropped. */
export function buildUrl(base: string, path: string, params: Params = {}): string {
  const url = new URL(base + path);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') url.searchParams.set(k, v);
  }
  return url.toString();
}

export async function apiGet<T>(path: string, params: Params = {}, fetchImpl: typeof fetch = fetch, token?: string | null): Promise<T> {
  return apiRequest<T>('GET', buildUrl(apiBase(), path, params), undefined, fetchImpl, token);
}

export async function apiSend<T>(method: 'POST' | 'PUT' | 'DELETE', path: string, body: object | undefined, fetchImpl: typeof fetch = fetch, token?: string | null): Promise<T> {
  return apiRequest<T>(method, buildUrl(apiBase(), path), body, fetchImpl, token);
}

async function apiRequest<T>(method: string, url: string, body: object | undefined, fetchImpl: typeof fetch, token?: string | null): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body) headers['content-type'] = 'application/json';
  let res: Response;
  try {
    res = await fetchImpl(url, { method, cache: 'no-store', headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, 'unreachable', `Can't reach the Bindle API at ${apiBase()}`);
  }
  if (!res.ok) {
    let code = 'error';
    let message = `Bindle API returned HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: { code?: string; message?: string } };
      code = body.error?.code ?? code;
      message = body.error?.message ?? message;
    } catch {
      // non-JSON error body: keep the generic message
    }
    throw new ApiError(res.status, code, message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

const KEY_ID = /^key_[0-9a-f]{20}$/;
const MGMT_KEY_ID = /^mkey_[0-9a-f]{20}$/;

// Every call carries the current user's session token (if any).
const get = async <T>(path: string, params: Params = {}) => apiGet<T>(path, params, fetch, await sessionToken());
const post = async <T>(path: string, body: object) => apiSend<T>('POST', path, body, fetch, await sessionToken());
const put = async <T>(path: string, body: object) => apiSend<T>('PUT', path, body, fetch, await sessionToken());
const del = async (path: string) => apiSend<void>('DELETE', path, undefined, fetch, await sessionToken());

/** Whether a run was stopped from the console (GET/POST /api/traces/{id}/stop). */
export interface RunStop {
  stopped: boolean;
  stopped_at?: string;
  /** How often the SDK refreshes its settings, so how long a stop can take to arrive. */
  poll_seconds: number;
}

const RULE_ID = /^ar_[0-9a-f]{20}$/;
const SCORER_ID = /^sc_[0-9a-f]{20}$/;
const DATASET_ID = /^ds_[0-9a-f]{20}$/;
const EXPERIMENT_ID = /^ex_[0-9a-f]{20}$/;
const RELEASE_POLICY_ID = /^pol_[0-9a-f]{20}$/;
const PROOF_ID = /^proof_[0-9a-f]{20}$/;
const CHANNEL_ID = /^ch_[0-9a-f]{20}$/;
const CHANNEL_TEST_ID = /^ct_[0-9a-f]{20}$/;
const INCIDENT_ID = /^in_[0-9a-f]{20}$/;

const OUTCOME_ENDPOINT_ID = /^oep_[0-9a-f]{16}$/;
const DATA_PLANE_ID = /^[a-z][a-z0-9_-]{2,63}$/;

function checked(id: string, re: RegExp, what: string): string {
  if (!re.test(id)) throw new ApiError(400, 'bad_request', `Invalid ${what} ID`);
  return id;
}

function keyPath(id: string, action: 'rotate' | 'revoke'): string {
  if (!KEY_ID.test(id)) throw new ApiError(400, 'bad_request', 'Invalid key ID');
  return `/api/keys/${id}/${action}`;
}

export const api = {
  runs: (p: { from?: string; to?: string; status?: string; agent?: string; version?: string; environment?: string; limit?: string; cursor?: string }) =>
    get<RunsResponse>('/api/runs', p),
  trace: async (id: string) => {
    if (!isTraceId(id)) throw new ApiError(400, 'bad_request', 'Invalid trace ID');
    return get<TraceResponse>(`/api/traces/${id}`);
  },
  traceOutcomes: async (id: string) => {
    if (!isTraceId(id)) throw new ApiError(400, 'bad_request', 'Invalid trace ID');
    return get<{ trace_id: string; outcomes: MatchedOutcomeSignal[] }>(`/api/traces/${id}/outcomes`);
  },
  traceLinks: async (id: string) => {
    if (!isTraceId(id)) throw new ApiError(400, 'bad_request', 'Invalid trace ID');
    return get<{ links: TraceLink[] }>(`/api/traces/${id}/links`);
  },
  traceGraph: async (id: string) => {
    if (!isTraceId(id)) throw new ApiError(400, 'bad_request', 'Invalid trace ID');
    return get<TraceGraph>(`/api/traces/${id}/graph`);
  },
  traceLifecycle: async (id: string) => {
    if (!isTraceId(id)) throw new ApiError(400, 'bad_request', 'Invalid trace ID');
    return get<ExecutionLifecycleResponse>(`/api/traces/${id}/lifecycle`);
  },
  runStop: async (id: string) => {
    if (!isTraceId(id)) throw new ApiError(400, 'bad_request', 'Invalid trace ID');
    return get<RunStop>(`/api/traces/${id}/stop`);
  },
  stopRun: async (id: string) => {
    if (!isTraceId(id)) throw new ApiError(400, 'bad_request', 'Invalid trace ID');
    return post<RunStop>(`/api/traces/${id}/stop`, {});
  },
  step: async (traceId: string, stepId: string) => {
    if (!isTraceId(traceId) || !isStepId(stepId)) throw new ApiError(400, 'bad_request', 'Invalid step ID');
    return get<StepResponse>(`/api/traces/${traceId}/steps/${stepId}`);
  },
  overview: (window: string) => get<OverviewResponse>('/api/overview', { window }),
  alerts: (window: string) => get<AlertsResponse>('/api/alerts', { window }),
  insights: (window: string) => get<Insights>('/api/insights', { window }),
  me: () => get<Me>('/api/me'),
  keys: () => get<{ keys: APIKey[] }>('/api/keys'),
  createKey: (name: string) => post<CreatedKey>('/api/keys', { name }),
  rotateKey: async (id: string, graceHours: number) => post<CreatedKey>(keyPath(id, 'rotate'), { grace_hours: graceHours }),
  revokeKey: async (id: string) => post<void>(keyPath(id, 'revoke'), {}),
  config: () => get<SDKConfig>('/api/config'),
  saveConfig: (c: Omit<SDKConfig, 'updated_at' | 'poll_interval_seconds'>) => put<SDKConfig>('/api/config', c),
  limits: () => get<LimitsResponse>('/api/limits'),
  saveLimits: (version: number, limits: AgentLimit[]) => put<LimitsResponse>('/api/limits', { version, limits }),
  prices: () => get<PricesResponse>('/api/prices'),
  savePrices: (version: number, prices: PriceOverride[]) => put<PricesResponse>('/api/prices', { version, prices }),
  awsPrices: (region: string) => get<{ region: string; prices: AWSPrice[] }>('/api/prices/aws', { region }),
  dataPlanes: () => get<{ data_planes: DataPlane[] }>('/api/data-planes'),
  registerDataPlane: (body: {
    data_plane_id: string;
    profile: DataPlaneProfile;
    region?: string;
    ingest_endpoint?: string;
    retention_days?: number;
    contract_version: string;
    registered_at?: string;
  }) => post<DataPlane>('/api/data-planes', { schema: 'bindle.data-plane.v1', ...body }),
  updateDataPlaneHealth: (id: string, health: Omit<DataPlaneHealth, 'data_plane_id'>) =>
    put<DataPlane>(`/api/data-planes/${checked(id, DATA_PLANE_ID, 'data-plane')}/health`, health),
  assignDataPlane: (id: string) =>
    put<DataPlane>(`/api/data-planes/${checked(id, DATA_PLANE_ID, 'data-plane')}/assignment`, {}),
  models: (window: string) => get<{ window: string; models: ModelUsage[] }>('/api/models', { window }),
  tools: (window: string) => get<{ window: string; tools: ToolHealth[] }>('/api/tools', { window }),
  agentVersions: (agent: string, window: string) => get<{ window: string; agent: string; versions: VersionStats[] }>('/api/agents/versions', { agent, window }),
  features: () => get<{ features: string[] }>('/api/features'),
  // Passports and management keys (behind the passports flag).
  mgmtKeys: () => get<{ keys: MgmtKey[]; scopes: string[] }>('/api/mgmt-keys'),
  createMgmtKey: (name: string, scopes: string[]) => post<{ key: MgmtKey; secret: string }>('/api/mgmt-keys', { name, scopes }),
  revokeMgmtKey: async (id: string) => post<void>(`/api/mgmt-keys/${checked(id, MGMT_KEY_ID, 'key')}/revoke`, {}),
  passports: () => get<{ passports: PassportVersion[] }>('/api/passports'),
  agentPassport: (agent: string) => get<AgentPassportResponse>('/api/agents/passport', { agent }),
  passportDrift: (window: string) => get<DriftResponse>('/api/passport-drift', { window }),
  passportPreflight: (window: string, passport: object) =>
    post<{ ok: true; preflight: PassportPreflight } | { ok: false; error: string }>('/api/agents/passport/preflight', { window, passport }),
  ledger: (agent: string, days: number, beforeSeq?: number, limit = 25) =>
    get<{ agent: string; from: string; to: string; entries: LedgerEntry[]; next_before_seq?: number }>('/api/agents/ledger', {
      agent,
      days: String(days),
      ...(beforeSeq ? { before_seq: String(beforeSeq) } : {}),
      ...(limit ? { limit: String(limit) } : {}),
    }),
  ledgerVerify: (agent: string, days: number) => get<{ agent: string; result: LedgerResult }>('/api/agents/ledger/verify', { agent, days: String(days) }),
  toolUsage: (agent: string, window: string) => get<{ window: string; agent: string; versions: VersionToolUsage[] }>('/api/agents/tool-usage', { agent, window }),
  agentTopics: (agent: string, window: string) => get<TopicsResponse>('/api/agents/topics', { agent, window }),
  security: (window: string) => get<SecurityResponse>('/api/security', { window }),
  replay: async (traceId: string, stepId: string, body: { provider: string; model: string; api_key: string; messages: ReplayMessage[]; max_tokens: number }) => {
    if (!isTraceId(traceId) || !isStepId(stepId)) throw new ApiError(400, 'bad_request', 'Invalid step ID');
    return post<ReplayResponse>(`/api/traces/${traceId}/steps/${stepId}/replay`, body);
  },
  replayMatrix: async (traceId: string, stepId: string, body: { variants: ReplayMatrixVariant[]; use_recorded_tools?: boolean }) => {
    if (!isTraceId(traceId) || !isStepId(stepId)) throw new ApiError(400, 'bad_request', 'Invalid step ID');
    return post<ReplayMatrixResponse>(`/api/traces/${traceId}/steps/${stepId}/replay-matrix`, body);
  },
  scorers: () => get<{ scorers: Scorer[] }>('/api/scorers'),
  createScorer: (s: Omit<Scorer, 'id' | 'created_at'>) => post<Scorer>('/api/scorers', s),
  updateScorer: async (id: string, s: Omit<Scorer, 'id' | 'created_at' | 'kind'>) => put<Scorer>(`/api/scorers/${checked(id, SCORER_ID, 'check')}`, s),
  deleteScorer: async (id: string) => del(`/api/scorers/${checked(id, SCORER_ID, 'check')}`),
  releasePolicies: () => get<{ policies: ReleasePolicy[] }>('/api/release-policies'),
  createReleasePolicy: (body: Omit<ReleasePolicy, 'id' | 'created_at' | 'created_by'>) => post<{ policy: ReleasePolicy }>('/api/release-policies', body),
  releasePolicy: async (id: string) => get<{ policy: ReleasePolicy; exceptions: ReleasePolicyException[] }>(`/api/release-policies/${checked(id, RELEASE_POLICY_ID, 'release policy')}`),
  releasePolicyProfile: async (id: string) => get<PolicyProfile>(`/api/release-policies/${checked(id, RELEASE_POLICY_ID, 'release policy')}/profile`),
  addReleasePolicyException: async (id: string, body: { scope: string; reason: string; expires_at: string }) =>
    post<{ exception: ReleasePolicyException }>(`/api/release-policies/${checked(id, RELEASE_POLICY_ID, 'release policy')}/exceptions`, body),
  evaluateReleasePolicy: async (id: string, body: { proof_id: string; exception_id?: string }) =>
    post<ReleasePolicyEvaluation>(
      `/api/release-policies/${checked(id, RELEASE_POLICY_ID, 'release policy')}/evaluate`,
      body,
    ),
  datasets: () => get<{ datasets: Dataset[] }>('/api/datasets'),
  createDataset: (name: string, description: string) => post<Dataset>('/api/datasets', { name, description }),
  createDatasetFromIncident: (incidentId: string, name?: string) =>
    post<{ dataset: Dataset; incident_id: string; added: number; found: number }>('/api/datasets/from-incident', { incident_id: incidentId, ...(name ? { name } : {}) }),
  setDatasetStatus: (id: string, status: 'collecting' | 'ready' | 'baseline' | 'archived') =>
    put<Dataset>(`/api/datasets/${checked(id, DATASET_ID, 'dataset')}/status`, { status }),
  dataset: async (id: string) => get<{ dataset: Dataset; items: DatasetItem[] }>(`/api/datasets/${checked(id, DATASET_ID, 'dataset')}`),
  deleteDataset: async (id: string) => del(`/api/datasets/${checked(id, DATASET_ID, 'dataset')}`),
  addDatasetItems: async (id: string, traceIds: string[]) =>
    post<{ added: number; found: number; requested: number }>(`/api/datasets/${checked(id, DATASET_ID, 'dataset')}/items`, { trace_ids: traceIds }),
  removeDatasetItem: async (id: string, traceId: string) => {
    if (!isTraceId(traceId)) throw new ApiError(400, 'bad_request', 'Invalid trace ID');
    return del(`/api/datasets/${checked(id, DATASET_ID, 'dataset')}/items/${traceId}`);
  },
  evaluateDataset: async (id: string) => post<EvalRun>(`/api/datasets/${checked(id, DATASET_ID, 'dataset')}/evaluate`, {}),
  datasetEvals: async (id: string) => get<{ evals: EvalRun[] }>(`/api/datasets/${checked(id, DATASET_ID, 'dataset')}/evals`),
  evaluatorCalibration: async (id: string) => get<{ dataset_id: string; calibration: EvaluatorCalibration }>(`/api/datasets/${checked(id, DATASET_ID, 'dataset')}/evaluator-calibration`),
  evidenceMap: async (datasetId: string, filters: { agent?: string; version?: string; experiment?: string; revision?: string } = {}) =>
    get<EvidenceMap>('/api/evidence-map', { dataset_id: checked(datasetId, DATASET_ID, 'dataset'), ...filters }),
  proofDiff: async (left: string, right: string) =>
    get<ProofDiff>('/api/proofs/diff', {
      left: checked(left, PROOF_ID, 'proof'),
      right: checked(right, PROOF_ID, 'proof'),
    }),
  experiments: async (datasetId: string) => get<{ experiments: Experiment[] }>('/api/experiments', { dataset_id: checked(datasetId, DATASET_ID, 'dataset') }),
  createExperiment: (body: {
    dataset_id: string;
    baseline_version: string;
    candidate_version: string;
    max_pass_rate_drop?: number;
    max_cost_increase?: number;
    max_duration_increase?: number;
  }) => post<Experiment>('/api/experiments', body),
  experiment: async (id: string) => get<Experiment>(`/api/experiments/${checked(id, EXPERIMENT_ID, 'experiment')}`),
  experimentAttestation: async (id: string) => get<StoredReleaseAttestation>(`/api/experiments/${checked(id, EXPERIMENT_ID, 'experiment')}/attestation`),
  experimentEpisode: async (id: string) => get<EpisodePack>(`/api/experiments/${checked(id, EXPERIMENT_ID, 'experiment')}/episode/export`),
  approveExperiment: async (id: string, decision: 'approved' | 'blocked', comment: string) =>
    post<ExperimentApproval>(`/api/experiments/${checked(id, EXPERIMENT_ID, 'experiment')}/approval`, { decision, comment }),
  reviewQueue: (status: string = 'open', source: string = 'all') => get<{ window: string; source: string; cases: ReviewQueueItem[]; stats: ReviewStats }>('/api/review-queue', { status, source, limit: '50' }),
  reviewHistory: (id: string) => get<{ case_id: string; decisions: object[] }>(`/api/review-cases/${id}/history`),
  decideReviewCase: (id: string, body: { decision: 'accepted' | 'rejected' | 'uncertain'; label: string; comment: string; outcome_success?: boolean }) =>
    post<{ case: ReviewQueueItem['case']; decision: object }>(`/api/review-cases/${id}/decision`, body),
  promoteReviewCase: (id: string, datasetId: string) =>
    post<{ added: number; trace_id: string }>(`/api/review-cases/${id}/promote`, { dataset_id: checked(datasetId, DATASET_ID, 'dataset') }),
  agentChecks: (agent: string, window: string) => get<AgentChecks>('/api/agents/checks', { agent, window }),
  economics: (window: string) => get<{ window: string; agents: Economics[] }>('/api/economics', { window }),
  grading: (window: string, agent?: string) => get<GradingResponse>('/api/agents/grading', agent ? { window, agent } : { window }),
  outcomeSettings: () => get<OutcomeSettings>('/api/outcomes/settings'),
  putOutcomeSettings: (v: { reversal_outcomes: string[]; pending_hours: number }) => put<OutcomeSettings>('/api/outcomes/settings', v),
  outcomeEndpoints: () => get<{ endpoints: OutcomeEndpoint[] }>('/api/outcomes/endpoints'),
  createOutcomeEndpoint: (name: string) =>
    post<{ endpoint: OutcomeEndpoint; secret: string; path: string; signature_header: string }>('/api/outcomes/endpoints', { name }),
  revokeOutcomeEndpoint: (id: string) => post<{ revoked: boolean }>(`/api/outcomes/endpoints/${checked(id, OUTCOME_ENDPOINT_ID, 'endpoint')}/revoke`, {}),
  outcomeEvents: (status?: OutcomeEventStatus) => get<{ events: OutcomeEvent[] }>('/api/outcomes/events', status ? { status, limit: '100' } : { limit: '100' }),
  problemSuggestions: (src: ProblemSource) => get<SuggestionsResponse>('/api/problems/suggestions', problemParams(src)),
  addProblemItems: async (id: string, src: ProblemSource) =>
    post<{ added: number; found: number; source: string }>(`/api/datasets/${checked(id, DATASET_ID, 'dataset')}/items/from-problems`, problemParams(src)),
  search: (p: { q: string; window: string; agent?: string; status?: string }) =>
    get<{ window: string; q: string; hits: SearchHit[] }>('/api/search', {
      q: p.q,
      window: p.window,
      ...(p.agent ? { agent: p.agent } : {}),
      ...(p.status ? { status: p.status } : {}),
    }),
  sessions: (window: string, agent?: string) => get<{ window: string; sessions: Session[] }>('/api/sessions', { window, ...(agent ? { agent } : {}) }),
  session: (id: string) => get<SessionDetail>(`/api/sessions/${encodeURIComponent(id)}`),
  alertRules: () => get<{ rules: AlertRule[] }>('/api/alert-rules'),
  createAlertRule: (r: { kind: RuleKind; threshold: number; window_minutes: number; min_runs: number; enabled: boolean }) =>
    post<AlertRule>('/api/alert-rules', r),
  updateAlertRule: async (id: string, r: { threshold: number; window_minutes: number; min_runs: number; enabled: boolean }) =>
    put<AlertRule>(`/api/alert-rules/${checked(id, RULE_ID, 'rule')}`, r),
  alertChannels: () => get<{ channels: AlertChannel[] }>('/api/alert-channels'),
  createAlertChannel: (c: { kind: ChannelKind; name: string; target: string }) =>
    post<{ channel: AlertChannel; signing_secret?: string }>('/api/alert-channels', c),
  setAlertChannelEnabled: async (id: string, enabled: boolean) =>
    put<void>(`/api/alert-channels/${checked(id, CHANNEL_ID, 'channel')}/state`, { enabled }),
  deleteAlertChannel: async (id: string) => del(`/api/alert-channels/${checked(id, CHANNEL_ID, 'channel')}`),
  // Test deliveries run in the alerts worker: request one, then poll it.
  requestChannelTest: async (id: string) =>
    post<ChannelTest>(`/api/alert-channels/${checked(id, CHANNEL_ID, 'channel')}/test`, {}),
  channelTest: async (id: string, testId: string) =>
    get<ChannelTest>(`/api/alert-channels/${checked(id, CHANNEL_ID, 'channel')}/tests/${checked(testId, CHANNEL_TEST_ID, 'test')}`),
  alertEvents: (window: string, page = 1) =>
    get<{ window: string; events: AlertEvent[]; page: number; page_size: number; total: number }>('/api/alert-events', {
      window,
      page: String(page),
    }),
  alertIncidentAction: (id: string, action: 'acknowledge' | 'review' | 'fix' | 'close' | 'mute' | 'reopen', note?: string) =>
    post<{ id: string; status: string }>(`/api/alert-incidents/${checked(id, INCIDENT_ID, 'incident')}/actions`, { action, note }),
  // Learning loop (404 unless the workspace has the learning_loop feature).
  lessons: (agent?: string) => get<LessonsResponse>('/api/lessons', agent !== undefined ? { agent } : {}),
  vault: (agent: string) => get<VaultResponse>('/api/vault', { agent }),
  vaultNote: (agent: string, path: string) => get<VaultNote>('/api/vault/note', { agent, path }),
  saveVaultNote: (agent: string, path: string, content: string, base: string) =>
    put<VaultNote>('/api/vault/note', { agent, path, content, base_sha256: base }),
  vaultAction: (agent: string, path: string, action: 'approve' | 'retire' | 'restore', sha256: string) =>
    post<{ path: string; status: string; version: number }>('/api/vault/note/action', { agent, path, action, sha256 }),
  vaultReview: (agent: string, path: string, sha256: string) => post<{ path: string }>('/api/vault/note/review', { agent, path, sha256 }),
  securityReviewers: () => get<Reviewers>('/api/security-reviewers'),
  addSecurityReviewer: (email: string) => post<{ user_id: string }>('/api/security-reviewers', { email }),
  // Learning loop, phase 2: proofs, shipped releases, opt-in and kill switches.
  skillProofs: (agent: string, path: string) => get<{ proofs: Proof[] }>('/api/skills/proofs', { agent, path }),
  skillReleases: (agent: string, path?: string) =>
    get<{ releases: Release[]; settings: ShipSettings }>('/api/skills/releases', path ? { agent, path } : { agent }),
  skillRollbacks: (days = 7) => get<{ rollbacks: Rollback[] }>('/api/skills/rollbacks', { days: String(days) }),
  putShipSettings: (agent: string, ship: boolean, killAll: boolean) => put<ShipSettings>('/api/skills/settings', { agent, ship, kill_all: killAll }),
  killSkill: (agent: string, path: string, killed: boolean) => post<ShipSettings>('/api/skills/kill', { agent, path, killed }),
};
