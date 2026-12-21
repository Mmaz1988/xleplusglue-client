import { Component, ElementRef, ViewChild, OnInit, AfterViewInit, ChangeDetectorRef, OnChanges, OnDestroy, SimpleChanges, Input } from '@angular/core';
import { Subscription } from 'rxjs';
import { DataService } from "../../data.service";
import { FileTree, LigerStoredGrammar } from "../../models/models";
import { HttpErrorResponse } from '@angular/common/http';
import {
  DEFAULT_GRAMMAR_STORE, StoreGrammarRef, describeGrammar, formatStoreRef, isStoreRef, isUdPath, parseStoreRef,
  pathTree, storeRefOfDiskPath, udGrammarPath,
} from '../../liger-workspace/grammar-store-ref';
import { StoreCopy, StoreCopyService } from '../../liger-workspace/store-copy.service';
import { tap } from 'rxjs/operators';
import {ToggleDisplayComponent} from "../toggle-display/toggle-display.component";  // Import tap operator
import { EventEmitter, Output } from '@angular/core';
import { APP_DEFAULTS } from '../../app-defaults';
import { LigerFileSource } from '../../liger-workspace/liger-file-source.service';
import { LigerWorkspaceService } from '../../liger-workspace/liger-workspace.service';
import { sameFile, serverRelative } from '../../liger-workspace/liger-paths';
import { SyntaxSourceService, stanzaModelOf } from '../../syntax-source/syntax-source.service';
import { ShownGrammarService } from '../../syntax-source/shown-grammar.service';
import { GrammarMemoryService } from './grammar-memory.service';
import { ParserReadinessService } from '../../syntax-source/parser-readiness.service';

@Component({
    selector: 'app-grammar-loader',
    templateUrl: './grammar-loader.component.html',
    styleUrls: ['./grammar-loader.component.css'],
    standalone: false
})
export class GrammarLoaderComponent implements OnInit,AfterViewInit, OnChanges, OnDestroy {

  @ViewChild('grammarListSelector') grammarListSelector: ElementRef;
  @ViewChild('statusMessage') statusMessageDiv: ElementRef;
  @ViewChild('toggleDisplayComponent') toggleDisplayComponent: ToggleDisplayComponent;

  @Output() grammarLoaded = new EventEmitter<string>();
  /** Every finished load, a restore's included (which `grammarLoaded` leaves out): the
   *  store copy LiGER loaded (for a UD model, wrote), or null when that failed. A view
   *  restoring a session reopens its rule set in that copy. */
  @Output() grammarSettled = new EventEmitter<{ path: string; copy: StoreCopy | null }>();
  /** After a load by hand or of the default: the grammar's LiGER config is being opened, or
   *  there is none to open. */
  @Output() configChosen = new EventEmitter<void>();
  @Input() loadedPath = '';
  /** Whether a loader with no `loadedPath` loads the default grammar when it is created.
   *  False where a session is about to be restored: its own grammar is loaded then
   *  (`restoreSessionGrammar`), and the default must not replace LiGER's grammar first. */
  @Input() loadOnInit = true;
  /** The view whose hand-picked grammar this loader remembers (GrammarMemoryService): shown
   *  again, the view loads that grammar rather than the default. Unset: nothing remembered. */
  @Input() rememberAs = '';
  /** The grammar loaded, its config included, when the view hands in none. */
  @Input() defaultGrammar: string = APP_DEFAULTS.grammar.ligerPath;
  currentStatusMessage: string = ""
  /** The grammar picked: a store reference (a UD model's folder in UD mode). */
  selectedPath: string = "";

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

  /** Grammars come from the Redis grammar store only, so a grammar is never paired with
   *  LiGER files from disk (GRAMMAR_STORE_PLAN.md Stage 6). A store grammar travels as a
   *  store reference (grammar-store-ref.ts); a disk path handed in (an old session, a pick
   *  remembered from before) is read as the same path in the store's current revision. */
  readonly storeName = DEFAULT_GRAMMAR_STORE;
  storeTree: FileTree[] = [];
  storeRevision: number | null = null;
  storeError = '';
  /** Said about the store revision on the last store load: the store has moved on, or a
   *  restored session's revision is gone and the current one was loaded instead. */
  storeNote = '';
  storeWarning = '';
  private switchSubscription?: Subscription;
  /** Loads asked for: only the latest one's answer counts. */
  private loads = 0;

