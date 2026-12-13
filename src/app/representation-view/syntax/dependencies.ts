import { LigerStructure } from '../../models/models';

export interface Word { id: string; text: string; pos: string; start: number; }
/** Positions in the sentence's `words`; the root's head is null. */
export interface Dependency { head: number | null; dependent: number; relation: string; }
export interface Dependencies { words: Word[]; dependencies: Dependency[]; }

/** The relations of Universal Dependencies v2. */
const RELATIONS = new Set(('acl advcl advmod amod appos aux case cc ccomp clf compound conj cop csubj dep det discourse '
  + 'dislocated expl fixed flat goeswith iobj list mark nmod nsubj nummod nsubj obj obl orphan parataxis punct '
  + 'reparandum root vocative xcomp').split(' '));

/** A UD parse's words and dependencies, as the parser gave them: facts that rules added are
 *  annotations, not read here. Null for a structure without words (an XLE parse). */
export function dependenciesOf(structure: LigerStructure | null | undefined): Dependencies | null {
  const facts = structure?.constraints ?? [];
  const words = new Map<string, Word>();
  const word = (id: string): Word => {
    if (!words.has(id)) words.set(id, { id, text: '', pos: '', start: Infinity });
    return words.get(id)!;
  };
  for (const fact of facts) {
    const value = String(fact.targetNode);
    if (fact.relationLabel === 'TEXT') word(fact.sourceNode).text = value;
    else if (fact.relationLabel === 'UPOS') word(fact.sourceNode).pos = value;
    else if (fact.relationLabel === 'start') word(fact.sourceNode).start = Number(value.replace(/\D+/g, ''));
  }
  const ordered = [...words.values()].filter(item => item.text)
    .sort((a, b) => a.start - b.start || numberOf(a.id) - numberOf(b.id));
  if (!ordered.length || !ordered.some(item => item.pos)) return null;

  const at = new Map(ordered.map((item, index) => [item.id, index]));
  const dependencies: Dependency[] = [];
  for (const fact of facts) {
    const relation = fact.relationLabel.toLowerCase();
    const dependent = at.get(String(fact.targetNode));
    if (dependent === undefined || !RELATIONS.has(relation.split(/[:_]/)[0])) continue;
    const head = at.get(fact.sourceNode) ?? null;
    if (head === null && relation !== 'root') continue;
    dependencies.push({ head, dependent, relation });
  }
  return { words: ordered, dependencies };
}

const numberOf = (id: string): number => Number(id.replace(/\D+/g, '')) || 0;

export interface ArcLayout {
  width: number;
  height: number;
  words: { id: string; x: number; width: number; text: string; pos: string }[];
  arcs: { id: string; path: string; arrow: string; label: string; labelX: number; labelY: number; title: string }[];
  /** The baseline of the words. */
  wordY: number;
}

const STEP = 30;
const PAD = 12;
const SPREAD = 9;
const ROUND = 10;

/** Words in a row, arcs from head to dependent above them, as in spaCy's displaCy: an arc lies
 *  above those it spans. */
export function layoutArcs({ words, dependencies }: Dependencies, measure: (text: string) => number): ArcLayout {
  const arcs = dependencies.filter(arc => arc.head !== null).map(arc => ({
    ...arc, from: Math.min(arc.head!, arc.dependent), to: Math.max(arc.head!, arc.dependent), level: 1,
  })).sort((a, b) => (a.to - a.from) - (b.to - b.from) || a.from - b.from);
  arcs.forEach((arc, index) => {
    for (const lower of arcs.slice(0, index)) {
      if (lower.from < arc.to && arc.from < lower.to) arc.level = Math.max(arc.level, lower.level + 1);
    }
  });

  // Wide enough for the words and, between two neighbours, for their own arc's label.
  const widths = words.map(word => Math.max(measure(word.text), measure(word.pos)) + 18);
  const x: number[] = [];
  words.forEach((_, i) => {
    if (i === 0) { x.push(PAD + widths[0] / 2); return; }
    const label = Math.max(0, ...arcs.filter(arc => arc.from === i - 1 && arc.to === i).map(arc => measure(arc.relation) + 2 * SPREAD + 12));
    x.push(x[i - 1] + Math.max((widths[i - 1] + widths[i]) / 2, label));
  });

  const top = Math.max(1, ...arcs.map(arc => arc.level)) + 1;
  const base = PAD + top * STEP;
  const layout: ArcLayout = {
    width: (x[x.length - 1] ?? 0) + (widths[widths.length - 1] ?? 0) / 2 + PAD,
    height: base + 48 + PAD,
    wordY: base + 20,
    words: words.map((word, i) => ({ id: word.id, x: x[i], width: widths[i] - 18, text: word.text, pos: word.pos })),
    arcs: [],
  };
  const arrow = (at: number) => `M ${at - 4} ${base - 7} L ${at + 4} ${base - 7} L ${at} ${base} Z`;
  for (const arc of arcs) {
    const y = base - arc.level * STEP;
    const left = x[arc.from] + SPREAD;
    const right = x[arc.to] - SPREAD;
    layout.arcs.push({
      id: `${arc.head}-${arc.dependent}-${arc.relation}`,
      path: `M ${left} ${base} V ${y + ROUND} Q ${left} ${y} ${left + ROUND} ${y} H ${right - ROUND} Q ${right} ${y} ${right} ${y + ROUND} V ${base}`,
      arrow: arrow(arc.dependent === arc.from ? left : right),
      label: arc.relation, labelX: (left + right) / 2, labelY: y - 4,
      title: `${words[arc.head!].text} → ${words[arc.dependent].text}: ${arc.relation}`,
    });
  }
  for (const { dependent } of dependencies.filter(arc => arc.head === null)) {
    const y = base - top * STEP + 14;
    layout.arcs.push({
      id: `root-${dependent}`, path: `M ${x[dependent]} ${y} V ${base}`, arrow: arrow(x[dependent]),
      label: 'root', labelX: x[dependent], labelY: y - 4, title: `root: ${words[dependent].text}`,
    });
  }
  return layout;
}
