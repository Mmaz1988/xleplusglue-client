import { Component, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Location } from '@angular/common';
import { Router } from '@angular/router';
import { Subscription, firstValueFrom, skip } from 'rxjs';
import {
  GrammarExplorerComponent, GrammarFileService, WORKSPACE_STORAGE_PREFIX, WorkspaceStore, XleOracle,
} from 'xle-grammar-explorer';

import { ANALYSIS_PATH, AnalysisLink } from '../analysis-link';
import { DataService } from '../data.service';
import { FileTree, GrammarStoreSummary, GrammarUploadResult } from '../models/models';
import { APP_DEFAULTS } from '../app-defaults';
import { formatStoreRef, parseStoreRef, pathTree } from '../liger-workspace/grammar-store-ref';
import { GrammarMemoryService, SHARED_GRAMMAR } from '../utilities/grammar-loader/grammar-memory.service';
import { SyntaxSourceService } from '../syntax-source/syntax-source.service';
import { LigerXleOracle } from './liger-xle-oracle';
import { configsWithoutGrammar, isLigerConfig } from './liger-rule-sets';
import { RedisGrammarFileService, liveFiles } from './redis-grammar-file.service';
import {
  PickedFolder, guessDestination, normalizeFolder, readPickedFolder, rememberUploadBase, uploadBase,
} from './grammar-upload';

/** A folder upload under way: picked, previewed (a dry run), then applied. */
export interface FolderUpload {
  folder: PickedFolder;
  destination: string;
  preview: GrammarUploadResult | null;
  /** Conflicts ticked to be written over anyway. */
  overwrite: Set<string>;
  busy: boolean;
  error: string;
  done: GrammarUploadResult | null;
}

/**
 * The grammar explorer (../xle-grammar-explorer) over a Redis grammar store.
 *
 * Edits are saved to the store, not to disk; tools/grammar_sync.py moves them between the
 * store and the checkout's grammars/ folder (xleplusglue docs/plans/GRAMMAR_STORE_PLAN.md).
 * A grammar is picked from the store's folder tree (as in the grammar loader); the explorer then opens that grammar's folder and shows that grammar. It is
 * rebuilt when another grammar or store is chosen or the store is reloaded, so it never
 * shows one grammar's files under another's name.
 *
 * A grammar's LiGER rules are shown with it. Rules without a grammar, as a UD model's, are
 * picked and opened like a grammar; while the session parses with UD, only those are offered.
 */
@Component({
    selector: 'app-grammar-explorer-view',
    templateUrl: './grammar-explorer-view.component.html',
    styleUrls: ['./grammar-explorer-view.component.css'],
    // WorkspaceStore is root-provided in the library; an instance of its own here is what
    // makes the storage prefix apply to this view only.
    providers: [
        RedisGrammarFileService,
        WorkspaceStore,
        { provide: GrammarFileService, useExisting: RedisGrammarFileService },
        { provide: WORKSPACE_STORAGE_PREFIX, useValue: 'xleplusglue.grammar-explorer' },
        { provide: XleOracle, useClass: LigerXleOracle },
    ],
    standalone: false
})
export class GrammarExplorerViewComponent implements OnInit, OnDestroy {
  @ViewChild(GrammarExplorerComponent) explorer?: GrammarExplorerComponent;

  static readonly DEFAULT_STORE = 'grammars';
  static readonly SYNC_COMMAND = 'python3 tools/grammar_sync.py sync';

  stores: GrammarStoreSummary[] = [];
  store = '';
  /** The shown grammar's main file, or the config of a LiGER rule set without a grammar, as a
   *  path in the store ('' until one is picked). */
  grammar = '';
  tree: FileTree[] = [];
  pickerOpen = false;
  /** The grammar clicked in the picker, opened with Open (or a double click). */
  selected = '';
  /** Bumped to rebuild the explorer on the same grammar. */
  generation = 0;
  loading = true;
  error = '';
  upload: FolderUpload | null = null;
  readonly syncCommand = GrammarExplorerViewComponent.SYNC_COMMAND;

  constructor(private data: DataService, readonly files: RedisGrammarFileService,
              private memory: GrammarMemoryService, readonly syntaxSource: SyntaxSourceService,
              private router: Router, private location: Location) {}

  private parser?: Subscription;

  ngOnDestroy(): void {
    this.parser?.unsubscribe();
  }

