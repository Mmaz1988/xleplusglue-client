import { A_DOG_BARKED } from './a-dog-barked.fixture';
import { layoutTree, wordsOf } from './c-layout';
import { CNode, readTerm, readXleProlog } from './xle-prolog';

const analysis = (constraints: string, tree = '', choices = '') =>
  `% -*- coding: utf-8 -*-\nfstructure('50 % of it',\n% Properties:\n[],\n% Choices:\n[${choices}],\n% Equivalences:\n[],\n% Constraints:\n[${constraints}],\n% C-Structure:\n[${tree}]).\n`;
const all = (node: CNode): CNode[] => [node, ...node.children.flatMap(all)];
const measure = (text: string) => text.length * 8;

describe('readXleProlog', () => {
  it('reads terms: quotes, escapes, lists, comments, a percent sign inside a word', () => {
    expect<unknown>(readTerm(`f('N\\'', [a,-,12], 'it''s', % a comment, with 'quotes'\n g('50%'), [])`)).toEqual(
      { name: 'f', args: ["N'", ['a', '-', '12'], "it's", { name: 'g', args: ['50%'] }, []] });
    expect(() => readTerm('f(a')).toThrowError(/in XLE's output/);
  });

  it('reads the tree of a real analysis, every node with all its daughters', () => {
    const { root, sentence } = readXleProlog(A_DOG_BARKED);
    expect(sentence).toBe('A dog barked.');
    expect(root!.label).toBe('ROOT');
    expect(wordsOf(root!)).toBe('A dog barked .');
    expect(all(root!).some(node => node.children.length > 1)).toBeTrue();
    expect(all(root!).filter(node => node.word === undefined).every(node => node.children.length > 0)).toBeTrue();
  });

  it('joins what XLE attaches one daughter at a time', () => {
    const { root } = readXleProlog(analysis('', `
      cf(1,subtree(9,'V\\'',8,3)), cf(1,subtree(8,'V\\'',7,2)), cf(1,subtree(7,'V\\'',-,1)), cf(1,phi(9,var(0))),
      cf(1,terminal(1,'gave',[11])), cf(1,terminal(2,'her',[12])), cf(1,terminal(3,'50%',[13])),
      cf(1,surfaceform(11,'gave',1,5)), cf(1,surfaceform(12,'her',6,9)), cf(1,surfaceform(13,'50%',10,13))`));
    expect(root!.label).toBe("V'");
    expect(root!.phi).toBe('0');
    expect(root!.children.map(child => child.word)).toEqual(['gave', 'her', '50%']);
  });

  it('refuses packed analyses and other text', () => {
    expect(() => readXleProlog(analysis('', '', 'choice([A1,A2], 1)'))).toThrowError(/packed/);
    expect(() => readXleProlog('hello')).toThrowError(/Not an XLE analysis/);
  });
});

describe('layoutTree', () => {
  const { root } = readXleProlog(A_DOG_BARKED);
  const texts = (toggled: string[]) => layoutTree(root!, new Set(toggled), measure).texts;

  it('hides morphemes until their category is opened', () => {
    const closed = texts([]);
    expect(closed.some(text => text.text.includes('_BASE'))).toBeFalse();
    const noun = all(root!).find(node => node.children.some(child => child.label === 'N-S_BASE'))!;
    expect(closed.find(text => text.id === noun.id)!.folded).toBeTrue();
    const opened = texts([noun.id]);
    expect(opened.some(text => text.text === 'N-S_BASE')).toBeTrue();
    expect(opened.some(text => text.word && text.text.startsWith('+'))).toBeTrue();
  });

  it('folds a constituent into a triangle over its words', () => {
    const s = root!.children[0];
    const layout = layoutTree(root!, new Set([s.id]), measure);
    expect(layout.triangles.length).toBe(1);
    expect(layout.texts.find(text => text.id === `${s.id}:words`)!.text).toBe(wordsOf(s));
  });

  it('keeps the texts of a level apart and inside the drawing', () => {
    const layout = layoutTree(root!, new Set(), measure);
    const rows = new Map<number, { left: number; right: number }[]>();
    for (const text of layout.texts) {
      const box = { left: text.x - measure(text.text) / 2, right: text.x + measure(text.text) / 2 };
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(layout.width);
      rows.set(text.y, [...rows.get(text.y) ?? [], box]);
    }
    for (const row of rows.values()) {
      row.sort((a, b) => a.left - b.left).forEach((box, i) => i && expect(box.left).toBeGreaterThanOrEqual(row[i - 1].right));
    }
  });
});
