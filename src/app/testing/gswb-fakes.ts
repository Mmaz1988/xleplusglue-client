/** What GSWB sends with its readings, for specs that stand in for it (GswbController). */

/** A derived reading (/deduce, /gswb_batch_proof) as GSWB sends it: mapped from the proof's
 *  solutionKey, which GSWB also stamps as the reading's syntacticOrigin. */
export function proved<T>(solution: T): T {
  const reading = (solution as any).semanticAnalysis;
  return { ...solution, synSemMapping: { [reading.syntacticOrigin]: [reading.semId] } };
}

/** A merged reading (/merge_sequence_semantics) as GSWB sends it: mapped from the parts'
 *  syntax ids joined (a part's syntacticOrigin, else its id) -- not from the request's
 *  solutionKey, so a fake built with this checks that the two agree. */
export function merged<T>(request: any, solution: T): T {
  const syntaxId = (request.parts ?? [])
    .map((part: any) => part.syntacticOrigin?.trim() ? part.syntacticOrigin : part.id)
    .filter((id: any) => !!id)
    .join('+');
  return { ...solution, synSemMapping: { [syntaxId]: [(solution as any).id] } };
}
