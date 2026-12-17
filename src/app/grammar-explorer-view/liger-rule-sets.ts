import type { RuleSet } from 'xle-grammar-explorer';

/** The LiGER rule sets in a grammar store, as the explorer shows them. Which files are whose
 *  follows LiGER (LigerConfigLoader, GrammarConfigs): a grammar's configs lie in its folder or in
 *  its liger/ folder, and a config names files relative to itself. */

const CONFIG = /\.liger\.ya?ml$/i;

/** A config's fields, in the order LiGER applies them, and the language of their files. */
const FIELDS = { semantics: 'liger', pragmatics: 'liger', lexica: 'text', axioms: 'tptp' } as const;
type Field = keyof typeof FIELDS;

const folderOf = (path: string): string => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';

export function isLigerConfig(path: string): boolean {
  return CONFIG.test(path);
}

export function configsOfGrammar(grammar: string, paths: string[]): string[] {
  const folder = folderOf(grammar);
  const places = [folder, folder ? `${folder}/liger` : 'liger'];
  return paths.filter(path => isLigerConfig(path) && places.includes(folderOf(path))).sort();
}

/** The configs no grammar has beside it: a UD model's, or rules uploaded on their own. */
export function configsWithoutGrammar(paths: string[], grammars: string[]): string[] {
  const owned = new Set(grammars.flatMap(grammar => configsOfGrammar(grammar, paths)));
  return paths.filter(path => isLigerConfig(path) && !owned.has(path)).sort();
}

/** The files a config lists, by field. It is YAML, of which a config uses lists of paths
 *  ("- a" below the field, or [a, b] beside it); anything else is LiGER's to refuse. */
export function parseLigerConfig(text: string): Partial<Record<Field, string[]>> {
  const fields: Partial<Record<Field, string[]>> = {};
  let field: Field | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/(^|\s)#.*$/, '').trimEnd();
    if (!line.trim()) continue;
    const head = /^([A-Za-z]+)\s*:\s*(.*)$/.exec(line);
    if (head) {
      field = Object.hasOwn(FIELDS, head[1]) ? head[1] as Field : null;
      if (!field) continue;
      const inline = /^\[(.*)\]$/.exec(head[2]);
      fields[field] = inline ? inline[1].split(',').map(unquoted).filter(Boolean) : [];
      continue;
    }
    const item = /^\s*-\s+(.+)$/.exec(line);
    if (item && field) fields[field]!.push(unquoted(item[1]));
  }
  return fields;
}

export function ligerRuleSet(config: string, text: string, exists: (path: string) => boolean): RuleSet {
  const listed = parseLigerConfig(text);
  return {
    kind: 'LiGER', path: config, language: 'yaml',
    sections: (Object.keys(FIELDS) as Field[]).filter(field => listed[field]).map(field => ({
      name: field, language: FIELDS[field],
      files: listed[field]!.map(entry => {
        const path = resolve(folderOf(config), entry);
        return { path, missing: !exists(path) };
      }),
    })),
  };
}

function unquoted(value: string): string {
  return value.trim().replace(/^(["'])(.*)\1$/, '$2');
}

function resolve(folder: string, relative: string): string {
  const parts: string[] = [];
  for (const part of [...folder.split('/'), ...relative.split('/')]) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}
