/**
 * A grammar in a Redis grammar store, as the grammar loader, the views and sessions carry
 * it: one string where a disk grammar has its path, so nothing that stores a grammar path
 * needs another field.
 *
 *     store:grammars/dev/glue-basic-drt.lfg.glue@r79
 *
 * `@r<revision>` names the store revision it was loaded at; without it the reference means
 * "the store's current revision" (a fresh selection). See xleplusglue
 * docs/plans/GRAMMAR_STORE_PLAN.md.
 */

import { FileTree, GrammarStoreContent, GrammarStoreManifest } from '../models/models';

export interface StoreGrammarRef {
  store: string;
  path: string;
  revision: number | null;
}

const PREFIX = 'store:';
const REF = /^store:([A-Za-z0-9_-]+)\/(.+?)(?:@r(\d+))?$/;
/** Where LiGER's /use_stored_grammar writes a revision (GrammarStoreMaterializer). */
const COPY = /(?:^|\/)grammar_store_cache\/([A-Za-z0-9_-]+)\/r(\d+)\/(.+)$/;

export function isStoreRef(value: string | null | undefined): boolean {
  return !!value && value.startsWith(PREFIX);
}

export function parseStoreRef(value: string | null | undefined): StoreGrammarRef | null {
  const match = value ? REF.exec(value) : null;
  if (!match) return null;
  return { store: match[1], path: match[2], revision: match[3] === undefined ? null : Number(match[3]) };
}

export function formatStoreRef(ref: StoreGrammarRef): string {
  return `${PREFIX}${ref.store}/${ref.path}${ref.revision === null ? '' : `@r${ref.revision}`}`;
}

/** The path LiGER parses a store grammar from, relative like "./grammars/...". */
export function storeCopyPath(ref: StoreGrammarRef & { revision: number }): string {
  return `./grammar_store_cache/${ref.store}/r${ref.revision}/${ref.path}`;
}

/** The file LiGER loads for a grammar the loader holds: a store reference's copy, or the
 *  path itself. For comparing with what LiGER reports it parsed with. */
export function grammarFilePath(value: string): string {
  const ref = parseStoreRef(value);
  return ref && ref.revision !== null ? storeCopyPath({ ...ref, revision: ref.revision }) : value;
}

/** The store reference behind a path LiGER reports, when it is a store copy. */
export function storeRefOfCopy(path: string | null | undefined): StoreGrammarRef | null {
  const match = path ? COPY.exec(path.replace(/\\/g, '/')) : null;
  return match ? { store: match[1], revision: Number(match[2]), path: match[3] } : null;
}

/** The store the interface reads grammars from unless told otherwise. */
export const DEFAULT_GRAMMAR_STORE = 'grammars';

/** Where in a path the checkout's grammars/ folder starts: "./grammars/x", "/abs/liger/./grammars/x". */
const DISK_GRAMMARS = /(?:^|\/)grammars\/(.+)$/;

/** The store reference standing in for a disk grammar path (the interface loads grammars
 *  from the store only, GRAMMAR_STORE_PLAN.md Stage 6): the same path in the store's
 *  current revision. A LiGER store copy keeps its revision. Null for a path outside
 *  grammars/. */
export function storeRefOfDiskPath(path: string | null | undefined, store = DEFAULT_GRAMMAR_STORE): StoreGrammarRef | null {
  if (!path || isStoreRef(path)) return null;
  const copy = storeRefOfCopy(path);
  if (copy) return copy;
  const match = DISK_GRAMMARS.exec(path.replace(/\\/g, '/'));
  if (!match) return null;
  const parts = match[1].split('/').filter(part => part !== '' && part !== '.');
  return parts.length && !parts.includes('..') ? { store, path: parts.join('/'), revision: null } : null;
}

/** The store file behind a path in a store copy, ".." resolved (a config lists "../dicts/x"
 *  as ".../liger/../dicts/x"). Null outside a store copy. */