  constructor(private dataService: DataService, private cd: ChangeDetectorRef,
              private ligerFiles: LigerFileSource, readonly workspace: LigerWorkspaceService,
              readonly syntaxSource: SyntaxSourceService,
              private memory: GrammarMemoryService = new GrammarMemoryService(),
              private storeCopy: StoreCopyService = new StoreCopyService(),
              private shownGrammar: ShownGrammarService = new ShownGrammarService(),
              private readiness: ParserReadinessService = new ParserReadinessService(syntaxSource)) {}

  ngOnInit() {
    if (!this.loadedPath && this.rememberAs && !this.syntaxSource.isUd) {
      this.loadedPath = this.memory.get(this.rememberAs) ?? '';
    }
    this.selectedPath = this.loadedPath || this.defaultGrammar;
    // The user switching between XLE and UD: the grammar side follows, its config included,
    // even over a config picked by hand -- an XLE config is no use to UD parses, nor the
    // reverse. (A switch with unsaved rule edits is refused: see NavigationComponent.)
    this.switchSubscription = this.syntaxSource.switched$.subscribe(source =>
      source.kind === 'ud' ? this.loadUdModel(source.model, true) : this.reloadXleGrammar());

    // Shown after a switch made elsewhere: the open config may still be the other parser's.
    const forceConfig = !this.openConfigFitsParser();
    const loadsDefault = !this.loadedPath && this.loadOnInit && this.syntaxSource.source.kind !== 'ud';
    const before = this.loads;
    this.loadStoreTree(loadsDefault ? paths => {
      // Not over a session's grammar handed in, or one picked, meanwhile.
      if (this.loads === before && this.selectedPath === this.defaultGrammar) this.loadDefault(paths, forceConfig);
    } : undefined);
    if (loadsDefault) {
      return;
    }
    if (this.loadedPath) {
      // The grammar this view shows is loaded on LiGER now: another view may have loaded a
      // different one since, and the status line must not claim what LiGER does not have.
      this.restoreSessionGrammar(this.loadedPath);
    } else if (!this.loadOnInit) {
      this.refreshStatusMessage();
    } else if (this.syntaxSource.source.kind === 'ud') {
      this.loadUdModel(this.syntaxSource.source.model, forceConfig);
    }
  }

  /** The default grammar is one of ours: a store without it (a new installation's is empty) is not
   *  asked for it. `paths`: the store's grammars, null when they could not be listed. */
  private loadDefault(paths: string[] | null, forceConfig: boolean): void {
    const path = parseStoreRef(this.defaultGrammar)?.path;
    if (!paths || !path || paths.includes(path)) {
      this.updateGrammar(forceConfig);
      return;
    }
    this.selectedPath = '';
    this.currentStatusMessage = paths.length ? 'No grammar loaded: pick one under Select grammar.'
      : 'No grammar loaded: the grammar store is empty. Upload a grammar folder in the Grammar explorer.';
    this.grammarSettled.emit({ path: '', copy: null });
  }

  ngOnDestroy(): void {
    this.switchSubscription?.unsubscribe();
    this.loads++;  // a load still running is no longer this view's
  }

  /** The store's UD rule folders (ud/<name> with a LiGER config). */
  udFolders: string[] = [];

