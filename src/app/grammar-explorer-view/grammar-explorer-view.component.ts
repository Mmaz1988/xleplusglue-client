import { Component, OnInit } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  GrammarFileService, WORKSPACE_STORAGE_PREFIX, WorkspaceStore, XLE_ORACLE_DISABLED, XleOracleService,
} from 'xle-grammar-explorer';

import { DataService } from '../data.service';
import { FileTree, GrammarStoreSummary } from '../models/models';
import { APP_DEFAULTS } from '../app-defaults';
import { formatStoreRef, pathTree } from '../liger-workspace/grammar-store-ref';
import { RedisGrammarFileService } from './redis-grammar-file.service';

/** The grammar shown last, per store, so the view opens on it again. */
const LAST_GRAMMAR_KEY = 'xleplusglue.grammar-explorer.grammar';

/**
 * The grammar explorer (../xle-grammar-explorer) over a Redis grammar store.
 *
 * Edits are saved to the store, not to disk; tools/grammar_sync.py moves them between the
 * store and the checkout's grammars/ folder (xleplusglue docs/plans/GRAMMAR_STORE_PLAN.md).
 * A grammar is picked from the store's folder tree (as in the grammar loader's Store
 * source); the explorer then opens that grammar's folder and shows that grammar. It is
 * rebuilt when another grammar or store is chosen or the store is reloaded, so it never
 * shows one grammar's files under another's name.
 */
@Component({
  selector: 'app-grammar-explorer-view',
  templateUrl: './grammar-explorer-view.component.html',
  styleUrls: ['./grammar-explorer-view.component.css'],
  // WorkspaceStore and XleOracleService are root-provided in the library; instances of
  // their own here are what make the two tokens below apply to this view only.
  providers: [
    RedisGrammarFileService,
    WorkspaceStore,
    XleOracleService,
    { provide: GrammarFileService, useExisting: RedisGrammarFileService },
    { provide: WORKSPACE_STORAGE_PREFIX, useValue: 'xleplusglue.grammar-explorer' },
    {
      provide: XLE_ORACLE_DISABLED,
      useValue: 'XLE cannot check against the grammar store from this view yet. To parse with this ' +
        'grammar, load it from the store (grammar loader, Store) in an analysis view.',
    },
  ],
})
export class GrammarExplorerViewComponent implements OnInit {
  static readonly DEFAULT_STORE = 'grammars';
  static readonly SYNC_COMMAND = 'python3 tools/grammar_sync.py sync';

  stores: GrammarStoreSummary[] = [];
  store = '';
  /** The shown grammar's main file, as a path in the store ('' until one is picked). */
  grammar = '';
  tree: FileTree[] = [];
  pickerOpen = false;
  /** Folders open in the picker. */
  expanded = new Set<string>();
  /** Bumped to rebuild the explorer on the same grammar. */
  generation = 0;
  loading = true;
  error = '';
  readonly syncCommand = GrammarExplorerViewComponent.SYNC_COMMAND;

  constructor(private data: DataService, readonly files: RedisGrammarFileService) {}

  async ngOnInit(): Promise<void> {
    await this.refreshStores();
    if (!this.store) {
      const preferred = this.stores.find(s => s.store === GrammarExplorerViewComponent.DEFAULT_STORE);
      this.store = (preferred ?? this.stores[0])?.store ?? '';
    }
    await this.refreshTree();
    this.grammar = this.initialGrammar();
    this.pickerOpen = !this.grammar && this.tree.length > 0;
    this.expandTo(this.grammar);
  }

  /** One element per explorer to build: a new key rebuilds it. */
  get explorerKeys(): string[] {
    return this.store && this.grammar ? [`${this.store}/${this.grammar}#${this.generation}`] : [];
  }

  /** What the explorer opens: the grammar, as a store reference. */
  get workspace(): string {
    return formatStoreRef({ store: this.store, path: this.grammar, revision: null });
  }

  get revision(): number | undefined {
    return this.files.manifest?.revision;
  }

  get selectedSummary(): GrammarStoreSummary | undefined {
    return this.stores.find(s => s.store === this.store);
  }

  async refreshStores(): Promise<void> {
    this.loading = true;
    this.error = '';
    try {
      this.stores = (await firstValueFrom(this.data.grammarStores())).stores;
    } catch {
      this.stores = [];
      this.error = 'The Redis API (localhost:8083) is not reachable. Start the stack\'s redis service.';
    } finally {
      this.loading = false;
    }
  }

  async refreshTree(): Promise<void> {
    if (!this.store) {
      this.tree = [];
      return;
    }
    try {
      this.tree = pathTree((await firstValueFrom(this.data.storeGrammars(this.store))).paths);
    } catch {
      this.tree = [];
    }
  }

  async chooseStore(store: string): Promise<void> {
    this.store = store;
    await this.refreshTree();
    this.grammar = this.initialGrammar();
    this.pickerOpen = !this.grammar && this.tree.length > 0;
    this.expandTo(this.grammar);
    this.generation++;
  }

  chooseGrammar(path: string): void {
    this.grammar = path;
    this.pickerOpen = false;
    this.remember(path);
    this.generation++;
  }

  togglePicker(): void {
    this.pickerOpen = !this.pickerOpen;
  }

  toggleFolder(path: string): void {
    if (!this.expanded.delete(path)) this.expanded.add(path);
  }

  async reload(): Promise<void> {
    await this.refreshStores();
    await this.refreshTree();
    if (this.grammar && !this.inTree(this.grammar)) {
      this.grammar = '';
      this.pickerOpen = true;
    }
    this.generation++;
  }

  /** The grammar shown last in this store, else the app's default grammar, if the store has it. */
  private initialGrammar(): string {
    const remembered = this.lastGrammars()[this.store];
    if (remembered && this.inTree(remembered)) return remembered;
    const fallback = APP_DEFAULTS.grammar.ligerPath.replace(/^(\.\/)?grammars\//, '');
    return this.inTree(fallback) ? fallback : '';
  }

  private inTree(path: string, nodes: FileTree[] = this.tree): boolean {
    return nodes.some(n => n.isDirectory ? this.inTree(path, n.children) : n.path === path);
  }

  private expandTo(path: string): void {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) this.expanded.add(parts.slice(0, i).join('/'));
  }

  private lastGrammars(): Record<string, string> {
    try {
      return JSON.parse(localStorage.getItem(LAST_GRAMMAR_KEY) ?? '{}') ?? {};
    } catch {
      return {};
    }
  }

  private remember(path: string): void {
    try {
      localStorage.setItem(LAST_GRAMMAR_KEY, JSON.stringify({ ...this.lastGrammars(), [this.store]: path }));
    } catch {
      // Private browsing: the view opens on the default next time.
    }
  }
}
