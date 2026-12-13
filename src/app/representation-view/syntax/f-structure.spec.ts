import { A_DOG_BARKED } from './a-dog-barked.fixture';
import { FStructure, fStructureOf, FValue } from './f-structure';
import { FFact, readXleProlog, Term, XleSyntax } from './xle-prolog';

const v = (id: number): Term => ({ name: 'var', args: [String(id)] });
const pred = (name: string, args: Term[] = []): Term => ({ name: 'semform', args: [name, '1', args, []] });
const fact = (of: number, attribute: string | undefined, value: Term): FFact => ({ of: String(of), attribute, value });
const syntax = (facts: FFact[], members: XleSyntax['members'] = []): XleSyntax => ({ sentence: '', root: null, facts, members });
const get = (structure: FStructure | null, name: string): FValue | undefined => structure?.attributes.find(item => item.name === name)?.value;

describe('fStructureOf', () => {
  it('builds a real f-structure, CHECK only on request', () => {
    const { facts, members } = readXleProlog(A_DOG_BARKED);
    const structure = fStructureOf({ sentence: '', root: null, facts, members });
    expect(structure!.attributes[0].name).toBe('PRED');
    expect(get(structure, 'PRED')).toEqual(jasmine.objectContaining({ kind: 'pred', name: 'bark', args: [jasmine.objectContaining({ pred: 'dog' })] }));
    expect(JSON.stringify(structure)).not.toContain('"CHECK"');
  });

  it('draws a shared structure once and refers to it after that, also in a cycle', () => {
    const structure = fStructureOf(syntax([
      fact(0, 'PRED', pred('try', [v(1), v(2)])), fact(0, 'SUBJ', v(1)), fact(0, 'XCOMP', v(2)),
      fact(1, 'PRED', pred('Kim')), fact(2, 'PRED', pred('win', [v(1)])), fact(2, 'SUBJ', v(1)), fact(2, 'UP', v(0)),
    ]));
    expect(get(structure, 'PRED')).toEqual({ kind: 'pred', name: 'try', args: [{ id: '1', pred: 'Kim' }, { id: '2', pred: 'win' }], nonArgs: [] });
    const xcomp = (get(structure, 'XCOMP') as { structure: FStructure }).structure;
    expect(get(xcomp, 'SUBJ')).toEqual({ kind: 'reference', id: '1', pred: 'Kim' });
    expect(get(xcomp, 'UP')).toEqual({ kind: 'reference', id: '0', pred: 'try' });
  });

  it('follows equalities between structures and to values, in any order', () => {
    const structure = fStructureOf(syntax([
      fact(7, undefined, 'nom'), fact(5, undefined, v(1)), fact(0, 'SUBJ', v(5)), fact(1, 'CASE', v(7)), fact(5, 'NUM', 'sg'),
      fact(8, undefined, pred('dog')), fact(1, 'PRED', v(8)),
    ]));
    const subject = (get(structure, 'SUBJ') as { structure: FStructure }).structure;
    expect(subject.id).toBe('1');
    expect(get(subject, 'CASE')).toEqual({ kind: 'atom', text: 'nom' });
    expect(get(subject, 'NUM')).toEqual({ kind: 'atom', text: 'sg' });
    expect(get(subject, 'PRED')).toEqual({ kind: 'pred', name: 'dog', args: [], nonArgs: [] });
  });

  it('keeps sets with their own attributes', () => {
    const structure = fStructureOf(syntax(
      [fact(0, 'COORD', '+'), fact(1, 'PRED', pred('dog'))], [{ of: '0', value: v(1) }, { of: '0', value: 'word' }]));
    expect(structure!.elements.map(element => element.kind)).toEqual(['structure', 'atom']);
    expect(get(structure, 'COORD')).toEqual({ kind: 'atom', text: '+' });
  });

  it('reduces to PREDs and what leads to one', () => {
    const structure = fStructureOf(syntax([
      fact(0, 'PRED', pred('bark', [v(1)])), fact(0, 'SUBJ', v(1)), fact(0, 'TNS', v(2)), fact(2, 'MOOD', 'ind'), fact(1, 'PRED', pred('dog')), fact(1, 'NUM', 'sg'),
    ]), 'preds');
    expect(structure!.attributes.map(item => item.name)).toEqual(['PRED', 'SUBJ']);
    expect((get(structure, 'SUBJ') as { structure: FStructure }).structure.attributes.length).toBe(1);
  });
});