export function storeFileOf(path: string | null | undefined): (StoreGrammarRef & { revision: number }) | null {
  const ref = storeRefOfCopy(path);
  if (!ref || ref.revision === null) return null;
  const parts: string[] = [];
  for (const part of ref.path.split('/')) {
    if (part === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else if (part && part !== '.') {
      parts.push(part);
    }
  }
  return { store: ref.store, path: parts.join('/'), revision: ref.revision };
}

/** Whether two paths are the same store file, in whichever copies; outside the store, the
 *  same path. */
export function sameStoreFile(a: string | null | undefined, b: string | null | undefined): boolean {
  const [left, right] = [storeFileOf(a), storeFileOf(b)];
  return left && right ? left.store === right.store && left.path === right.path : !!a && a === b;
}

/** A UD model's LiGER files: its folder in the store, ud/<model>. LiGER copies it, but there
 *  is no XLE grammar in it to load. */
export function udGrammarPath(model: string): string {
  return formatStoreRef({ store: DEFAULT_GRAMMAR_STORE, path: `ud/${model}`, revision: null });
}

/** Whether a grammar path, or a LiGER file's, is a UD model's: as a store reference, in a
 *  store copy, or as the disk path older sessions stored. */
export function isUdPath(value: string | null | undefined): boolean {
  const ref = parseStoreRef(value) ?? storeRefOfDiskPath(value);
  return !!ref && ref.path.startsWith('ud/');
}

/** Whether a listed file or folder belongs to the UD models: the store's ud folder itself, or
 *  anything below it. */
export function isUdEntry(path: string): boolean {
  return isUdPath(`${path.replace(/\/+$/, '')}/x`);
}

/** The root of the store copy a path lies in ("…/grammar_store_cache/grammars/r12"), or null. */
export function storeCopyRootOf(path: string | null | undefined): string | null {
  const match = path ? /^(.*?(?:^|\/)grammar_store_cache\/[A-Za-z0-9_-]+\/r\d+)(?:\/|$)/.exec(path.replace(/\\/g, '/')) : null;
  return match ? match[1] : null;
}

/** A LiGER file of a session (its rule set, a rule file) moved into the store copy `root`:
 *  a file of another revision's copy, or of the checkout's grammars/, becomes the same file
 *  of this copy. Null for a file that is neither (left where it is). */
export function rebaseOntoCopy(path: string | null | undefined, root: string): string | null {
  if (!path) return null;
  const ref = storeRefOfCopy(path) ?? storeRefOfDiskPath(path);
  return ref ? `${root.replace(/\/+$/, '')}/${ref.path}` : null;
}

/** For status lines and reports: "dev/x.lfg.glue (store grammars, r79)" or the path. */
export function describeGrammar(value: string | null | undefined): string {
  if (!value) return '';
  const ref = parseStoreRef(value) ?? storeRefOfCopy(value);
  if (!ref) return value;
  return `${ref.path} (store ${ref.store}${ref.revision === null ? '' : `, r${ref.revision}`})`;
}

/** An XLE grammar's main file: it has a CONFIG section ("DEMO ENGLISH CONFIG (1.0)"). */
const CONFIG_HEADER = /^[ \t]*\S+[ \t]+\S+[ \t]+CONFIG[ \t]*\(/m;

/** The store files that may be a grammar's main file: .lfg.glue, and .lfg without a
 *  .lfg.glue beside it (LiGER generates those). Which of them are is in their text. */
export function grammarCandidates(manifest: GrammarStoreManifest): string[] {
  const live = Object.entries(manifest.files)
    .filter(([, entry]) => !entry.deleted && entry.kind === 'text')
    .map(([path]) => path);
  const present = new Set(live);
  return live
    .filter(path => path.endsWith('.lfg.glue') || (path.endsWith('.lfg') && !present.has(path + '.glue')))
    .sort();
}

/** The UD folders of a store, ud/<name>, that hold a LiGER config: each a set of UD rules. A
 *  folder named after a Stanza model (en) or after one and a name (en-toy) parses with that
 *  model (`stanzaModelOf`). */
export function udFolders(manifest: GrammarStoreManifest): string[] {
  const folders = new Set<string>();
  for (const [path, entry] of Object.entries(manifest.files)) {
    const match = /^ud\/([^/]+)\/.*\.liger\.yaml$/.exec(path);
    if (match && !entry.deleted) folders.add(match[1]);
  }
  return [...folders].sort();
}

/** Of the candidates' texts, the grammars' main files. */
export function grammarMains(texts: Record<string, GrammarStoreContent | { text: string } | null | undefined>): string[] {
  return Object.entries(texts)
    .filter(([, content]) => !!content && 'text' in content && CONFIG_HEADER.test(content.text))
    .map(([path]) => path)
    .sort();
}

/** Paths as a folder tree for the pickers (grammar loader, grammar explorer). */
export function pathTree(paths: string[]): FileTree[] {
  const root: FileTree[] = [];
  for (const path of [...paths].sort()) {
    const parts = path.split('/');
    let level = root;
    parts.forEach((name, i) => {
      const nodePath = parts.slice(0, i + 1).join('/');
      const isDirectory = i < parts.length - 1;
      let node = level.find(n => n.name === name && n.isDirectory === isDirectory);
      if (!node) {
        node = { name, path: nodePath, isDirectory, children: [] };
        level.push(node);
      }
      level = node.children;
    });
  }
  return root;
}
