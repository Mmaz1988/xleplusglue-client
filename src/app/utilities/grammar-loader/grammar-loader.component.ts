import { Component, ElementRef, ViewChild, OnInit, AfterViewInit, ChangeDetectorRef, OnChanges, OnDestroy, SimpleChanges, Input } from '@angular/core';
import { Subscription } from 'rxjs';
import { DataService } from "../../data.service";
import { FileTree, GrammarStoreManifest, LigerStoredGrammar } from "../../models/models";
import { HttpErrorResponse } from '@angular/common/http';
import {
  StoreGrammarRef, describeGrammar, formatStoreRef, isStoreRef, parseStoreRef,
} from '../../liger-workspace/grammar-store-ref';
import { tap } from 'rxjs/operators';
import {ToggleDisplayComponent} from "../toggle-display/toggle-display.component";  // Import tap operator
import { EventEmitter, Output } from '@angular/core';
import { APP_DEFAULTS } from '../../app-defaults';
import { LigerFileSource } from '../../liger-workspace/liger-file-source.service';
import { LigerWorkspaceService } from '../../liger-workspace/liger-workspace.service';
import { sameFile, serverRelative } from '../../liger-workspace/liger-paths';
import { SyntaxSourceService, udGrammarPath } from '../../syntax-source/syntax-source.service';
import { GrammarMemoryService } from './grammar-memory.service';

@Component({
  selector: 'app-grammar-loader',
  templateUrl: './grammar-loader.component.html',
  styleUrls: ['./grammar-loader.component.css']
})
export class GrammarLoaderComponent implements OnInit,AfterViewInit, OnChanges, OnDestroy {

  @ViewChild('grammarListSelector') grammarListSelector: ElementRef;
  @ViewChild('statusMessage') statusMessageDiv: ElementRef;
  @ViewChild('toggleDisplayComponent') toggleDisplayComponent: ToggleDisplayComponent;

  grammarList: string[] = [];
  @Output() grammarLoaded = new EventEmitter<string>();
  @Input() loadedPath = '';
  /** Whether a loader with no `loadedPath` loads the default grammar when it is created.
   *  False where a session is about to be restored: its own grammar is loaded then
   *  (`restoreSessionGrammar`), and the default must not replace LiGER's grammar first. */
  @Input() loadOnInit = true;
  /** The view whose hand-picked grammar this loader remembers (GrammarMemoryService): shown
   *  again, the view loads that grammar rather than the default. Unset: nothing remembered. */
  @Input() rememberAs = '';
  defaultGrammar: string = APP_DEFAULTS.grammar.ligerPath;
  grammarsDirectory: string = "./grammars";
  currentStatusMessage: string = ""
  grammarFileTree: FileTree[] = [];  // Initialize as an empty array
  selectedPath: string = "";  // This will store the selected file or folder path
 // selectedIsDirectory: boolean = false;  // This will store if the selected path is a directory

  /** What happened to the grammar's LiGER config on the last grammar load, for the status
   *  line: its config opens with it unless one was picked by hand (LiGER config selection). */
  configNote = '';
  /** The grammar the config lookup is for, so a late answer for another one is dropped. */
  private configsFor = '';
  /** The grammar LiGER confirmed it loaded through this loader ('' before any). The status
   *  line calls a grammar loaded only when it is this one; a grammar handed in through
   *  `loadedPath` that is not is loaded first. */
  private confirmedPath = '';
  /** The grammar whose last load failed, so the status line keeps saying so. */
  private failedPath = '';
  /** The XLE grammar to go back to when the session switches from UD to XLE. */
  private lastXlePath = '';

  /** Where grammars are picked from: the checkout on LiGER's disk, or a Redis grammar store
   *  (GRAMMAR_STORE_PLAN.md; a store grammar travels as a store reference, see
   *  grammar-store-ref.ts). */
  source: 'disk' | 'store' = 'disk';
  readonly storeName = GrammarLoaderComponent.DEFAULT_STORE;
  static readonly DEFAULT_STORE = 'grammars';
  storeTree: FileTree[] = [];
  storeRevision: number | null = null;
  storeError = '';
  /** Said about the store revision on the last store load: the store has moved on, or a
   *  restored session's revision is gone and the current one was loaded instead. */
  storeNote = '';
  storeWarning = '';
  private static instances = 0;
  /** For the radio group's name: several loaders can be on one page. */
  readonly instanceId = ++GrammarLoaderComponent.instances;
  private switchSubscription?: Subscription;

