import { Component, Inject, OnDestroy, OnInit, ViewChild } from '@angular/core';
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
import { SERVICE_CONFIG, ServiceConfig } from '../service-addresses';
import { bytesOf, folderFiles, folderOfGrammar, zipOf } from './grammar-folder';
import { configsWithoutGrammar, isLigerConfig } from './liger-rule-sets';
import { RedisGrammarFileService, liveFiles } from './redis-grammar-file.service';
import {
  PickedFolder, copyName, forgetUploaded, guessDestination, isRulesFolder, normalizeFolder, readPickedFolder, rememberUploadBase,
  storeFolderAsPicked, uploadBase,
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
  /** A copy of this store folder: it goes only to a folder that does not exist yet. */
  copyOf?: string;
}

/** A folder about to be deleted: what that deletes, for the user to confirm. */
export interface FolderDeletion {
  folder: string;
  /** Its files with their sha256: a file changed since is kept. */
  files: Record<string, string>;
  grammars: string[];
  /** Whether the explorer shows, or analysis uses, something in it. */
  shown: boolean;
  inAnalysis: boolean;
  busy: boolean;
  error: string;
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
  /** `tree`, and the store's other top folders: without a grammar, but to be deleted. */
  pickerTree: FileTree[] = [];
  pickerOpen = false;
  /** The grammar clicked in the picker, opened with Open (or a double click). */
  selected = '';
  /** The folder clicked in the picker, for Delete. */
  selectedFolder = '';
  deletion: FolderDeletion | null = null;
  /** What became of the last download or deletion. */
  notice: { text: string; failed: boolean } | null = null;
  /** Bumped to rebuild the explorer on the same grammar. */
  generation = 0;
  loading = true;
  error = '';
  upload: FolderUpload | null = null;
  readonly syncCommand = GrammarExplorerViewComponent.SYNC_COMMAND;

  constructor(private data: DataService, readonly files: RedisGrammarFileService,
              private memory: GrammarMemoryService, readonly syntaxSource: SyntaxSourceService,
              private router: Router, private location: Location,
              @Inject(SERVICE_CONFIG) private config: ServiceConfig) {}

