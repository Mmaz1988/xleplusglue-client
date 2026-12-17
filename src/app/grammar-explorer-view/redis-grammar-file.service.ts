import { Injectable } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, firstValueFrom } from 'rxjs';
import { GrammarFileService, type PickedGrammar, type RuleSet } from 'xle-grammar-explorer';

import { DataService } from '../data.service';
import { GrammarStoreManifest } from '../models/models';
import { formatStoreRef, parseStoreRef } from '../liger-workspace/grammar-store-ref';
import { configsOfGrammar, isLigerConfig, ligerRuleSet } from './liger-rule-sets';

/** The files the explorer indexes, as its own local service lists them. */
const EXPLORER_FILE = /\.(lfg|lfg\.glue|lfg\.NOENCRYPT)$/;

/**
 * The grammar explorer's files, kept in a Redis grammar store (xleplusglue
 * docs/plans/GRAMMAR_STORE_PLAN.md) instead of on a disk the browser cannot reach.
 *
 * The explorer's `directory` input names either a whole store (`grammars`) or one grammar in
 * it (`store:grammars/demo/x/main.lfg.glue`, grammar-store-ref.ts). For a grammar, the
 * workspace is the folder holding its main file, subfolders included, and the explorer
 * shows that grammar (PickedGrammar.opened). Paths stay the store's own, so the editor names
 * every file as the store and disk do. Every save names
 * the sha256 of the text it replaces, so a file changed meanwhile (by tools/grammar_sync.py
 * pulling a disk edit up, or another tab) is refused rather than overwritten.
 */
/** The store's files as they are now: not the deleted ones, which a manifest keeps. */
export function liveFiles(manifest: GrammarStoreManifest | undefined): string[] {
  return Object.entries(manifest?.files ?? {}).filter(([, entry]) => !entry.deleted).map(([path]) => path);
}

@Injectable()
export class RedisGrammarFileService extends GrammarFileService {
  available = false;
  chooseEither = false;
  override readonly canPick = false;
  override readonly unavailableMessage =
    'The storage service is not reachable, so the grammar store cannot be opened; see the Services page.';

  store = '';
  manifest?: GrammarStoreManifest;
  /** The opened grammar's main file, or the config of a rule set opened without a grammar. */
  private grammar = '';
  private files: string[] = [];
  private cache = new Map<string, string>();
  /** The sha256 of each file's text as last read or saved here: the base of the next save. */
  private shas = new Map<string, string>();
  private prefetched = false;

  constructor(private data: DataService) {
    super();
  }

  async probe(): Promise<boolean> {
    try {
      await firstValueFrom(this.data.grammarStores());
      this.available = true;
    } catch {
      this.available = false;
    }
    return this.available;
  }

  async pick(): Promise<PickedGrammar | undefined> {
    throw new Error('Grammars here come from the grammar store; there is nothing to choose.');
  }

  async useWorkspace(workspace: string): Promise<PickedGrammar> {
    const grammar = parseStoreRef(workspace);
    const store = grammar?.store ?? workspace;
    const folder = grammar && grammar.path.includes('/') ? grammar.path.slice(0, grammar.path.lastIndexOf('/') + 1) : '';
    this.store = store;
    this.manifest = await firstValueFrom(this.data.grammarStoreManifest(store));
    this.files = Object.entries(this.manifest.files)
      .filter(([path, entry]) => !entry.deleted && entry.kind === 'text' && EXPLORER_FILE.test(path)
        && path.startsWith(folder))
      .map(([path]) => path)
      .sort();
    this.grammar = grammar?.path ?? '';
    const ruleSet = isLigerConfig(this.grammar);
    if (ruleSet) this.files = [];  // rules without a grammar: nothing to index
    if (grammar && !(ruleSet ? this.live : this.files).includes(grammar.path)) {
      throw new Error(`${grammar.path} is not in the grammar store '${store}'.`);
    }
    this.cache.clear();
    this.shas.clear();
    this.prefetched = false;
    return {
      name: grammar ? grammar.path.slice(folder.length) : store,
      // Per grammar, so the explorer's remembered layout and open files are per grammar.
      root: grammar ? formatStoreRef({ ...grammar, revision: null }) : store,
      opened: grammar?.path,
      source: { listFiles: () => this.listFiles(), readFile: (path) => this.readFile(path) },
    };
  }

