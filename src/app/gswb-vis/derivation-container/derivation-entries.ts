import { GswbDerivation, GswbProofNode, GswbSolution } from '../../models/models';

/** One thing the derivation window shows: a Lev graph (GSWB's graph analysis), natural-deduction
 *  proofs, or a text. With a graph and proofs the window lets the user choose. */
export interface DerivationEntry {
  label: string;
  graph?: any;
  proofs?: GswbProofNode[];
  text?: string;
}

/**
 * What the derivation window shows while `current` is the reading on display: the derivation
 * of the set that yielded it (its natural-deduction proof, for Lev also the set's graph), then
 * every set that yielded no reading (Hepple: why; Lev: its graph; both: the partial proofs, the
 * largest derivations that could not be combined). A merged reading's id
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
    const proof = derivation.proofTrees?.[readingId];
    if (derivation.graph || proof) {
      entries.push({ label, ...(derivation.graph && { graph: derivation.graph }), ...(proof && { proofs: [proof] }) });
    } else entries.push({ label, text: derivation.proofs?.[readingId] ?? `GSWB sent no proof for ${readingId}.` });
  } else if (current?.id && derivations.some(d => d.solutionIds.length)) {
    entries.push({ label: current.id, text: `GSWB derived no reading ${current.id}.` });
  }
  derivations.filter(d => !d.solutionIds.length).forEach(d => {
    const label = `${d.mcSetId} · no reading`;
    const partial = d.partialProofTrees?.length ? { proofs: d.partialProofTrees } : null;
    if (d.graph) entries.push({ label, graph: d.graph, ...partial });
    else {
      entries.push({ label, text: d.explanation ?? 'GSWB sent no explanation.' });
      if (partial) entries.push({ label: `${d.mcSetId} · partial proofs`, ...partial });
    }
  });
  return entries;
}
