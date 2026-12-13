import { FFact, isCompound, Term, variableOf, XleSyntax } from './xle-prolog';

/** Which attributes are drawn: all but CHECK, as XLE shows them; all; PRED and what leads to one. */
export type FFeatures = 'default' | 'all' | 'preds';

export const F_FEATURES: ReadonlyArray<{ value: FFeatures; label: string }> = [
  { value: 'default', label: 'Without CHECK' },
  { value: 'all', label: 'All features' },
  { value: 'preds', label: 'PREDs only' },
];

export interface FArgument { id: string; pred: string; }
export type FValue =
  | { kind: 'atom'; text: string }
  | { kind: 'pred'; name: string; args: FArgument[]; nonArgs: FArgument[] }
  /** A structure drawn elsewhere already: only its index and PRED. */
  | { kind: 'reference'; id: string; pred: string }
  | { kind: 'structure'; structure: FStructure };
export interface FStructure {
  id: string;
  attributes: { name: string; value: FValue }[];
  /** The elements, if it is a set. */
  elements: FValue[];
}

/** The variable that stands for a variable's structure, after XLE's equalities: the lower
 *  number of two, so the root stays 0. */
export function fEquivalence(syntax: XleSyntax): (id: string) => string {
  const same = new Map<string, string>();
  const find = (id: string): string => {
    while (same.has(id)) id = same.get(id)!;
    return id;
  };
  for (const { of, attribute, value } of syntax.facts) {
    const other = variableOf(value);
    if (attribute !== undefined || other === null) continue;
    const [a, b] = [find(of), find(other)].sort((x, y) => Number(x) - Number(y));
    if (a !== b) same.set(b, a);
  }
  return find;
}

/** The f-structure of an analysis, from the root down. A structure reached twice (a shared
 *  subject, a cycle) is drawn the first time and referred to after that. */
export function fStructureOf(syntax: XleSyntax, features: FFeatures = 'default'): FStructure | null {
  const find = fEquivalence(syntax);
  const attributesOf = new Map<string, FFact[]>();
  const valueOf = new Map<string, Term>();
  for (const fact of syntax.facts) {
    const of = find(fact.of);
    if (fact.attribute !== undefined) attributesOf.set(of, [...attributesOf.get(of) ?? [], fact]);
    else if (variableOf(fact.value) === null) valueOf.set(of, fact.value);
  }
  const elementsOf = new Map<string, Term[]>();
  for (const { of, value } of syntax.members) elementsOf.set(find(of), [...elementsOf.get(find(of)) ?? [], value]);

  const resolved = (term: Term): Term => {
    const id = variableOf(term);
    return id === null ? term : valueOf.get(find(id)) ?? term;
  };
  const predOf = (id: string): string => {
    const pred = attributesOf.get(id)?.find(fact => fact.attribute === 'PRED');
    return pred ? nameOf(resolved(pred.value)) : '';
  };
  const argumentsOf = (terms: Term | undefined): FArgument[] => (Array.isArray(terms) ? terms : []).map(term => {
    const id = variableOf(term);
    return id === null ? { id: '', pred: nameOf(term) } : { id: find(id), pred: predOf(find(id)) };
  });

  const hasPred = new Map<string, boolean>();
  const leadsToPred = (term: Term): boolean => {
    const id = variableOf(resolved(term));
    if (id === null) return false;
    const at = find(id);
    if (!hasPred.has(at)) {
      hasPred.set(at, false);
      hasPred.set(at, (attributesOf.get(at) ?? []).some(fact => fact.attribute === 'PRED' || leadsToPred(fact.value))
        || (elementsOf.get(at) ?? []).some(leadsToPred));
    }
    return hasPred.get(at)!;
  };
  const shown = (fact: FFact): boolean => features === 'all'
    || (features === 'preds' ? fact.attribute === 'PRED' || leadsToPred(fact.value) : fact.attribute !== 'CHECK');

  const drawn = new Set<string>();
  const value = (term: Term): FValue => {
    const known = resolved(term);
    const id = variableOf(known);
    if (id !== null) {
      const at = find(id);
      return drawn.has(at) ? { kind: 'reference', id: at, pred: predOf(at) } : { kind: 'structure', structure: structure(at) };
    }
    if (isCompound(known) && known.name === 'semform') {
      return { kind: 'pred', name: nameOf(known), args: argumentsOf(known.args[2]), nonArgs: argumentsOf(known.args[3]) };
    }
    return { kind: 'atom', text: nameOf(known) };
  };
  const structure = (id: string): FStructure => {
    drawn.add(id);
    const facts = (attributesOf.get(id) ?? []).filter(shown);
    const isStructure = (fact: FFact) => variableOf(resolved(fact.value)) !== null;
    const ordered = [
      ...facts.filter(fact => fact.attribute === 'PRED'),
      ...facts.filter(fact => fact.attribute !== 'PRED' && isStructure(fact)),
      ...facts.filter(fact => fact.attribute !== 'PRED' && !isStructure(fact)),
    ];
    const elements = (elementsOf.get(id) ?? []).filter(term => features !== 'preds' || leadsToPred(term));
    return {
      id,
      attributes: ordered.map(fact => ({ name: fact.attribute!, value: value(fact.value) })),
      elements: elements.map(value),
    };
  };

  return syntax.facts.length || syntax.members.length ? structure(find('0')) : null;
}

function nameOf(term: Term): string {
  if (Array.isArray(term)) return `[${term.map(nameOf).join(', ')}]`;
  if (!isCompound(term)) return term;
  return term.name === 'semform' ? nameOf(term.args[0]) : `${term.name}(${term.args.map(nameOf).join(', ')})`;
}