  /** The LiGER rule sets of the opened grammar, or the opened rule set itself. */
  override async ruleSets(): Promise<RuleSet[]> {
    const live = this.live;
    const configs = isLigerConfig(this.grammar) ? [this.grammar] : configsOfGrammar(this.grammar, live);
    const present = new Set(live);
    const sets: RuleSet[] = [];
    for (const config of this.grammar ? configs : []) {
      sets.push(ligerRuleSet(config, await this.readFile(config), path => present.has(path)));
    }
    return sets;
  }

  private get live(): string[] {
    return liveFiles(this.manifest);
  }

  async listFiles(): Promise<string[]> {
    return [...this.files];
  }

  async readFile(path: string): Promise<string> {
    const cached = this.cache.get(path);
    if (cached !== undefined) return cached;
    // Indexing reads every file first: one request for the lot, then single misses.
    const wanted = this.prefetched ? [path] : [...new Set([path, ...this.files])];
    this.prefetched = true;
    await this.fetch(wanted);
    const got = this.cache.get(path);
    if (got === undefined) throw new Error(`${path} is not in the grammar store '${this.store}'.`);
    return got;
  }

  async reread(path: string): Promise<string> {
    this.cache.delete(path);
    await this.fetch([path]);
    const got = this.cache.get(path);
    if (got === undefined) throw new Error(`${path} is not in the grammar store '${this.store}'.`);
    return got;
  }

  async writeFile(path: string, text: string): Promise<void> {
    const base = this.shas.get(path) ?? null;
    const written = await this.storeCall(path, this.data.writeGrammarStoreFile(this.store, path, text, base));
    this.cache.set(path, text);
    this.shas.set(path, written.sha256);
  }

  async createFile(path: string, contents: string): Promise<void> {
    const written = await this.storeCall(path, this.data.writeGrammarStoreFile(this.store, path, contents, null));
    this.cache.set(path, contents);
    this.shas.set(path, written.sha256);
    if (!this.files.includes(path)) this.files = [...this.files, path].sort();
  }

  async exists(path: string): Promise<boolean> {
    const manifest = await firstValueFrom(this.data.grammarStoreManifest(this.store));
    const entry = manifest.files[path];
    return !!entry && !entry.deleted;
  }

  async deleteFile(path: string): Promise<void> {
    await this.storeCall(path, this.data.deleteGrammarStoreFile(this.store, path, await this.baseOf(path)));
    this.cache.delete(path);
    this.shas.delete(path);
    this.files = this.files.filter((p) => p !== path);
  }

  async renameFile(from: string, to: string): Promise<void> {
    await this.storeCall(from, this.data.renameGrammarStoreFile(this.store, from, to, await this.baseOf(from)));
    const text = this.cache.get(from);
    const sha = this.shas.get(from);
    this.cache.delete(from);
    this.shas.delete(from);
    if (text !== undefined) this.cache.set(to, text);
    if (sha !== undefined) this.shas.set(to, sha);
    this.files = [...this.files.filter((p) => p !== from), to].sort();
  }

  private async fetch(paths: string[]): Promise<void> {
    const { files } = await firstValueFrom(this.data.readGrammarStore(this.store, paths));
    for (const [path, content] of Object.entries(files ?? {})) {
      if (!content || !('text' in content)) continue;
      this.cache.set(path, content.text);
      this.shas.set(path, content.sha256);
    }
  }

  /** The sha a delete or rename is based on: as read here, else as the store has it now. */
  private async baseOf(path: string): Promise<string> {
    const known = this.shas.get(path);
    if (known) return known;
    const manifest = await firstValueFrom(this.data.grammarStoreManifest(this.store));
    const sha = manifest.files[path]?.sha256;
    if (!sha) throw new Error(`${path} is not in the grammar store '${this.store}'.`);
    return sha;
  }

  /** A store call, with a refusal (409) turned into what it means for the user. */
  private async storeCall<T>(path: string, call: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(call);
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 409) {
        throw new Error(
          `${path} was changed in the grammar store since it was opened here (by tools/grammar_sync.py ` +
          'or another tab), and was not saved. Revert loads the store\'s version; Undo then brings ' +
          'your edit back, and saving it replaces the other.');
      }
      if (error instanceof HttpErrorResponse && error.status === 0) {
        throw new Error('The storage service is not reachable; nothing was saved.');
      }
      if (error instanceof HttpErrorResponse) {
        const detail = typeof error.error?.detail === 'string' ? error.error.detail : error.message;
        throw new Error(`The grammar store refused ${path}: ${detail}`);
      }
      throw error;
    }
  }
}
