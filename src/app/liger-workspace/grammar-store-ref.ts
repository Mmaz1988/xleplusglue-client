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

/** For status lines and reports: "dev/x.lfg.glue (store grammars, r79)" or the path. */
export function describeGrammar(value: string | null | undefined): string {
  if (!value) return '';
  const ref = parseStoreRef(value) ?? storeRefOfCopy(value);
  if (!ref) return value;
  return `${ref.path} (store ${ref.store}${ref.revision === null ? '' : `, r${ref.revision}`})`;
}