  /** The UD menu: each installed Stanza model, and the store's rule folders named after it
   *  (en, en-toy). The model's own folder is offered even before the store lists it. */
  get udChoices(): Array<{ folder: string; label: string }> {
    const installed = this.syntaxSource.udModels.map(model => model.id);
    const choices: Array<{ folder: string; label: string }> = [];
    for (const model of this.syntaxSource.udModels) {
      choices.push({ folder: model.id, label: `${model.language} (${model.id}${model.package ? ', ' + model.package : ''})` });
      for (const folder of this.udFolders) {
        if (folder !== model.id && stanzaModelOf(folder, installed) === model.id) {
          choices.push({ folder, label: `${model.language} (${folder})` });
        }
      }
    }
    return choices;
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

  /** In UD mode the "grammar" is the model's folder in the store, ud/<model>: LiGER's UD
   *  rules and their config live there, and LiGER copies it as it does a grammar. XLE keeps
   *  its grammar loaded; UD parses do not use it. */
  private loadUdModel(model: string, forceConfig = false): void {
    if (this.loadedPath && !isUdPath(this.loadedPath)) {
      // Back from UD, the grammar is loaded at the store's latest revision.
      const ref = parseStoreRef(this.loadedPath);
      this.lastXlePath = ref ? formatStoreRef({ ...ref, revision: null }) : this.loadedPath;
    }
    this.selectedPath = udGrammarPath(model);
    this.currentStatusMessage = `Loading the UD model's LiGER files: ${describeGrammar(this.selectedPath)} ...`;
    this.updateGrammar(forceConfig);
  }

  private reloadXleGrammar(): void {
    this.selectedPath = this.lastXlePath || this.defaultGrammar;
    this.updateGrammar(true);
  }

  /** Whether the open (or opening) rule set is one for the session's parser: UD configs live
   *  under ud/ in the store. Nothing open fits, since the grammar's config opens anyway. */
  private openConfigFitsParser(): boolean {
    const source = this.workspace.state.loading ?? this.workspace.state.ruleSet?.source;
    return !source || isUdPath(source) === this.syntaxSource.isUd;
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
      if (path && path !== loaded.previousValue && !sameFile(path, this.confirmedPath)) {
        this.restoreSessionGrammar(path);
        return;
      }
    }
    if ((loaded && !loaded.firstChange) || (changes['selectedPath'] && !changes['selectedPath'].firstChange)) {
      this.refreshStatusMessage();
    }
  }

