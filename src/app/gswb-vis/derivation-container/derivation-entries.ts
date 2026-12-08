import { GswbDerivation, GswbSolution } from '../../models/models';

/** One thing the derivation window shows: a Lev graph (GSWB's graph analysis) or a text. */
export interface DerivationEntry {
  label: string;
  graph?: any;
  text?: string;
}

/**
 * What the derivation window shows while `current` is the reading on display: the derivation
 * of the set that yielded it (Hepple: its natural-deduction proof; Lev: the set's graph),
 * then every set that yielded no reading (Hepple: why, Lev: its graph). A merged reading's id
 * is its parents' ids joined with '+', so it shows the derivation of its part GSWB just proved.
 */
export function derivationEntries(derivations: GswbDerivation[] | null | undefined,
                                  current: GswbSolution | null | undefined): DerivationEntry[] {
  if (!derivations?.length) return [];
  const entries: DerivationEntry[] = [];
  const ids = current?.id ? [current.id, ...current.id.split('+')] : [];
  const readingId = ids.find(id => derivations.some(d => d.solutionIds.includes(id)));
  if (readingId) {
    const derivation = derivations.find(d => d.solutionIds.includes(readingId))!;
    const label = `${derivation.mcSetId} · ${readingId}`;
    if (derivation.graph) entries.push({ label, graph: derivation.graph });
    else entries.push({ label, text: derivation.proofs?.[readingId] ?? `GSWB sent no proof for ${readingId}.` });
  } else if (current?.id && derivations.some(d => d.solutionIds.length)) {
    entries.push({ label: current.id, text: `GSWB derived no reading ${current.id}.` });
  }
  derivations.filter(d => !d.solutionIds.length).forEach(d => {
    const label = `${d.mcSetId} · no reading`;
    if (d.graph) entries.push({ label, graph: d.graph });
    else entries.push({ label, text: d.explanation ?? 'GSWB sent no explanation.' });
  });
  return entries;
}
