/** Reads XLE's Prolog output of one analysis. What is kept, and how the c- and f-structure views
 *  present it, follows ling-rest (https://github.com/FabianVollmer/ling-rest) by Fabian Vollmer,
 *  with his permission. */

export type Term = string | Compound | Term[];
export interface Compound { name: string; args: Term[]; }

/** A c-structure node, without XLE's binary branching: a node has all its daughters. */
export interface CNode {
  id: string;
  label: string;
  /** The f-structure it maps to (its variable). */
  phi?: string;
  children: CNode[];
  /** A terminal's word in the sentence; its label is what the lexicon or the morphology made of it. */
  word?: string;
}

/** One fact of the f-structure: `attribute` of `of` is `value`; without attribute, `of` is `value`. */
export interface FFact { of: string; attribute?: string; value: Term; }

export interface XleSyntax {
  sentence: string;
  root: CNode | null;
  facts: FFact[];
  /** Set membership: the set's variable and the element. */
  members: { of: string; value: Term }[];
}

export const isCompound = (term: Term | undefined): term is Compound =>
  typeof term === 'object' && !Array.isArray(term);

/** `var(7)` as "7"; null for anything else. */
export const variableOf = (term: Term | undefined): string | null =>
  isCompound(term) && term.name === 'var' && typeof term.args[0] === 'string' ? term.args[0] : null;

const TOKEN = /\s+|%[^\n]*|'((?:[^'\\]|\\[\s\S]|'')*)'|([()[\],])|([^\s()[\],'%]+)/y;

/** The first term of a Prolog text. Comments are skipped, quoted atoms unquoted. */
export function readTerm(text: string): Term {
  let at = 0;
  const next = (): { symbol?: string; atom?: string } => {
    while (at < text.length) {
      TOKEN.lastIndex = at;
      const match = TOKEN.exec(text);
      if (!match) break;
      at = TOKEN.lastIndex;
      if (match[1] !== undefined) return { atom: match[1].replace(/\\([\s\S])/g, '$1').replace(/''/g, "'") };
      if (match[2]) return { symbol: match[2] };
      if (match[3]) return { atom: match[3] };
    }
    if (at < text.length) throw new Error(`Unexpected "${text.slice(at, at + 20)}" in XLE's output`);
    return {};
  };
  let token = next();
  const list = (end: string): Term[] => {
    const items: Term[] = [];
    token = next();
    while (token.symbol !== end) {
      items.push(term());
      if (token.symbol === ',') token = next();
      else if (token.symbol !== end) throw new Error(`Expected "${end}" in XLE's output at ${at}`);
    }
    return items;
  };
  const term = (): Term => {
    if (token.symbol === '[') {
      const items = list(']');
      token = next();
      return items;
    }
    if (token.atom === undefined) throw new Error(`Unexpected ${token.symbol ? `"${token.symbol}"` : 'end'} in XLE's output at ${at}`);
    const name = token.atom;
    if (text[at] !== '(') {
      token = next();
      return name;
    }
    next();
    const args = list(')');
    token = next();
    return { name, args };
  };
  return term();
}

/** The analysis in `prolog`, which must be of one solution, not packed. Throws on anything else. */
export function readXleProlog(prolog: string): XleSyntax {
  const top = readTerm(prolog);
  if (!isCompound(top) || top.name !== 'fstructure' || top.args.length < 6) throw new Error('Not an XLE analysis');
  const [sentence, , choices, , constraints, tree] = top.args;
  if (Array.isArray(choices) && choices.length) throw new Error('A packed analysis; only single analyses are drawn');

  const syntax: XleSyntax = { sentence: String(sentence), root: null, facts: [], members: [] };
  for (const fact of factsOf(constraints)) {
    const [subject, value] = fact.args;
    if (fact.name === 'in_set') {
      const set = variableOf(value);
      if (set !== null) syntax.members.push({ of: set, value: subject });
    } else if (fact.name === 'eq') {
      const same = variableOf(subject);
      if (same !== null) {
        syntax.facts.push({ of: same, value });
      } else if (isCompound(subject) && subject.name === 'attr') {
        const of = variableOf(subject.args[0]);
        if (of !== null) syntax.facts.push({ of, attribute: String(subject.args[1]), value });
      }
      // proj(var, 'o::'): other projections (glue, optimality) are not part of the f-structure.
    }
  }
  syntax.root = treeOf(factsOf(tree));
  return syntax;
}

function factsOf(term: Term): Compound[] {
  return (Array.isArray(term) ? term : [])
    .map(cf => isCompound(cf) && cf.name === 'cf' ? cf.args[1] : undefined)
    .filter(isCompound);
}

function treeOf(facts: Compound[]): CNode | null {
  const words = new Map<string, string>();
  const phi = new Map<string, string>();
  const subtrees = new Map<string, { label: string; left: string; right: string }>();
  const terminals = new Map<string, { label: string; words: string[] }>();
  for (const { name, args } of facts) {
    const id = String(args[0]);
    if (name === 'surfaceform') words.set(id, String(args[1]));
    else if (name === 'phi') phi.set(id, variableOf(args[1]) ?? '');
    else if (name === 'subtree') subtrees.set(id, { label: String(args[1]), left: String(args[2]), right: String(args[3]) });
    else if (name === 'terminal') {
      terminals.set(id, { label: String(args[1]), words: Array.isArray(args[2]) ? args[2].map(String) : [] });
    }
  }
  const below = new Set([...subtrees.values()].flatMap(node => [node.left, node.right]));
  const root = [...subtrees.keys()].find(id => !below.has(id));

  const node = (id: string): CNode | null => {
    const terminal = terminals.get(id);
    if (terminal) {
      const word = terminal.words.map(form => words.get(form)).filter(form => form !== undefined).join(' ');
      return { id, label: terminal.label, phi: phi.get(id), word: word || terminal.label, children: [] };
    }
    const subtree = subtrees.get(id);
    return subtree ? { id, label: subtree.label, phi: phi.get(id), children: daughters(id) } : null;
  };
  // XLE grows a node one daughter at a time: `left` is the same node with the daughters before.
  const daughters = (id: string): CNode[] => {
    const result: CNode[] = [];
    for (let at = subtrees.get(id); at; at = subtrees.get(at.left)) {
      const daughter = node(at.right);
      if (daughter) result.unshift(daughter);
    }
    return result;
  };
  return root === undefined ? null : node(root);
}