  loadStoreTree(listed?: (paths: string[] | null) => void): void {
    this.storeError = '';
    this.dataService.storeGrammars(this.storeName).subscribe({
      next: ({ revision, paths, udFolders }) => {
        this.storeRevision = revision;
        this.udFolders = udFolders ?? [];
        this.storeTree = pathTree(paths);
        if (!this.storeTree.length) {
          this.storeError = `The store '${this.storeName}' holds no grammar. Upload a grammar folder in the `
            + 'Grammar explorer.';
        }
        listed?.(paths);
      },
      error: () => {
        this.storeError = 'The grammar store is not reachable; see the Services page.';
        listed?.(null);
      },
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
   *  is its model's folder, which LiGER copies at the session's revision. */
  restoreSessionGrammar(path: string): void {
    if (!path) {
      return;
    }
    this.selectedPath = path;
    this.currentStatusMessage = `Loading grammar: ${describeGrammar(path)} ...`;
    this.updateGrammar(false, true);
  }

  /** Loads the selected grammar on LiGER, from the store. */
  updateGrammar(forceConfig = false, restoring = false) {
    if (!this.selectedPath) {
      console.error("No file or folder selected!");
      return;
    }
    const fromDisk = isStoreRef(this.selectedPath) ? '' : this.selectedPath;
    const storeRef = parseStoreRef(this.selectedPath) ?? storeRefOfDiskPath(this.selectedPath, this.storeName);
    if (!storeRef) {
      this.storeNote = '';
      this.storeWarning = `${this.selectedPath} is not a grammar of the store. Grammars are loaded from the `
        + 'grammar store only: pick one under Select grammar.';
      this.fail();
      return;
    }
    this.loadStoreGrammar(storeRef, forceConfig, restoring, false, fromDisk);
  }

  private fail(chosenUd = false): void {
    this.failedPath = this.selectedPath;
    if (!isUdPath(this.selectedPath)) {
      this.readiness.grammarFailed(this.selectedPath);
    }
    if (chosenUd) {
      // The session parses with the model all the same, without its LiGER files: it must not
      // go on recording the XLE grammar it had.
      this.loadedPath = this.selectedPath;
      this.confirmedPath = this.selectedPath;
      this.grammarLoaded.emit(this.selectedPath);
    }
    this.currentStatusMessage = `Failed to load grammar: ${describeGrammar(this.selectedPath)}`;
    this.grammarSettled.emit({ path: this.selectedPath, copy: null });
  }

  /**
   * A store grammar: LiGER writes the revision asked for (none: the current one) to its disk
   * and loads it. A restored session asks for the revision it used; if the store's history
   * no longer has it, the current revision is loaded and the loader says the grammar the
   * session used has changed and cannot be recovered (user, 2026-12-11). The session keeps
   * its own reference, so a run's parse report names the difference too. `fromDisk`: the
   * disk path the reference stands in for; for a session restored with one, the status line
   * notes that the grammar may have changed since (information, not a warning: the
   * session's exact grammar was never recorded).
   */
  private loadStoreGrammar(ref: StoreGrammarRef, forceConfig: boolean, restoring: boolean, gone = false,
                           fromDisk = ''): void {
    const asked = gone ? null : ref.revision;
    const ud = isUdPath(formatStoreRef(ref));
    const mine = ++this.loads;
    const request = { store: ref.store, path: ref.path, revision: asked };
    if (!ud) {
      this.shownGrammar.current = null;
      this.readiness.grammarLoading(formatStoreRef(ref));
    }
    (ud ? this.dataService.copyStoredFiles(request) : this.dataService.useStoredGrammar(request)).subscribe({
      next: (loaded: LigerStoredGrammar) => {
        if (mine !== this.loads) return;
        const resolved = formatStoreRef({ store: ref.store, path: ref.path, revision: loaded.revision });
        this.storeRevision = loaded.currentRevision;
        if (!ud) {
          this.shownGrammar.current = { store: ref.store, path: ref.path, revision: loaded.revision };
          this.readiness.grammarLoaded(resolved);
        }
        this.storeWarning = gone
          ? `This session used ${describeGrammar(formatStoreRef(ref))}. That revision has been modified since `
            + `and is no longer in the store's history, so it cannot be recovered; loaded the current r${loaded.revision}.`
          : '';
        this.storeNote = gone ? ''
          : restoring && fromDisk ? 'the grammar may have changed since the last use'
          : loaded.currentRevision > loaded.revision ? `the store has moved on to r${loaded.currentRevision}` : '';
        if (this.toggleDisplayComponent) {
          this.toggleDisplayComponent.isHidden = true;
        }
        this.selectedPath = resolved;
        this.loadedPath = resolved;
        this.confirmedPath = resolved;
        this.failedPath = '';
        const copy = this.storeCopy.loaded({ store: ref.store, path: ref.path, revision: loaded.revision },
          loaded.grammar);
        this.grammarSettled.emit({ path: resolved, copy });
        if (restoring) {
          this.refreshStatusMessage();
          return;
        }
        if (this.rememberAs && !ud) {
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
        if (mine !== this.loads) return;
        if (!gone && asked !== null && error instanceof HttpErrorResponse && error.status === 410) {
          this.loadStoreGrammar(ref, forceConfig, restoring, true, fromDisk);
          return;
        }
        console.error('[GrammarLoader] store grammar request failed', error);
        this.storeNote = '';
        this.storeWarning = ud && error instanceof HttpErrorResponse && error.status === 404
          ? `The store has no LiGER rules for this UD model (${ref.path}). Upload the folder with them in the Grammar explorer.` : '';
        this.fail(ud && !restoring);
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
        this.configChosen.emit();
      },
      error: error => {
        console.warn('[Grammar] could not list LiGER configs for', grammarPath, error);
        if (this.configsFor === grammarPath) this.configChosen.emit();
      },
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
        ? `Selected grammar: ${describeGrammar(this.selectedPath)}`
        : '';
      return;
    }

    if (sameFile(this.loadedPath, this.failedPath)) {
      this.currentStatusMessage = `Failed to load grammar: ${describeGrammar(this.loadedPath)}`;
      return;
    }
    if (!sameFile(this.loadedPath, this.confirmedPath)) {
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
      ? `Parsing with UD: Stanza model ${this.syntaxSource.stanzaModel} (${describeGrammar(this.loadedPath)})${note}`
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
}
