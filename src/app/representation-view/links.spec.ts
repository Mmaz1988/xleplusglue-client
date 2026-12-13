import { LigerStructure } from '../models/models';
import { Links } from './links';
import { A_DOG_BARKED } from './syntax/a-dog-barked.fixture';
import { readXleProlog } from './syntax/xle-prolog';

const structure = (facts: string[][]): LigerStructure => ({
  constraints: facts.map(([sourceNode, relationLabel, targetNode]) => ({ sourceNode, relationLabel, targetNode })),
  annotations: [], choiceSpace: {},
} as unknown as LigerStructure);

/** LiGER's graph of "A dog barked." as far as linking reads it: each meaning constructor's
 *  SYN-ID, and its path in_set > GLUE > g:: > cproj to the c-structure. */
const XLE = structure([
  ['g15', 'SYN-ID', 'i1'], ['g14', 'in_set', 'g15'], ['g13', 'GLUE', 'g14'], ['f12', 'g::', 'g13'], ['c1', 'cproj', 'f12'], ['c2', 'cproj', 'f12'],
  ['g27', 'SYN-ID', 'i2'], ['g26', 'in_set', 'g27'], ['g25', 'GLUE', 'g26'], ['f24', 'g::', 'g25'], ['c31', 'cproj', 'f24'], ['c32', 'cproj', 'f24'],
  ['g44', 'SYN-ID', 'i3'], ['g32', 'in_set', 'g44'], ['g31', 'GLUE', 'g32'], ['f30', 'g::', 'g31'], ['c49', 'cproj', 'f30'], ['c50', 'cproj', 'f30'],
]);
const UD = structure([['a1', 'SYN-ID', 'i1'], ['a1', 'ANCHOR', 'w1'], ['a2', 'SYN-ID', 'i2'], ['a2', 'ANCHOR', 'w2'], ['a3', 'SYN-ID', 'i3'], ['a3', 'ANCHOR', 'w2']]);
const xle = readXleProlog(A_DOG_BARKED);
const sorted = (keys: ReadonlySet<string | number> | undefined) => [...keys ?? []].sort();

describe('Links', () => {
  const links = Links.of([{ structure: XLE, xle, pane: 0 }, { structure: UD, xle: null, pane: 0 }]);

  it('links a proof step to the c-structure nodes of its words and their f-structures', () => {
    const linked = links.resolve({ kind: 'source', sources: [2] });
    expect(sorted(linked?.c)).toEqual(['0:31', '0:32']);
    expect(sorted(linked?.f)).toEqual(['0:1']);
    expect(sorted(linked?.sources)).toEqual([2]);
  });

  it('links a c-structure node to its f-structure and to the constructors of what it covers', () => {
    const linked = links.resolve({ kind: 'c', sentence: 0, own: ['92'], below: ['92', '91', '90', '31', '32'] });
    expect(sorted(linked?.c)).toEqual(['0:92']);
    expect(sorted(linked?.f)).toEqual(['0:1']);
    expect(sorted(linked?.sources)).toEqual([2]);
  });

  it('links an f-structure to the nodes that map to it and their constructors', () => {
    const linked = links.resolve({ kind: 'f', sentence: 0, id: '1' });
    expect(linked?.c.has('0:94')).toBeTrue();
    expect(linked?.c.has('0:144')).toBeFalse();
    expect(sorted(linked?.sources)).toEqual([1, 2]);
  });

  it('counts a later sentence\'s source indices on from the sentences before it', () => {
    expect(sorted(links.resolve({ kind: 'source', sources: [6] })?.words)).toEqual(['0:w2']);
    expect(sorted(links.resolve({ kind: 'word', sentence: 0, id: 'w2' })?.sources)).toEqual([5, 6]);
  });

  it('links nothing it cannot count: a sentence after one without a graph', () => {
    const partial = Links.of([{ structure: null, xle: null, pane: null }, { structure: UD, xle: null, pane: 0 }]);
    expect(sorted(partial.resolve({ kind: 'source', sources: [1] })?.words)).toEqual([]);
    expect(sorted(partial.resolve({ kind: 'word', sentence: 0, id: 'w1' })?.sources)).toEqual([]);
  });
});