  constructor(private dataService: DataService, private cd: ChangeDetectorRef,
              private ligerFiles: LigerFileSource, readonly workspace: LigerWorkspaceService,
              readonly syntaxSource: SyntaxSourceService,
              private memory: GrammarMemoryService = new GrammarMemoryService()) {}

  ngOnInit() {
    this.getGrammars(this.grammarsDirectory);
    if (!this.loadedPath && this.rememberAs) {
      this.loadedPath = this.memory.get(this.rememberAs) ?? '';
    }
    this.selectedPath = this.loadedPath || this.defaultGrammar;
    if (isStoreRef(this.selectedPath)) {
      this.source = 'store';
      this.loadStoreTree();
    }
    // The user switching between XLE and UD: the grammar side follows, its config included,
    // even over a config picked by hand -- an XLE config is no use to UD parses, nor the
    // reverse. (A switch with unsaved rule edits is refused: see NavigationComponent.)
    this.switchSubscription = this.syntaxSource.switched$.subscribe(source =>
      source.kind === 'ud' ? this.loadUdModel(source.model, true) : this.reloadXleGrammar());

    // Shown after a switch made elsewhere: the open config may still be the other parser's.
    const forceConfig = !this.openConfigFitsParser();
    if (this.loadedPath) {
      // The grammar this view shows is loaded on LiGER now: another view may have loaded a
      // different one since, and the status line must not claim what LiGER does not have.
      this.restoreSessionGrammar(this.loadedPath);
    } else if (!this.loadOnInit) {
      this.refreshStatusMessage();
    } else if (this.syntaxSource.source.kind === 'ud') {
      this.loadUdModel(this.syntaxSource.source.model, forceConfig);
    } else {
      this.updateGrammar(forceConfig);
    }
  }

  ngOnDestroy(): void {
    this.switchSubscription?.unsubscribe();
  }

  /** A UD model picked from the list: the session parses with it, and its config opens. */
  selectUdModel(model: string): void {
    const wasUd = this.syntaxSource.isUd;
    const refused = this.syntaxSource.select({ kind: 'ud', model });
    if (refused) {
      this.currentStatusMessage = refused;
    } else if (wasUd) {
      // From XLE, the switch itself loads the model (ngOnInit's subscription).
      this.loadUdModel(model);
    }
  }

  isLoadedUdModel(model: string): boolean {
    const source = this.syntaxSource.source;
    return source.kind === 'ud' && source.model === model;
  }

  /** In UD mode the "grammar" is the model's folder, grammars/ud/<model>: LiGER's UD rules
   *  and their config live there. XLE keeps its grammar loaded; UD parses do not use it. */
  private loadUdModel(model: string, forceConfig = false): void {
    if (this.loadedPath && !this.loadedPath.startsWith(udGrammarPath(''))) {
      this.lastXlePath = this.loadedPath;
    }
    const path = udGrammarPath(model);
    this.selectedPath = path;
    this.loadedPath = path;
    this.confirmedPath = path;
    if (this.toggleDisplayComponent) {
      this.toggleDisplayComponent.isHidden = true;
    }
    this.grammarLoaded.emit(path);
    this.refreshStatusMessage();
    this.openGrammarConfig(path, forceConfig);
  }

  private reloadXleGrammar(): void {
    this.selectedPath = this.lastXlePath || this.defaultGrammar;
    this.updateGrammar(true);
  }

  /** Whether the open (or opening) rule set is one for the session's parser: UD configs live
   *  under grammars/ud/. Nothing open fits, since the grammar's config opens anyway. */
  private openConfigFitsParser(): boolean {
    const source = this.workspace.state.loading ?? this.workspace.state.ruleSet?.source;
    return !source || /(^|\/)grammars\/ud\//.test(serverRelative(source)) === this.syntaxSource.isUd;
  }

