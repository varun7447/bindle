export interface EvidenceQuery {
  search: string;
  range: '24h' | '7d' | '30d';
  failedOnly: boolean;
  agent?: string;
  explanation: string;
}

const rangeWords: Array<[EvidenceQuery['range'], RegExp]> = [
  ['24h', /\b(today|24 hours?|last day)\b/i],
  ['30d', /\b(30 days?|month)\b/i],
];

export function interpretEvidenceQuestion(input: string): EvidenceQuery {
  const original = input.trim().slice(0, 200);
  const range = rangeWords.find(([, pattern]) => pattern.test(original))?.[0] ?? '7d';
  const failedOnly = /\b(fail|failed|failure|error|timeout|broken|regression)\b/i.test(original);
  const agentMatch = original.match(/\bagent\s+["']?([A-Za-z0-9_.:/-]+)["']?/i);
  const agent = agentMatch?.[1];
  const search = original
    .replace(/\b(show|find|what|why|which|runs?|traces?|agents?|agent|in|the|last|today|24|hours?|days?|month|failed|failure|errors?|timeouts?|broken|regressions?)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  const explanation = [
    failedOnly ? 'failed steps only' : 'all matching evidence',
    range === '7d' ? 'last 7 days' : range === '24h' ? 'last 24 hours' : 'last 30 days',
    agent ? `agent ${agent}` : '',
    search ? `matching “${search}”` : 'with no text filter',
  ].filter(Boolean).join(' · ');
  return { search, range, failedOnly, ...(agent ? { agent } : {}), explanation };
}
