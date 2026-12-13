import { LigerStructure } from '../../models/models';
import { dependenciesOf, layoutArcs } from './dependencies';

const measure = (text: string) => text.length * 8;
const word = (id: number, text: string, pos: string, start: number): [string, string, string][] =>
  [[`w${id}`, 'TEXT', text], [`w${id}`, 'UPOS', pos], [`w${id}`, 'start', `int(${start})`]];
const structure = (facts: [string, string, string][], added: [string, string, string][] = []): LigerStructure => {
  const all = (list: [string, string, string][]) => list.map(([sourceNode, relationLabel, targetNode]) => ({ sourceNode, relationLabel, targetNode }));
  return { constraints: all(facts), annotations: all(added), choiceSpace: {} };
};
const SENTENCE = structure([
  ...word(3, 'beats', 'VERB', 8), ...word(1, 'A', 'DET', 1), ...word(2, 'man', 'NOUN', 3), ...word(4, 'it', 'PRON', 14),
  ['w2', 'DET', 'w1'], ['w3', 'NSUBJ', 'w2'], ['w3', 'OBL:TMOD', 'w4'], ['w0', 'ROOT', 'w3'], ['w2', 'NUMBER', 'Sing'], ['w3', 'NEXT', 'w4'],
], [['w4', 'OBJ', 'w2']]);

describe('dependencies', () => {
  it('reads the words in sentence order and only the parser\'s dependencies', () => {
    const { words, dependencies } = dependenciesOf(SENTENCE)!;
    expect(words.map(item => `${item.text}/${item.pos}`)).toEqual(['A/DET', 'man/NOUN', 'beats/VERB', 'it/PRON']);
    expect(dependencies).toEqual([
      { head: 1, dependent: 0, relation: 'det' }, { head: 2, dependent: 1, relation: 'nsubj' },
      { head: 2, dependent: 3, relation: 'obl:tmod' }, { head: null, dependent: 2, relation: 'root' },
    ]);
  });

  it('is null for a structure without words', () => {
    expect(dependenciesOf(structure([['f0', 'TENSE', 'PST']]))).toBeNull();
    expect(dependenciesOf(null)).toBeNull();
  });

  it('puts an arc above those it spans', () => {
    const words = ['a', 'b', 'c', 'd'].map((text, i) => ({ id: `w${i}`, text, pos: 'X', start: i }));
    const { arcs, width } = layoutArcs({ words, dependencies: [
      { head: 3, dependent: 0, relation: 'nsubj' }, { head: 1, dependent: 0, relation: 'det' }, { head: 3, dependent: 1, relation: 'obj' }, { head: null, dependent: 3, relation: 'root' },
    ] }, measure);
    const y = (label: string) => arcs.find(arc => arc.label === label)!.labelY;
    expect(y('nsubj')).toBeLessThan(y('obj'));
    expect(y('obj')).toBe(y('det'));
    expect(y('root')).toBeLessThan(y('nsubj'));
    expect(arcs.every(arc => arc.labelX > 0 && arc.labelX < width)).toBeTrue();
  });
});
