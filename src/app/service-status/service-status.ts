import { HttpErrorResponse } from '@angular/common/http';
import { LigerHealth, ServiceHealth } from '../models/models';
import { describeGrammar } from '../liger-workspace/grammar-store-ref';

export type ServiceId = 'liger' | 'gswb' | 'vampire' | 'storage' | 'lm' | 'stanza';

export interface ServiceDescription {
  id: ServiceId;
  name: string;
  role: string;
  /** Everything else works without it. */
  optional: boolean;
}

export const SERVICES: ServiceDescription[] = [
  { id: 'liger', name: 'LiGER', role: 'parsing with XLE, rewriting', optional: false },
  { id: 'gswb', name: 'GSWB', role: 'Glue derivations', optional: false },
  { id: 'vampire', name: 'Vampire', role: 'reasoning checks', optional: false },
  { id: 'storage', name: 'Storage', role: 'sessions and grammars', optional: false },
  { id: 'lm', name: 'LM', role: 'pronoun ranking', optional: true },
  { id: 'stanza', name: 'Stanza', role: 'parsing with UD', optional: true },
];

/** `outdated`: it answers, but is older than /health. `absent`: an optional service that does
 *  not answer, which is no failure. */
export type ServiceState = 'checking' | 'ok' | 'incomplete' | 'outdated' | 'down' | 'absent';

export const STATE_LABELS: Record<ServiceState, string> = {
  checking: 'checking…',
  ok: 'running',
  incomplete: 'something is missing',
  outdated: 'running, older version',
  down: 'not running',
  absent: 'not installed or not running',
};

export interface ServiceReport {
  state: ServiceState;
  version: string;
  message: string;
}

export const CHECKING: ServiceReport = { state: 'checking', version: '', message: '' };

export function reportOf(health: ServiceHealth | null | undefined): ServiceReport {
  // Before the common shape the services said "ok" or "running", without a version.
  if (!health?.version) {
    return { state: 'outdated', version: '', message: health?.message ?? 'It does not say its version; update and restart it.' };
  }
  return {
    state: health.status === 'ok' ? 'ok' : 'incomplete',
    version: health.version,
    message: health.message ?? '',
  };
}

/** A failed request: a service that could not be reached, or one that answered with an error. */
export function reportOfError(error: unknown, optional: boolean): ServiceReport {
  if (error instanceof HttpErrorResponse && error.status > 0) {
    if (error.status === 404) {
      return { state: 'outdated', version: '', message: 'It has no health check yet; update and restart it.' };
    }
    return typeof error.error?.status === 'string' && error.error.version
      ? { ...reportOf(error.error), state: 'incomplete' }
      : { state: 'incomplete', version: '', message: `It answered with an error (HTTP ${error.status}).` };
  }
  return { state: optional ? 'absent' : 'down', version: '', message: '' };
}

/** LiGER's loaded grammar, or why there is none; '' for a LiGER that does not say. */
export function grammarLine(health: LigerHealth): string {
  if (health.grammar === undefined) return '';
  const name = health.grammar ? describeGrammar(health.grammar) : 'none loaded';
  return health.grammarMessage ? `${name}. ${health.grammarMessage}` : name;
}