  /** The session changed to the other parser, whose files are others. Unsaved edits stay shown. */
  private async parserChanged(): Promise<void> {
    await this.refreshTree();
    if (this.explorer?.dirtyPanes?.length) return;
    this.showInitial();
    this.generation++;
  }

  private showInitial(): void {
    this.grammar = this.initialGrammar();
    this.pickerOpen = !this.grammar && this.tree.length > 0;
    this.selected = '';
  }

  /** Whether what is shown is a rule set without a grammar. */
  get isRuleSet(): boolean {
    return isLigerConfig(this.grammar);
  }

  async ngOnInit(): Promise<void> {
    this.parser = this.syntaxSource.kind$.pipe(skip(1)).subscribe(() => void this.parserChanged());
    await this.refreshStores();
    if (!this.store) {
      const shared = parseStoreRef(this.memory.get(SHARED_GRAMMAR))?.store;
      const preferred = this.stores.find(s => s.store === shared)
        ?? this.stores.find(s => s.store === GrammarExplorerViewComponent.DEFAULT_STORE);
      this.store = (preferred ?? this.stores[0])?.store ?? '';
    }
    await this.refreshTree();
    this.showInitial();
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
      this.error = 'The storage service is not reachable; see the Services page.';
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
      const grammars = (await firstValueFrom(this.data.storeGrammars(this.store))).paths;
      const files = liveFiles(await firstValueFrom(this.data.grammarStoreManifest(this.store)));
      const ruleSets = configsWithoutGrammar(files, grammars);
      this.tree = pathTree(this.syntaxSource.isUd ? ruleSets.filter(path => path.startsWith('ud/'))
        : [...grammars, ...ruleSets]);
    } catch {
      this.tree = [];
    }
  }

  /** Whether the explorer may be thrown away: no unsaved edits, or the user says so. Asked
   *  before anything rebuilds it and before the route is left (app-routing.module.ts);
   *  closing the tab is the explorer's own `beforeunload`. */
  confirmDiscard(): boolean {
    const dirty = this.explorer?.dirtyPanes.length ?? 0;
    if (!dirty || typeof window === 'undefined') return true;
    return window.confirm(`The grammar explorer has unsaved changes in ${dirty} file${dirty === 1 ? '' : 's'}. `
      + 'Discard them?');
  }

  async chooseStore(store: string, select?: HTMLSelectElement): Promise<void> {
    if (store === this.store) return;
    if (!this.confirmDiscard()) {
      if (select) select.value = this.store;  // it shows the refused choice already
      return;
    }
    this.store = store;
    await this.refreshTree();
    this.showInitial();
    this.generation++;
  }

  chooseGrammar(path: string): void {
    if (!path || !this.confirmDiscard()) return;
    this.grammar = path;
    this.selected = '';
    this.pickerOpen = false;
    this.remember(path);
    this.generation++;
  }

  /** Parses the sentence bar's sentence on the analysis page, in a new browser tab: this one
   *  may have unsaved edits. */
  openInAnalysis({ sentence, mainPath }: { sentence: string; mainPath: string }): void {
    const link: AnalysisLink = { sentence, grammar: formatStoreRef({ store: this.store, path: mainPath, revision: null }) };
    const url = this.router.serializeUrl(this.router.createUrlTree([ANALYSIS_PATH], { queryParams: link }));
    window.open(this.location.prepareExternalUrl(url), '_blank', 'noopener');
  }

  togglePicker(): void {
    this.pickerOpen = !this.pickerOpen;
  }

  async reload(): Promise<void> {
    if (!this.confirmDiscard()) return;
    await this.refreshStores();
    await this.refreshTree();
    if (this.grammar && !this.inTree(this.grammar)) {
      this.grammar = '';
      this.pickerOpen = true;
    }
    this.generation++;
  }

  // --- Folder upload ---------------------------------------------------------------------

  /** A local folder picked (`<input webkitdirectory>`): read, placed, and previewed. */
  async pickFolder(input: HTMLInputElement): Promise<void> {
    const picked = input.files;
    if (!picked?.length || !this.store) return;
    const folder = await readPickedFolder(picked);
    input.value = '';  // the same folder can be picked again
    let paths: string[] = [];
    try {
      paths = Object.keys((await firstValueFrom(this.data.grammarStoreManifest(this.store))).files);
    } catch {
      // A new store: the folder goes to the top.
    }
    this.upload = {
      folder, destination: guessDestination(folder.name, paths, Object.keys(folder.files)), preview: null,
      overwrite: new Set(), busy: false, error: '', done: null,
    };
    await this.previewUpload();
  }

  /** The dry run: what uploading the folder to its destination would do. */
  async previewUpload(): Promise<void> {
    const upload = this.upload;
    if (!upload) return;
    upload.done = null;
    upload.preview = await this.sendUpload(upload, true);
  }

  async setDestination(folder: string): Promise<void> {
    if (!this.upload) return;
    this.upload.destination = folder;
    this.upload.overwrite.clear();
    await this.previewUpload();
  }

  toggleOverwrite(path: string): void {
    const overwrite = this.upload?.overwrite;
    if (!overwrite) return;
    overwrite.has(path) ? overwrite.delete(path) : overwrite.add(path);
  }

  /** Counts of the preview's actions, for its summary line. */
  uploadCounts(result: GrammarUploadResult | null): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const action of result?.actions ?? []) counts[action.action] = (counts[action.action] ?? 0) + 1;
    return counts;
  }

  get uploadChanges(): number {
    const counts = this.uploadCounts(this.upload?.preview ?? null);
    return (counts['create'] ?? 0) + (counts['update'] ?? 0) + (counts['delete'] ?? 0)
      + (this.upload?.overwrite.size ?? 0);
  }

  /** Applies the upload as previewed, then shows the folder's grammar from the store. */
  async applyUpload(): Promise<void> {
    const upload = this.upload;
    if (!upload?.preview || !this.confirmDiscard()) return;
    const result = await this.sendUpload(upload, false);
    if (!result) return;
    rememberUploadBase(this.store, result.folder, result.base);
    upload.done = result;
    upload.preview = null;
    upload.overwrite.clear();
    await this.refreshStores();
    await this.refreshTree();
    const mains = this.grammarsUnder(result.folder);
    if (this.grammar && this.grammar.startsWith(result.folder + '/')) {
      this.generation++;  // the shown grammar changed: read it again
    } else if (mains.length === 1) {
      this.grammar = mains[0];
      this.remember(mains[0]);
      this.generation++;
    } else if (mains.length > 1) {
      this.pickerOpen = true;
    }
  }

  closeUpload(): void {
    this.upload = null;
  }

  private async sendUpload(upload: FolderUpload, dryRun: boolean): Promise<GrammarUploadResult | null> {
    const folder = normalizeFolder(upload.destination);
    upload.error = '';
    if (!folder) {
      upload.error = 'Give the store folder to upload to, e.g. dev/my_grammar.';
      return null;
    }
    upload.busy = true;
    try {
      return await firstValueFrom(this.data.uploadGrammarFolder(this.store, {
        folder, files: upload.folder.files, base: uploadBase(this.store, folder),
        overwrite: [...upload.overwrite], dryRun,
      }));
    } catch (error) {
      const detail = error instanceof HttpErrorResponse ? error.error?.detail ?? error.message : String(error);
      upload.error = `The upload was refused: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`;
      return null;
    } finally {
      upload.busy = false;
    }
  }

  private grammarsUnder(folder: string, nodes: FileTree[] = this.tree): string[] {
    return nodes.flatMap(n => n.isDirectory ? this.grammarsUnder(folder, n.children)
      : n.path.startsWith(folder + '/') ? [n.path] : []);
  }

  /** With UD, its model's rules. Otherwise the grammar shared with analysis, else the app's default grammar, if this store has it. */
  private initialGrammar(): string {
    const source = this.syntaxSource.source;
    if (source.kind === 'ud') return this.grammarsUnder(`ud/${source.model}`)[0] ?? '';
    const shared = parseStoreRef(this.memory.get(SHARED_GRAMMAR));
    if (shared?.store === this.store && this.inTree(shared.path)) return shared.path;
    const fallback = parseStoreRef(APP_DEFAULTS.grammar.ligerPath)?.path ?? '';
    return this.inTree(fallback) ? fallback : '';
  }

  private inTree(path: string, nodes: FileTree[] = this.tree): boolean {
    return nodes.some(n => n.isDirectory ? this.inTree(path, n.children) : n.path === path);
  }

  private remember(path: string): void {
    if (isLigerConfig(path)) return;  // not a grammar that analysis could load
    this.memory.set(SHARED_GRAMMAR, formatStoreRef({ store: this.store, path, revision: null }));
  }
}
