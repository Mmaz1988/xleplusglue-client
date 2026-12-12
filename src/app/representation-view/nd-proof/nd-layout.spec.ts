import { GswbProofNode } from '../../models/models';
import { layoutProof, ndStyleOf } from './nd-layout';

const leaf = (glue: string, meaning = 'm', hypothesis: number | null = null): GswbProofNode =>
  ({ rule: null, hypothesis, glue, meaning, shortMeaning: meaning.slice(0, 3), premises: [] });
const step = (glue: string, premises: GswbProofNode[], hypothesis: number | null = null): GswbProofNode =>
  ({ rule: hypothesis === null ? 'E' : 'I', hypothesis, glue, meaning: 'result', shortMeaning: 'res', premises });

/** every : ((g -o f) -o f), over a discharged hypothesis. */
const PROOF = step('f', [
  step('((g -o f) -o f)', [leaf('((g -o g) -o ((g -o f) -o f))', 'every'), leaf('(g -o g)', 'man')]),
  step('(g -o f)', [step('f', [leaf('(g -o f)', 'sleep'), leaf('g', 'x', 6)])], 6),
]);
const measure = (text: string) => text.length * 8;
const lay = (style: 'full' | 'reduced' | 'none' = 'full', folded: string[] = []) =>
  layoutProof(PROOF, style, new Set(folded), measure);

describe('layoutProof', () => {
  it('puts each conclusion below its premises, one row per level, and nothing over anything else', () => {
    const { texts, lines, width } = lay();
    const at = (path: string) => texts.find(text => text.path === path)!;
    expect(at('0').y).toBeGreaterThan(at('0.0').y);
    expect(at('0.0').y).toBe(at('0.1').y);
    expect(at('0.0.0').y).toBe(at('0.1.0').y);
    const rows = new Map<number, { left: number; right: number }[]>();
    const add = (y: number, left: number, right: number) => rows.set(y, [...rows.get(y) ?? [], { left, right }]);
    texts.forEach(text => add(text.y, text.x, text.x + text.width));
    lines.forEach(line => add(line.y, line.x1, line.x2 + 5 + measure(line.label)));
    rows.forEach(row => {
      row.sort((a, b) => a.left - b.left).forEach((item, i) => {
        expect(item.left).toBeGreaterThanOrEqual(i ? row[i - 1].right : 0);
        expect(item.right).toBeLessThanOrEqual(width);
      });
    });
  });

  it('names the rules, and brackets a hypothesis with the number its introduction discharges', () => {
    const { texts, lines } = lay();
    expect(lines.map(line => line.label).sort()).toEqual(['⊸E', '⊸E', '⊸E', '⊸I₆']);
    expect(texts.filter(text => text.open)).toEqual([jasmine.objectContaining({ glue: 'g', meaning: 'x', close: ']₆' })]);
    expect(texts.find(text => text.path === '0.1')!.glue).toBe('(g ⊸ f)');
  });

  it('shows full, short or no meanings', () => {
    expect(lay('full').texts[0].meaning).toBe('result');
    expect(lay('reduced').texts[0].meaning).toBe('res');
    expect(lay('none').texts.every(text => text.meaning === '')).toBeTrue();
    expect(lay('none').width).toBeLessThan(lay('full').width);
    expect([0, '1', 2, undefined].map(ndStyleOf)).toEqual(['full', 'reduced', 'none', 'full']);
  });

  it('leaves a folded subproof out and marks its place', () => {
    const { texts, lines, height } = lay('full', ['0.1']);
    expect(texts.map(text => text.path).sort()).toEqual(['0', '0.0', '0.0.0', '0.0.1', '0.1']);
    expect(lines.filter(line => line.folded).map(line => line.path)).toEqual(['0.1']);
    expect(height).toBeLessThan(lay().height);
  });
});