  ngAfterViewInit() {
    // Ensure toggleDisplayComponent is available
    if (this.toggleDisplayComponent) {
      this.toggleDisplayComponent.isHidden = true;
    } else {
      console.error("toggleDisplayComponent is still undefined in ngAfterViewInit.");
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    const loaded = changes['loadedPath'];
    if (loaded && !loaded.firstChange) {
      // A view handing in a grammar (a restored session's) means: this is the grammar now.
      // Loaded here rather than by the view calling in, so no restore path can skip it.
      const path = loaded.currentValue as string;
      if (path && !sameFile(path, this.confirmedPath)) {
        this.restoreSessionGrammar(path);
        return;
      }
    }
    if ((loaded && !loaded.firstChange) || (changes['selectedPath'] && !changes['selectedPath'].firstChange)) {
      this.refreshStatusMessage();
    }
  }

  /** Disk or store: which tree to pick a grammar from. Loading stays a separate step. */
  setSource(source: 'disk' | 'store'): void {
    this.source = source;
    if (source === 'store' && !this.storeTree.length) {
      this.loadStoreTree();
    }
  }

  loadStoreTree(): void {
    this.storeError = '';
    this.dataService.grammarStoreManifest(this.storeName).subscribe({
      next: manifest => {
        this.storeRevision = manifest.revision;
        this.storeTree = storeGrammarTree(manifest);
        if (!this.storeTree.length) {
          this.storeError = `The store '${this.storeName}' holds no grammar. Fill it with python3 tools/grammar_sync.py sync.`;
        }
      },
      error: () => this.storeError = 'The grammar store (Redis API, localhost:8083) is not reachable.',
    });
  }

  /** A file picked in the store tree: its current revision, fixed when it is loaded. */
  onStoreFileSelected(path: string): void {
    this.onFileSelected(formatStoreRef({ store: this.storeName, path, revision: null }));
  }

  // Method to handle the file/folder selection from the file tree
  onFileSelected(path: string) {
    this.selectedPath = path;  // Store the selected path
   // this.selectedIsDirectory = this.grammarFileTree.find(node => node.path === path).isDirectory;  // Store if the selected path is a directory
    this.refreshStatusMessage();
  }

  /** A restored session's grammar: loaded on LiGER as it was when the session was saved.
   *  Its rule set is restored with the session, so the grammar's config is not opened, and
   *  nothing is emitted: restoring is not a change to the session. A UD session's "grammar"
   *  is its model folder, which LiGER does not load. */
  restoreSessionGrammar(path: string): void {
    if (!path) {
      return;
    }
    this.selectedPath = path;
    if (path.startsWith(udGrammarPath(''))) {
      this.loadedPath = path;
      this.confirmedPath = path;
      this.refreshStatusMessage();
      return;
    }
    this.currentStatusMessage = `Loading grammar: ${describeGrammar(path)} ...`;
    this.updateGrammar(false, true);
  }

  // Method to change the grammar using the selected path
  updateGrammar(forceConfig = false, restoring = false) {
    if (!this.selectedPath) {
      console.error("No file or folder selected!");
      return;
    }


    const storeRef = parseStoreRef(this.selectedPath);
    if (storeRef) {
      this.loadStoreGrammar(storeRef, forceConfig, restoring);
      return;
    }
    this.storeNote = '';
    this.storeWarning = '';

    // Update the current grammar string
    this.dataService.changeGrammar({ grammar: this.selectedPath}).subscribe(
      data => {
        if (data.hasOwnProperty("grammar") && data.grammar === "success") {
          // this.grammarListSelector.nativeElement.value = this.selectedPath;
          this.currentStatusMessage = "Currently loaded grammar: " + this.selectedPath;
          this.cd.detectChanges();
          if (this.toggleDisplayComponent) {
            this.toggleDisplayComponent.isHidden = true;
          }
          this.loadedPath = this.selectedPath;
          this.confirmedPath = this.selectedPath;
          this.failedPath = '';
          if (restoring) {
            this.refreshStatusMessage();
            return;
          }
          if (this.rememberAs) {
            this.memory.set(this.rememberAs, this.selectedPath);
          }
          this.grammarLoaded.emit(this.selectedPath);
          this.refreshStatusMessage();
          this.openGrammarConfig(this.selectedPath, forceConfig);
        } else {
          this.failedPath = this.selectedPath;
          this.currentStatusMessage = "Failed to load grammar: " + this.selectedPath;
        }
      },
      error => {
        console.error('[GrammarLoader] request failed', error);
        this.failedPath = this.selectedPath;
          this.currentStatusMessage = "Failed to load grammar: " + this.selectedPath;
      }
    );
  }

  /**
   * A store grammar: LiGER writes the revision asked for (none: the current one) to its disk
   * and loads it. A restored session asks for the revision it used; if the store's history
   * no longer has it, the current revision is loaded and the loader says the grammar the
   * session used has changed and cannot be recovered (user, 2026-12-11). The session keeps
   * its own reference, so a run's parse report names the difference too.
   */
  private loadStoreGrammar(ref: StoreGrammarRef, forceConfig: boolean, restoring: boolean, gone = false): void {
    const asked = gone ? null : ref.revision;
    this.dataService.useStoredGrammar({ store: ref.store, path: ref.path, revision: asked }).subscribe({
      next: (loaded: LigerStoredGrammar) => {
        const resolved = formatStoreRef({ store: ref.store, path: ref.path, revision: loaded.revision });
        this.storeRevision = loaded.currentRevision;
        this.storeWarning = gone
          ? `This session used ${describeGrammar(formatStoreRef(ref))}. That revision has been modified since `
            + `and is no longer in the store's history, so it cannot be recovered; loaded the current r${loaded.revision}.`
          : '';
        this.storeNote = !gone && loaded.currentRevision > loaded.revision
          ? `the store has moved on to r${loaded.currentRevision}` : '';
        if (this.toggleDisplayComponent) {
          this.toggleDisplayComponent.isHidden = true;
        }
        this.selectedPath = resolved;
        this.loadedPath = resolved;
        this.confirmedPath = resolved;
        this.failedPath = '';
        if (restoring) {
          this.refreshStatusMessage();
          return;
        }
        if (this.rememberAs) {
          // Remembered is the grammar, not the revision: shown again, the view loads the
          // store's latest edits. (A session keeps its revision: `resolved` is emitted.)
          this.memory.set(this.rememberAs, formatStoreRef({ ...ref, revision: null }));
        }
        this.grammarLoaded.emit(resolved);
        this.refreshStatusMessage();
        // The copy LiGER loaded is where the grammar's config is found.
        this.openGrammarConfig(loaded.grammar, forceConfig);
      },
      error: (error: unknown) => {
        if (!gone && asked !== null && error instanceof HttpErrorResponse && error.status === 410) {
          this.loadStoreGrammar(ref, forceConfig, restoring, true);
          return;
        }
        console.error('[GrammarLoader] store grammar request failed', error);
        this.failedPath = this.selectedPath;
        this.currentStatusMessage = `Failed to load grammar: ${describeGrammar(this.selectedPath)}`;
      },
    });
  }

  /** Opens the grammar's LiGER config (the one in its folder or its liger/ folder), unless
   *  the rule set was picked by hand or a session's is being restored. With none or several
   *  beside the grammar, the rule set stays and the status says why. `force`: a parser
   *  switch, which opens it over a hand-picked one too. */
  openGrammarConfig(grammarPath: string, force = false): void {
    this.configsFor = grammarPath;
    this.configNote = '';
    this.ligerFiles.listConfigsForGrammar(grammarPath).subscribe({
      next: paths => {
        if (this.configsFor !== grammarPath) {
          return;
        }
        const configs = (paths ?? []).map(serverRelative);
        if (configs.length === 0) {
          this.configNote = 'no LiGER config beside it';
        } else if (configs.length > 1) {
          this.configNote = `${configs.length} LiGER configs beside it: select one under LiGER config selection`;
        } else if (!force && !this.workspace.yieldsToGrammar) {
          this.configNote = 'LiGER config kept (selected by hand)';
        } else {
          this.openConfig(configs[0]);
        }
        this.refreshStatusMessage();
      },
      error: error => console.warn('[Grammar] could not list LiGER configs for', grammarPath, error),
    });
  }

  private openConfig(path: string): void {
    const state = this.workspace.state;
    if (!state.loading && sameFile(state.ruleSet?.source, path) && !sameFile(state.openFailed, path)) {
      // Already open: read it from disk again, so a changed config shows, edits included.
      this.workspace.refresh('grammar');
      return;
    }
    if (this.workspace.hasEdits && typeof window !== 'undefined'
        && !window.confirm(`Open ${path}, the grammar's LiGER config? Your in-memory rule set edits will be lost.`)) {
      this.configNote = 'LiGER config kept (unsaved edits)';
      return;
    }
    this.workspace.open(path, undefined, 'grammar');
  }

  private refreshStatusMessage(): void {
    if (!this.loadedPath) {
      this.currentStatusMessage = this.selectedPath
        ? `Selected grammar: ${this.selectedPath}`
        : '';
      return;
    }

    if (sameFile(this.loadedPath, this.failedPath)) {
      this.currentStatusMessage = `Failed to load grammar: ${describeGrammar(this.loadedPath)}`;
      return;
    }
    if (this.syntaxSource.source.kind !== 'ud' && !sameFile(this.loadedPath, this.confirmedPath)) {
      // Handed in, not (yet) confirmed by LiGER: never claim it is loaded.
      this.currentStatusMessage = `Loading grammar: ${describeGrammar(this.loadedPath)} ...`;
      return;
    }
    // A fresh store pick (no revision yet) of the loaded store grammar is not a change.
    const selected = parseStoreRef(this.selectedPath);
    const loaded = parseStoreRef(this.loadedPath);
    const modified = selected && loaded && selected.revision === null
      ? selected.store !== loaded.store || selected.path !== loaded.path
      : this.selectedPath !== this.loadedPath;
    const notes = [this.storeNote, this.configNote].filter(Boolean);
    const note = notes.length ? ` · ${notes.join(' · ')}` : '';
    const source = this.syntaxSource.source;
    this.currentStatusMessage = source.kind === 'ud'
      ? `Parsing with UD: Stanza model ${source.model} (${this.loadedPath})${note}`
      : `Currently loaded grammar: ${describeGrammar(this.loadedPath)}${modified ? ' (modified)' : ''}${note}`;
  }

  captureState(): { loadedPath: string; selectedPath: string; currentStatusMessage: string } {
    return {
      loadedPath: this.loadedPath,
      selectedPath: this.selectedPath,
      currentStatusMessage: this.currentStatusMessage,
    };
  }

  restoreState(state: { loadedPath?: string; selectedPath?: string; currentStatusMessage?: string } | null): void {
    if (!state) {
      return;
    }

    this.loadedPath = state.loadedPath ?? this.loadedPath;
    this.selectedPath = state.selectedPath ?? this.selectedPath ?? this.defaultGrammar;
    this.currentStatusMessage = state.currentStatusMessage ?? this.currentStatusMessage;
    this.refreshStatusMessage();
  }

  getGrammars(directory: string) {
    this.ligerFiles.browse(directory).subscribe({
      next: tree => this.grammarFileTree = tree,
      error: error => console.error("Failed to list the grammar directory:", error),
    });
  }
}

/** The store's grammar files as a tree for the picker: .lfg.glue, and .lfg without a
 *  .lfg.glue beside it (LiGER generates those). Lexica, rules and configs stay out. */
export function storeGrammarTree(manifest: GrammarStoreManifest): FileTree[] {
  const live = Object.entries(manifest.files)
    .filter(([, entry]) => !entry.deleted && entry.kind === 'text')
    .map(([path]) => path);
  const present = new Set(live);
  const grammars = live
    .filter(path => path.endsWith('.lfg.glue') || (path.endsWith('.lfg') && !present.has(path + '.glue')))
    .sort();
  const root: FileTree[] = [];
  for (const path of grammars) {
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
