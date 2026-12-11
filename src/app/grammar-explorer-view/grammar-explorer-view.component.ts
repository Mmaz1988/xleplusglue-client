import { Component, OnInit } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  GrammarFileService, WORKSPACE_STORAGE_PREFIX, WorkspaceStore, XLE_ORACLE_DISABLED, XleOracleService,
} from 'xle-grammar-explorer';

import { DataService } from '../data.service';
import { GrammarStoreSummary } from '../models/models';
import { RedisGrammarFileService } from './redis-grammar-file.service';

/**
 * The grammar explorer (../xle-grammar-explorer) over a Redis grammar store.
 *
 * Edits are saved to the store, not to disk; tools/grammar_sync.py moves them between the
 * store and the checkout's grammars/ folder (xleplusglue docs/plans/GRAMMAR_STORE_PLAN.md).
 * The explorer is rebuilt when another store is chosen or the store is reloaded, so it
 * never shows one store's files under another's name.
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
      useValue: 'XLE cannot read the grammar store from here; the sentence bar matches headwords. ' +
        'Load the grammar from the store in an analysis view to parse with it.',
    },
  ],
})
export class GrammarExplorerViewComponent implements OnInit {
  static readonly DEFAULT_STORE = 'grammars';
  static readonly SYNC_COMMAND = 'python3 tools/grammar_sync.py sync';

  stores: GrammarStoreSummary[] = [];
  store = '';
  /** Bumped to rebuild the explorer on the same store. */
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
  }

  /** One element per explorer to build: a new key rebuilds it. */
  get explorerKeys(): string[] {
    return this.store ? [`${this.store}#${this.generation}`] : [];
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

  chooseStore(store: string): void {
    this.store = store;
    this.generation++;
  }

  async reload(): Promise<void> {
    await this.refreshStores();
    this.generation++;
  }
}
