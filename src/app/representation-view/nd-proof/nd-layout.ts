import { GswbProofNode } from '../../models/models';

/** What a step shows besides its glue. */
export type NdStyle = 'full' | 'reduced' | 'none';

export const ND_STYLES: ReadonlyArray<{ value: NdStyle; label: string }> = [
  { value: 'full', label: 'Full semantics' },
  { value: 'reduced', label: 'Reduced semantics' },
  { value: 'none', label: 'No semantics' },
];

/** A conclusion or a leaf, placed: `x` is its left edge, `y` its baseline. */
export interface NdText {
  path: string;
  x: number;
  y: number;
  width: number;
  /** '' in the style without semantics. */
  meaning: string;
  glue: string;
  /** Around a hypothesis: '[' and ']' with its number. */
  open: string;
  close: string;
  /** The whole step, for a tooltip. */
  title: string;
  /** A leaf: its meaning constructor's source index. */
  source: number | null;
  /** The source indices of all leaves above it, its own included. */
  sources: number[];
}

/** The inference line over a conclusion. A folded one is a vertical ellipsis. */
export interface NdLine {
  path: string;
  x1: number;
  x2: number;
  y: number;
  label: string;
  folded: boolean;
}

export interface NdLayout {
  width: number;
  height: number;
  texts: NdText[];
  lines: NdLine[];
}

export const ND_ROW = 34;
const GAP = 28;
const LINE_OVERHANG = 4;
const LABEL_GAP = 5;
const ELLIPSIS = 16;

const SUBSCRIPTS = '₀₁₂₃₄₅₆₇₈₉';
const subscript = (n: number) => String(n).replace(/\d/g, digit => SUBSCRIPTS[Number(digit)]);

interface Placed {
  texts: (NdText & { level: number })[];
  lines: (NdLine & { level: number })[];
  /** Left and right edge per level, the conclusion's first. */
  contour: { left: number; right: number }[];
  /** The conclusion itself. */
  left: number;
  right: number;
}

function textOf(node: GswbProofNode, style: NdStyle): Pick<NdText, 'meaning' | 'glue' | 'open' | 'close' | 'title'> {
  const glue = node.glue.replace(/-o/g, '⊸');
  const isHypothesis = !node.rule && node.hypothesis != null;
  return {
    glue,
    meaning: style === 'none' ? '' : style === 'reduced' ? node.shortMeaning : node.meaning,
    open: isHypothesis ? '[' : '',
    close: isHypothesis ? `]${subscript(node.hypothesis!)}` : '',
    title: `${node.meaning} : ${glue}`,
  };
}

function sourcesOf(node: GswbProofNode): number[] {
  const found = new Set<number>();
  const visit = (at: GswbProofNode): void => {
    if (!at.premises.length && at.sourceIndex != null) found.add(at.sourceIndex);
    at.premises.forEach(visit);
  };
  visit(node);
  return [...found];
}

/** The step as one line of text, as it is measured and drawn. */
export function ndTextLine(text: Pick<NdText, 'meaning' | 'glue' | 'open' | 'close'>): string {
  return `${text.open}${text.meaning ? `${text.meaning} : ` : ''}${text.glue}${text.close}`;
}

function ruleLabel(node: GswbProofNode): string {
  return node.rule === 'I' ? `⊸I${node.hypothesis == null ? '' : subscript(node.hypothesis)}` : '⊸E';
}

function shift(placed: Placed, dx: number, levels: number): void {
  placed.texts.forEach(text => { text.x += dx; text.level += levels; });
  placed.lines.forEach(line => { line.x1 += dx; line.x2 += dx; line.level += levels; });
  placed.contour.forEach(row => { row.left += dx; row.right += dx; });
  placed.left += dx;
  placed.right += dx;
}

/**
 * Lays a proof out as it is written on paper: each conclusion centred under its premises. All
 * steps of one level share a row, counted from the conclusion up, and neighbouring subproofs
 * move together as far as the rows they share allow. `folded` holds the paths ('0.1.0': premise
 * positions from the root) whose subproof is left out; `measure` gives a text's width.
 */
export function layoutProof(root: GswbProofNode, style: NdStyle, folded: ReadonlySet<string>,
                            measure: (text: string) => number): NdLayout {
  const place = (node: GswbProofNode, path: string): Placed => {
    const text = textOf(node, style);
    const width = measure(ndTextLine(text));
    const own: Placed = {
      texts: [{ path, x: 0, y: 0, width, level: 0, ...text, source: node.premises.length ? null : node.sourceIndex ?? null, sources: sourcesOf(node) }], lines: [],
      contour: [{ left: 0, right: width }], left: 0, right: width,
    };
    if (!node.premises.length) return own;

    if (folded.has(path)) {
      own.lines.push({ path, x1: width / 2 - ELLIPSIS / 2, x2: width / 2 + ELLIPSIS / 2, y: 0,
        label: '', folded: true, level: 0 });
      own.contour.push({ left: width / 2 - ELLIPSIS / 2, right: width / 2 + ELLIPSIS / 2 });
      return own;
    }

    const premises = node.premises.map((premise, i) => place(premise, `${path}.${i}`));
    const contour = premises[0].contour;
    premises.slice(1).forEach(premise => {
      const shared = premise.contour.slice(0, contour.length);
      shift(premise, Math.max(...shared.map((row, level) => contour[level].right + GAP - row.left)), 0);
      premise.contour.forEach((row, level) => {
        if (contour[level]) contour[level].right = row.right;
        else contour.push(row);
      });
    });

    const left = premises[0].left;
    const right = premises[premises.length - 1].right;
    const start = (left + right) / 2 - width / 2;
    shift(own, start, 0);
    const label = ruleLabel(node);
    const x1 = Math.min(left, start) - LINE_OVERHANG;
    const x2 = Math.max(right, start + width) + LINE_OVERHANG;
    own.lines.push({ path, x1, x2, y: 0, label, folded: false, level: 0 });
    premises.forEach(premise => {
      premise.texts.forEach(item => { item.level++; own.texts.push(item); });
      premise.lines.forEach(item => { item.level++; own.lines.push(item); });
    });
    own.contour = [{ left: x1, right: x2 + LABEL_GAP + measure(label) }, ...contour];
    return own;
  };

  const placed = place(root, '0');
  const left = Math.min(...placed.contour.map(row => row.left));
  shift(placed, -left, 0);
  const height = placed.contour.length * ND_ROW;
  const strip = <T extends { level: number }>(item: T) => { const { level, ...rest } = item; return rest; };
  return {
    width: Math.max(...placed.contour.map(row => row.right)),
    height,
    texts: placed.texts.map(text => ({ ...strip(text), y: height - text.level * ND_ROW - 10 })),
    lines: placed.lines.map(line => ({ ...strip(line), y: height - (line.level + 1) * ND_ROW + 6 })),
  };
}
