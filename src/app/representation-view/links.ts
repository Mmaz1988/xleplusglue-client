import { LigerStructure } from '../models/models';
import { fEquivalence } from './syntax/f-structure';
import { CNode, XleSyntax } from './syntax/xle-prolog';

/** What the mouse is on, in a pane. `sentence` is the sentence's position in that pane.
 *  - c: c-structure nodes; `own` are the node's own (its f-structure), `below` all it covers
 *    (its meaning constructors);
 *  - f: an f-structure;
 *  - word: a word of a UD parse;
 *  - source: proof steps, by the source indices of the meaning constructors they use. */
export type Pointer =
  | { kind: 'c'; sentence: number; own: string[]; below: string[] }
  | { kind: 'f'; sentence: number; id: string }
  | { kind: 'word'; sentence: number; id: string }
  | { kind: 'source'; sources: number[] };

/** What lights up: nodes, f-structures and words as `linkKey`s, proof leaves by source index. */
export interface Linked {
  c: ReadonlySet<string>;
  f: ReadonlySet<string>;
  words: ReadonlySet<string>;
  sources: ReadonlySet<number>;
}

export const linkKey = (sentence: number, id: string): string => `${sentence}:${id}`;

/** A sentence as the panes draw it: XLE's c- and f-structure (`xle`, at `pane` in those panes)
 *  or a UD parse (at `pane` among the dependencies); `structure` is LiGER's graph of it. */
export interface LinkSentence {
  structure: LigerStructure | null;
  xle: XleSyntax | null;
  pane: number | null;
}

interface Entry {
  kind: 'xle' | 'ud';
  pane: number;
  /** What its source indices are moved by in a sequence; null if not known. */
  offset: number | null;
  size: number;
  /** c-structure node to its f-structure. */
  phi: Map<string, string>;
  /** Source index (the sentence's own) to its c-structure nodes or its word. */
  anchors: Map<number, string[]>;
}

const SYN_ID = /^i(\d+)$/;

/**
 * How the panes' elements link up: a c-structure node to its f-structure (XLE's `phi`), a meaning
 * constructor to the words it came from. A proof leaf names its constructor by source index, the
 * constructor's SYN-ID in LiGER's graph; from there XLE's path goes in_set > GLUE > g:: > cproj
 * to c-structure nodes, a UD parse's `ANCHOR` to a word. In a sequence a sentence's SYN-IDs are
 * moved past those of the sentences before it, as LiGER numbers them.
 */
export class Links {
  private constructor(private readonly entries: Entry[]) {}

  static of(sentences: LinkSentence[]): Links {
    const entries: Entry[] = [];
    let offset: number | null = 0;
    for (const { structure, xle, pane } of sentences) {
      const ud = !xle;
      const anchors = structure ? anchorsOf(structure, ud) : new Map<number, string[]>();
      const size = structure ? sizeOf(structure) : 0;
      if (pane !== null) {
        entries.push({ kind: ud ? 'ud' : 'xle', pane, offset, size, phi: xle ? phiOf(xle) : new Map(), anchors });
      }
      offset = structure && offset !== null ? offset + size : null;
    }
    return new Links(entries);
  }

  /** φ of every node, and the words of every constructor whose source index is known. */
  projections(): Projection[] {
    const result: Projection[] = [];
    for (const entry of this.entries) {
      entry.phi.forEach((fs, id) => result.push({ kind: 'phi', from: [linkKey(entry.pane, id)], to: linkKey(entry.pane, fs) }));
      if (entry.offset === null) continue;
      entry.anchors.forEach((anchors, local) => {
        if (anchors.length) result.push({ kind: 'source', from: anchors.map(id => linkKey(entry.pane, id)), to: local + entry.offset! });
      });
    }
    return result;
  }

