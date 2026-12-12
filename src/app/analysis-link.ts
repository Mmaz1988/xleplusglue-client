import { isUdPath, parseStoreRef } from './liger-workspace/grammar-store-ref';

/** A sentence for the analysis page to parse with a grammar of the store, in its address:
 *  /demo?sentence=...&grammar=store:... */
export interface AnalysisLink {
  sentence: string;
  grammar: string;
}

export const ANALYSIS_PATH = '/demo';

/** Null for an address that names no sentence or no grammar of the store. */
export function analysisLinkOf(params: { get(name: string): string | null } | undefined): AnalysisLink | null {
  const sentence = params?.get('sentence')?.trim();
  const grammar = params?.get('grammar');
  return sentence && grammar && parseStoreRef(grammar) && !isUdPath(grammar) ? { sentence, grammar } : null;
}