  /** An installation has no checkout beside it that the store would be synced with. */
  get isInstallation(): boolean {
    return !!this.config.launcherToken;
  }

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
    this.selected = this.selectedFolder = '';
    this.deletion = this.notice = null;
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
      this.tree = this.pickerTree = [];
      return;
    }
    try {
      const grammars = (await firstValueFrom(this.data.storeGrammars(this.store))).paths;
      const files = liveFiles(await firstValueFrom(this.data.grammarStoreManifest(this.store)));
      const ruleSets = configsWithoutGrammar(files, grammars);
      this.tree = pathTree(this.syntaxSource.isUd ? ruleSets.filter(path => path.startsWith('ud/'))
        : [...grammars, ...ruleSets]);
      const listed = new Set([...grammars, ...ruleSets].map(topFolder));
      const others = [...new Set(files.map(topFolder))].filter(folder => folder && !listed.has(folder));
      this.pickerTree = [...this.tree,
        ...others.map(folder => ({ name: folder, path: folder, isDirectory: true, children: [] }))];
    } catch {
      this.tree = this.pickerTree = [];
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
    this.selected = this.selectedFolder = '';
    this.deletion = this.notice = null;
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
    this.selected = this.selectedFolder = '';
    this.deletion = null;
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

  selectFile(path: string): void {
    this.selected = path;
    this.selectedFolder = '';
    this.deletion = null;
  }

  selectFolder(path: string): void {
    this.selected = '';
    this.selectedFolder = path;
    this.deletion = null;
  }

  // --- Download and deletion of a folder ---------------------------------------------------

  /** The shown grammar's folder; '' at the top of the store. */
  get shownFolder(): string {
    return folderOfGrammar(this.grammar);
  }

  /** The folder as a zip file, as the store has it. */
  async downloadFolder(folder: string): Promise<void> {
    this.notice = null;
    if (!folder || this.unsavedIn(folder, 'The download has only what is saved')) return;
    try {
      const paths = Object.keys(folderFiles(await this.manifest(), folder)).sort();
      const { files } = await firstValueFrom(this.data.readGrammarStore(this.store, paths));
      const name = folder.slice(folder.lastIndexOf('/') + 1);
      const zip = zipOf(paths.map(path => {
        const content = files[path];
        if (!content) throw new Error(`${path} was deleted meanwhile`);
        return { name: `${name}/${path.slice(folder.length + 1)}`, bytes: bytesOf(content) };
      }));
      const url = URL.createObjectURL(zip);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${name}.zip`;
      link.click();
      // Not at once: a browser may still be reading it.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      this.notice = { text: `${folder}/ (${paths.length} files) was downloaded as ${name}.zip.`, failed: false };
    } catch (error) {
      this.notice = { text: `${folder}/ could not be downloaded: ${reasonOf(error)}`, failed: true };
    }
  }

  /** Asks first: shows what deleting the folder deletes. */
  async askDelete(folder: string): Promise<void> {
    this.notice = null;
    this.deletion = null;
    if (!folder || this.unsavedIn(folder, 'Deleting would lose them')) return;
    try {
      const files = folderFiles(await this.manifest(), folder);
      const within = (path: string) => path.startsWith(`${folder}/`);
      const shared = parseStoreRef(this.memory.get(SHARED_GRAMMAR));
      this.deletion = {
        folder, files, grammars: this.grammarsUnder(folder), shown: within(this.grammar),
        inAnalysis: shared?.store === this.store && within(shared.path), busy: false, error: '',
      };
    } catch (error) {
      this.notice = { text: `The store could not be read: ${reasonOf(error)}`, failed: true };
    }
  }

  /** Deletes the folder in one revision: syncs it to an empty one. */
  async confirmDelete(): Promise<void> {
    const deletion = this.deletion;
    if (!deletion || deletion.busy || this.unsavedIn(deletion.folder, 'Deleting would lose them')) return;
    const { folder, files } = deletion;
    deletion.busy = true;
    deletion.error = '';
    let kept: string[];
    let deleted: string[];
    try {
      const { actions } = await firstValueFrom(this.data.uploadGrammarFolder(this.store,
        { folder, files: {}, base: files, overwrite: [], dryRun: false }));
      deleted = actions.filter(a => a.action === 'delete').map(a => a.path);
      kept = actions.filter(a => a.action === 'conflict').map(a => a.path);
    } catch (error) {
      deletion.error = `Nothing was deleted: ${reasonOf(error)}`;
      return;
    } finally {
      deletion.busy = false;
    }
    forgetUploaded(this.store, deleted);
    this.deletion = null;
    this.selectedFolder = '';
    this.upload = null;  // its preview was of the store before
    const shared = parseStoreRef(this.memory.get(SHARED_GRAMMAR));
    if (shared?.store === this.store && deleted.includes(shared.path)) this.memory.forget(SHARED_GRAMMAR);
    await this.refreshStores();
    await this.refreshTree();
    if (deleted.includes(this.grammar)) this.grammar = '';
    else if (this.grammar.startsWith(`${folder}/`)) this.generation++;
    this.pickerOpen = this.pickerTree.length > 0;
    this.notice = kept.length
      ? { text: `${deleted.length} files of ${folder}/ were deleted. Kept, because changed meanwhile: ${kept.join(', ')}`, failed: true }
      : { text: `${folder}/ (${deleted.length} files) was deleted.`, failed: false };
  }

  count(files: Record<string, string>): number {
    return Object.keys(files).length;
  }

  private manifest() {
    return firstValueFrom(this.data.grammarStoreManifest(this.store));
  }

  /** Whether files of the folder have unsaved edits; says so. */
  private unsavedIn(folder: string, why: string): boolean {
    const unsaved = (this.explorer?.dirtyPanes ?? []).map(pane => pane.path).filter(path => path.startsWith(`${folder}/`));
    if (!unsaved.length) return false;
    this.notice = { text: `There are unsaved changes in ${[...new Set(unsaved)].join(', ')}. ${why}: save or revert them first.`, failed: true };
    return true;
  }

  // --- Copy of a folder ------------------------------------------------------------------

  /** A copy of a store folder under a new name, for one's own grammar or rule set: the same
   *  dry run and Apply as an upload, to a folder that does not exist yet. The folder copied
   *  stays as it is. */
  async askCopy(folder: string): Promise<void> {
    this.notice = null;
    if (!folder || this.unsavedIn(folder, 'The copy has only what is saved')) return;
    try {
      const manifest = await this.manifest();
      const paths = Object.keys(folderFiles(manifest, folder)).sort();
      const { files } = await firstValueFrom(this.data.readGrammarStore(this.store, paths));
      this.deletion = null;
      this.upload = {
        folder: storeFolderAsPicked(folder, files), preview: null,
        destination: copyName(folder, liveFiles(manifest)),
        overwrite: new Set(), busy: false, error: '', done: null, copyOf: folder,
      };
      await this.previewUpload();
    } catch (error) {
      this.notice = { text: `${folder}/ could not be read for a copy: ${reasonOf(error)}`, failed: true };
    }
  }

  /** For a copy under ud/: whether it will be offered under Select UD model, which lists a
   *  folder only when it is named after an installed Stanza model (en, en-...). */
  udCopyHint(destination: string): string {
    const folder = normalizeFolder(destination);
    if (!folder.startsWith('ud/')) return '';
    const name = folder.slice(3).split('/')[0];
    const installed = this.syntaxSource.udModels.map(model => model.id);
    if (name && installed.some(id => name.startsWith(id + '-'))) return '';
    return 'A folder under ud/ is offered under Select UD model when its name is an installed Stanza model '
      + 'followed by a hyphen and a name of your own, e.g. ud/en-mine.';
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
      paths = liveFiles(await firstValueFrom(this.data.grammarStoreManifest(this.store)));
    } catch {
      // A new store: the folder goes to the top.
    }
    const source = this.syntaxSource.source;
    this.upload = {
      folder, preview: null,
      destination: guessDestination(folder.name, paths, Object.keys(folder.files), source.kind === 'ud' ? source.model : ''),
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
      upload.error = isRulesFolder(Object.keys(upload.folder.files))
        ? 'This folder holds LiGER rules without saying whose. Give the store folder to upload to: ud/en/liger for the '
          + 'UD model "en", or a grammar\'s own, such as my_grammar/liger.'
        : 'Give the store folder to upload to, e.g. dev/my_grammar.';
      return null;
    }
    upload.busy = true;
    try {
      if (upload.copyOf && Object.keys(folderFiles(await this.manifest(), folder)).length) {
        upload.error = `${folder}/ exists already. A copy goes to a new folder, so that nothing is written over: give another name.`;
        return null;
      }
      return await firstValueFrom(this.data.uploadGrammarFolder(this.store, {
        folder, files: upload.folder.files, base: uploadBase(this.store, folder),
        overwrite: [...upload.overwrite], dryRun,
      }));
    } catch (error) {
      upload.error = `The upload was refused: ${reasonOf(error)}`;
      return null;
    } finally {
      upload.busy = false;
    }
  }

  private grammarsUnder(folder: string, nodes: FileTree[] = this.tree): string[] {
    return nodes.flatMap(n => n.isDirectory ? this.grammarsUnder(folder, n.children)
      : n.path.startsWith(folder + '/') ? [n.path] : []);
  }

  /** With UD, its model's rules. Otherwise the grammar shared with analysis, else the app's
   *  default grammar, if this store has it. */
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

function topFolder(path: string): string {
  return path.includes('/') ? path.slice(0, path.indexOf('/')) : '';
}

function reasonOf(error: unknown): string {
  if (!(error instanceof HttpErrorResponse)) return (error as Error)?.message ?? String(error);
  if (error.status === 0) return 'the storage service is not reachable';
  const detail = error.error?.detail ?? error.message;
  return typeof detail === 'string' ? detail : JSON.stringify(detail);
}
