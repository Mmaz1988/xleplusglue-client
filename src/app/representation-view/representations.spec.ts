import { GswbDerivation, GswbProofNode, GswbSolution, LigerStructure, SemanticAnalysis, SentenceAnalysis, SequenceAnalysis } from '../models/models';
import { firstReadingOf, NO_REPRESENTATIONS, proofsOf, sentencesOfReading, sentencesOfSequence, updated } from './representations';

const STRUCTURE = { constraints: [], annotations: [], choiceSpace: {} } as LigerStructure;
const semantic = (semId: string, syntacticOrigin: string) => ({ semId, syntacticOrigin, semString: semId, semType: 'lfgxdrt' }) as SemanticAnalysis;
const known = [1, 2].map(n => ({
  id: `sentence-${n}`, syntax: [{ synId: 'S0', structure: STRUCTURE }, { synId: 'S2' }],
  semantics: [semantic(`r${n}`, 'S0'), semantic(`q${n}`, 'S2'), semantic(`p${n}`, 'S2')],
})) as unknown as SentenceAnalysis[];
const sequence = { sentenceIds: ['sentence-1', 'sentence-2'], semantics: [semantic('m1', 'S0+S0'), semantic('m2', 'S0+S2')] } as SequenceAnalysis;
const syntax = (n: number, synId: string) => ({ sentenceId: `sentence-${n}`, synId, structure: null });
const proof = (glue: string): GswbProofNode => ({ rule: null, glue, meaning: '', shortMeaning: '', premises: [] });

describe('representations', () => {
  it('find each sentence\'s own analysis in the sequence\'s syntax id', () => {
    const found = sentencesOfSequence(sequence, 'S0+S2', known);
    expect(found.map(item => [item.sentenceId, item.synId])).toEqual([['sentence-1', 'S0'], ['sentence-2', 'S2']]);
    expect(found[0].structure).toBe(STRUCTURE);
    expect(sentencesOfSequence(sequence, 'sequence-1-S0+S2', known).map(item => item.synId)).toEqual(['S0', 'S2']);
    expect(sentencesOfSequence(sequence, 'S0', known)).toEqual([]);
  });

  it('find the parse a reading came from; GSWB\'s note has none', () => {
    const reading = (over: Partial<GswbSolution>) => ({ id: 'x', ...over }) as GswbSolution;
    expect(sentencesOfReading(reading({ semanticAnalysis: semantic('q1', 'S2'), sentenceAnalysis: known[0] }), known)).toEqual([syntax(1, 'S2')]);
    expect(sentencesOfReading(reading({ semanticAnalysis: semantic('m2', 'S0+S2'), sequenceAnalysis: sequence }), known).length).toBe(2);
    expect(sentencesOfReading(reading({ solution: 'No solutions' }), known)).toEqual([]);
  });

  it('give a parse\'s first reading', () => {
    const document = { sentences: known, sequences: [sequence] };
    expect(firstReadingOf([syntax(1, 'S2')], document)!.semId).toBe('q1');
    expect(firstReadingOf([syntax(1, 'S0'), syntax(2, 'S2')], document)!.semId).toBe('m2');
    expect(firstReadingOf([syntax(1, 'S7')], document)).toBeNull();
    expect(firstReadingOf([], document)).toBeNull();
  });

  it('give a reading\'s proof, the partial proofs without one, and none for a sequence', () => {
    const [full, partial] = [proof('a'), proof('b')];
    const derivations: GswbDerivation[] = [
      { mcSetId: 'm', solutionKey: 'S0', solutionIds: ['r1'], proofTrees: { r1: full } },
      { mcSetId: 'n', solutionKey: 'S2', solutionIds: [], partialProofTrees: [partial] },
    ];
    expect(proofsOf(derivations, [syntax(1, 'S0')], semantic('r1', 'S0'))).toEqual([full]);
    expect(proofsOf(derivations, [syntax(1, 'S0')], semantic('other', 'S0'))).toBeNull();
    expect(proofsOf(derivations, [syntax(1, 'S2')], null)).toEqual([partial]);
    expect(proofsOf(derivations, [syntax(1, 'S0')], null)).toBeNull();
    expect(proofsOf(derivations, [syntax(1, 'S0'), syntax(2, 'S0')], semantic('r1', 'S0'))).toBeNull();
  });

  it('keep what did not change', () => {
    const [a, b] = [proof('a'), proof('b')];
    const before = { sentences: [syntax(1, 'S0')], proofs: [a], semantics: 'x' };
    expect(updated(before, { sentences: [syntax(1, 'S0')], proofs: [a], semantics: 'x' })).toBe(before);
    const after = updated(before, { sentences: [syntax(1, 'S0')], proofs: [b], semantics: 'x' });
    expect(after.sentences).toBe(before.sentences);
    expect(after.proofs).toEqual([b]);
    const other = [{ ...syntax(1, 'S0'), structure: STRUCTURE }]; // another discourse's first sentence
    expect(updated(before, { ...before, sentences: other }).sentences).toBe(other);
    expect(updated(NO_REPRESENTATIONS, { ...NO_REPRESENTATIONS, proofs: [a] }).proofs).toEqual([a]);
  });
});