  resolve(pointer: Pointer | null): Linked | null {
    if (!pointer) return null;
    const c = new Set<string>();
    const f = new Set<string>();
    const words = new Set<string>();
    const sources = new Set<number>();
    const add = (entry: Entry, local: number) => {
      if (entry.offset !== null) sources.add(local + entry.offset);
    };
    if (pointer.kind === 'source') {
      for (const source of pointer.sources) {
        sources.add(source);
        const entry = this.entries.find(at => at.offset !== null && source > at.offset && source <= at.offset + at.size);
        const anchors = entry?.anchors.get(source - entry.offset!) ?? [];
        for (const id of anchors) {
          if (entry!.kind === 'ud') {
            words.add(linkKey(entry!.pane, id));
          } else {
            c.add(linkKey(entry!.pane, id));
            const fs = entry!.phi.get(id);
            if (fs) f.add(linkKey(entry!.pane, fs));
          }
        }
      }
      return { c, f, words, sources };
    }
    const entry = this.entries.find(at => at.kind === (pointer.kind === 'word' ? 'ud' : 'xle') && at.pane === pointer.sentence);
    if (!entry) return { c, f, words, sources };
    const fromNodes = (nodes: Iterable<string>) => {
      const among = new Set(nodes);
      entry.anchors.forEach((anchors, local) => { if (anchors.some(id => among.has(id))) add(entry, local); });
    };
    if (pointer.kind === 'c') {
      pointer.own.forEach(id => {
        c.add(linkKey(entry.pane, id));
        const fs = entry.phi.get(id);
        if (fs) f.add(linkKey(entry.pane, fs));
      });
      fromNodes(pointer.below);
    } else if (pointer.kind === 'f') {
      f.add(linkKey(entry.pane, pointer.id));
      const nodes = [...entry.phi].filter(([, fs]) => fs === pointer.id).map(([id]) => id);
      nodes.forEach(id => c.add(linkKey(entry.pane, id)));
      fromNodes(nodes);
    } else {
      words.add(linkKey(entry.pane, pointer.id));
      fromNodes([pointer.id]);
    }
    return { c, f, words, sources };
  }
}

/** One line of a projection drawn whole: `from` and `to` are `linkKey`s, or source indices
 *  (`kind` 'source': from the words' keys to the meaning's parts). */
export interface Projection { kind: 'phi' | 'source'; from: string[]; to: string | number; }

/** Each c-structure node's f-structure, as the f-structure pane names it. */
function phiOf(xle: XleSyntax): Map<string, string> {
  const find = fEquivalence(xle);
  const phi = new Map<string, string>();
  const visit = (node: CNode): void => {
    if (node.phi) phi.set(node.id, find(node.phi));
    node.children.forEach(visit);
  };
  if (xle.root) visit(xle.root);
  return phi;
}

function factsOf(structure: LigerStructure) {
  return [...structure.constraints ?? [], ...structure.annotations ?? []]
    .map(fact => ({ from: fact.sourceNode, relation: fact.relationLabel, to: String(fact.targetNode) }));
}

/** The highest SYN-ID: what the next sentence's are moved by. */
function sizeOf(structure: LigerStructure): number {
  return Math.max(0, ...factsOf(structure).filter(fact => fact.relation === 'SYN-ID')
    .map(fact => Number(SYN_ID.exec(fact.to)?.[1] ?? 0)));
}

function anchorsOf(structure: LigerStructure, ud: boolean): Map<number, string[]> {
  const facts = factsOf(structure);
  const into = new Map<string, { from: string; relation: string }[]>();
  facts.forEach(fact => into.set(fact.to, [...into.get(fact.to) ?? [], fact]));
  const sources = (nodes: string[], relation: string) =>
    nodes.flatMap(node => (into.get(node) ?? []).filter(fact => fact.relation === relation).map(fact => fact.from));
  const anchors = new Map<number, string[]>();
  for (const fact of facts) {
    const index = SYN_ID.exec(fact.relation === 'SYN-ID' ? fact.to : '')?.[1];
    if (index === undefined) continue;
    const found = ud
      ? facts.filter(other => other.from === fact.from && other.relation === 'ANCHOR').map(other => other.to)
      : sources(sources(sources(sources([fact.from], 'in_set'), 'GLUE'), 'g::'), 'cproj').map(node => node.replace(/^c/, ''));
    anchors.set(Number(index), [...new Set(found)]);
  }
  return anchors;
}
