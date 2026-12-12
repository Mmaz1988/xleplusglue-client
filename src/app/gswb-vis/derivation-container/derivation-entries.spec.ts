import { GswbDerivation, GswbSolution } from '../../models/models';
import { derivationEntries } from './derivation-entries';

describe('derivationEntries', () => {
  const reading = (id: string) => ({ id } as GswbSolution);
  const hepple: GswbDerivation[] = [
    { mcSetId: 'S0', solutionIds: ['S0-s0', 'S0-s1'], proofs: { 'S0-s0': 'proof 0', 'S0-s1': 'proof 1' } },
    { mcSetId: 'S1', solutionIds: [], proofs: {}, explanation: 'why S1 fails' },
  ];
  const lev: GswbDerivation[] = [
    { mcSetId: 'S0', solutionIds: ['S0-s0'], graph: { graphElements: ['g0'] }, proofs: {} },
    { mcSetId: 'S1', solutionIds: [], graph: { graphElements: ['g1'] }, proofs: {} },
  ];

  it('shows the proof of the reading on display, then the sets without a reading', () => {
    expect(derivationEntries(hepple, reading('S0-s1'))).toEqual([
      { label: 'S0 · S0-s1', text: 'proof 1' },
      { label: 'S1 · no reading', text: 'why S1 fails' },
    ]);
  });

  it("shows a Lev reading its set's graph", () => {
    expect(derivationEntries(lev, reading('S0-s0'))).toEqual([
      { label: 'S0 · S0-s0', graph: { graphElements: ['g0'] } },
      { label: 'S1 · no reading', graph: { graphElements: ['g1'] } },
    ]);
  });

  it('shows a merged reading the derivation of the part GSWB proved', () => {
    expect(derivationEntries(hepple, reading('A-s3+S0-s0'))[0]).toEqual({ label: 'S0 · S0-s0', text: 'proof 0' });
  });

  it('says so when the reading on display was not derived here', () => {
    expect(derivationEntries(hepple, reading('X-s9'))[0]).toEqual({ label: 'X-s9', text: 'GSWB derived no reading X-s9.' });
  });

  it('without any reading, shows why each set failed', () => {
    const failed = hepple.map(d => ({ ...d, solutionIds: [] }));
    expect(derivationEntries(failed, reading('S0')).map(e => e.label)).toEqual(['S0 · no reading', 'S1 · no reading']);
  });

  describe('with the proofs as trees', () => {
    const tree = (meaning: string) => ({ rule: null, glue: 'f', meaning, shortMeaning: meaning, premises: [] });
    const treed = (derivations: GswbDerivation[]) => [
      { ...derivations[0], proofTrees: { 'S0-s0': tree('p0'), 'S0-s1': tree('p1') } },
      { ...derivations[1], proofTrees: {}, partialProofTrees: [tree('a'), tree('b')] },
    ];

    it('draws a Hepple proof, and adds the partial proofs to why a set failed', () => {
      expect(derivationEntries(treed(hepple), reading('S0-s1'))).toEqual([
        { label: 'S0 · S0-s1', proofs: [tree('p1')] },
        { label: 'S1 · no reading', text: 'why S1 fails' },
        { label: 'S1 · partial proofs', proofs: [tree('a'), tree('b')] },
      ]);
    });

    it("shows either Lev's graph or its proof, never both", () => {
      expect(derivationEntries(treed(lev), reading('S0-s0'), 'graph')).toEqual(derivationEntries(lev, reading('S0-s0')));
      expect(derivationEntries(treed(lev), reading('S0-s0'), 'proof')).toEqual([
        { label: 'S0 · S0-s0', proofs: [tree('p0')] },
        { label: 'S1 · no reading', proofs: [tree('a'), tree('b')] },
      ]);
    });
  });

  it('shows nothing without derivations (explain off)', () => {
    expect(derivationEntries(null, reading('S0-s0'))).toEqual([]);
    expect(derivationEntries([], reading('S0-s0'))).toEqual([]);
  });
});
