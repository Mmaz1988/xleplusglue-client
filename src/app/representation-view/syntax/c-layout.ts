import { CNode } from './xle-prolog';

/** `own`: the nodes the text stands for (a folded category's words: the nodes below it);
 *  `below`: those and every node under them. */
export interface CText { id: string; x: number; y: number; width: number; text: string; title: string; word: boolean; folds: boolean; folded: boolean; own: string[]; below: string[]; }
export interface CEdge { id: string; x1: number; y1: number; x2: number; y2: number; }
/** The triangle over the words of a folded constituent. */
export interface CTriangle { id: string; points: string; }
export interface CLayout { width: number; height: number; texts: CText[]; edges: CEdge[]; triangles: CTriangle[]; }

const LEVEL = 46;
const GAP = 16;
const PAD = 12;

interface Box { id: string; text: string; title: string; width: number; children: Box[]; word: boolean; folds: boolean; folded: boolean; triangle: boolean; x: number; own: string[]; below: string[]; }

/** XLE's sub-lexical categories: N_BASE, N_SFX_BASE, with parameters PRON_BASE[rel]. */
const isSublexical = (node: CNode) => /_BASE(\[.*\])?$/.test(node.label);
/** A lexical category made up by the morphology (N over N_BASE, N_SFX_BASE, ...). */
const isLexical = (node: CNode) => node.children.length > 0 && node.children.every(isSublexical);
const isPreterminal = (node: CNode) => node.children.every(child => child.word !== undefined);

/** The words a node covers, each occurrence once: a word's morphemes all name the same word. */
export function wordsOf(node: CNode): string {
  const words: string[] = [];
  const visit = (at: CNode): void => {
    if (at.word !== undefined) words.push(at.word);
    else if (isLexical(at)) words.push(...new Set(at.children.flatMap(child => child.children.map(leaf => leaf.word ?? ''))));
    else at.children.forEach(visit);
  };
  visit(node);
  return words.filter(word => word).join(' ');
}

/** A node and all below it. */
function nodesOf(node: CNode): string[] {
  return [node.id, ...node.children.flatMap(nodesOf)];
}

/** Lays out a c-structure. `toggled` are the nodes clicked: a lexical category opens up into its
 *  morphemes, any other node folds into a triangle over its words. */
export function layoutTree(root: CNode, toggled: ReadonlySet<string>, measure: (text: string) => number): CLayout {
  const box = (node: CNode): Box => {
    const lexical = isLexical(node);
    const folds = node.word === undefined && (lexical || !isPreterminal(node));
    const folded = folds && lexical !== toggled.has(node.id);
    const made = (id: string, text: string, word: boolean, children: Box[], own = [id], below = nodesOf(node)): Box =>
      ({ id, text, title: '', width: measure(text), children, word, folds: false, folded: false, triangle: false, x: 0, own, below });
    if (node.word !== undefined) return made(node.id, node.label, true, []);
    if (folded || isPreterminal(node)) {
      const below = isSublexical(node) ? node.children.map(child => child.label).join(' ') : wordsOf(node);
      const under = nodesOf(node).slice(1);
      const result = made(node.id, node.label, false, [made(`${node.id}:words`, below, true, [], under, under)]);
      return { ...result, folds, folded, triangle: folded && !lexical, title: titleOf(node, folds, folded, lexical) };
    }
    return { ...made(node.id, node.label, false, node.children.map(box)), folds, title: titleOf(node, folds, false, lexical) };
  };

  const tree = box(root);
  place(tree);
  const layout: CLayout = { width: 0, height: 0, texts: [], edges: [], triangles: [] };
  let left = Infinity;
  let right = -Infinity;
  let depth = 0;
  const span = (at: Box, x: number, level: number): void => {
    left = Math.min(left, x - at.width / 2);
    right = Math.max(right, x + at.width / 2);
    depth = Math.max(depth, level);
    at.children.forEach(child => span(child, x + child.x, level + 1));
  };
  span(tree, 0, 0);
  const draw = (at: Box, x: number, y: number): void => {
    layout.texts.push({ id: at.id, x, y, width: at.width, text: at.text, title: at.title, word: at.word, folds: at.folds, folded: at.folded, own: at.own, below: at.below });
    for (const child of at.children) {
      const childX = x + child.x;
      const bottom = y + LEVEL - 15;
      if (at.triangle) {
        layout.triangles.push({ id: child.id, points: `${x},${y + 5} ${childX - child.width / 2},${bottom} ${childX + child.width / 2},${bottom}` });
      } else {
        layout.edges.push({ id: child.id, x1: x, y1: y + 5, x2: childX, y2: bottom });
      }
      draw(child, childX, y + LEVEL);
    }
  };
  draw(tree, PAD - left, PAD + 12);
  layout.width = right - left + 2 * PAD;
  layout.height = depth * LEVEL + 2 * PAD + 16;
  return layout;
}

function titleOf(node: CNode, folds: boolean, folded: boolean, lexical: boolean): string {
  const maps = `c${node.id}${node.phi ? `, f${node.phi}` : ''}`;
  if (!folds) return maps;
  return `${maps}: ${lexical ? (folded ? 'show the morphemes' : 'hide the morphemes') : (folded ? 'show the tree' : 'fold to the words')}`;
}

/** Sets every child's x relative to its mother, siblings as close as their subtrees allow.
 *  Returns the subtree's outline: its leftmost and rightmost point on each level. */
function place(at: Box): { left: number; right: number }[] {
  const outline: { left: number; right: number }[] = [];
  at.children.forEach((child, index) => {
    const below = place(child);
    let x = 0;
    if (index > 0) {
      x = Math.max(...below.map((level, i) => outline[i] ? outline[i].right + GAP - level.left : -Infinity));
    }
    child.x = x;
    below.forEach((level, i) => {
      const known = outline[i];
      outline[i] = { left: Math.min(known?.left ?? Infinity, x + level.left), right: Math.max(known?.right ?? -Infinity, x + level.right) };
    });
  });
  if (at.children.length) {
    const middle = (at.children[0].x + at.children[at.children.length - 1].x) / 2;
    at.children.forEach(child => child.x -= middle);
    outline.forEach(level => { level.left -= middle; level.right -= middle; });
  }
  return [{ left: -at.width / 2, right: at.width / 2 }, ...outline];
}
