import { Component, ElementRef, ViewChild, OnInit, AfterViewInit, ChangeDetectorRef, OnChanges, OnDestroy, SimpleChanges, Input } from '@angular/core';
import { Subscription } from 'rxjs';
import { DataService } from "../../data.service";
import { FileTree } from "../../models/models";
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

  // Method to handle the file/folder selection from the file tree
  onFileSelected(path: string) {
    console.log("Selected path from file tree:", path);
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
    this.currentStatusMessage = `Loading grammar: ${path} ...`;
    this.updateGrammar(false, true);
  }

  // Method to change the grammar using the selected path
  updateGrammar(forceConfig = false, restoring = false) {
    if (!this.selectedPath) {
      console.error("No file or folder selected!");
      return;
    }

    console.log("Changing grammar to: " + this.selectedPath);

    // Update the current grammar string
    this.dataService.changeGrammar({ grammar: this.selectedPath}).subscribe(
      data => {
        console.log(data);
        if (data.hasOwnProperty("grammar") && data.grammar === "success") {
          console.log("Successfully changed grammar to: " + this.selectedPath);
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
        console.log('ERROR: ', error);
        this.failedPath = this.selectedPath;
          this.currentStatusMessage = "Failed to load grammar: " + this.selectedPath;
      }
    );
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
      this.currentStatusMessage = `Failed to load grammar: ${this.loadedPath}`;
      return;
    }
    if (this.syntaxSource.source.kind !== 'ud' && !sameFile(this.loadedPath, this.confirmedPath)) {
      // Handed in, not (yet) confirmed by LiGER: never claim it is loaded.
      this.currentStatusMessage = `Loading grammar: ${this.loadedPath} ...`;
      return;
    }
    const modified = this.selectedPath !== this.loadedPath;
    const note = this.configNote ? ` · ${this.configNote}` : '';
    const source = this.syntaxSource.source;
    this.currentStatusMessage = source.kind === 'ud'
      ? `Parsing with UD: Stanza model ${source.model} (${this.loadedPath})${note}`
      : `Currently loaded grammar: ${this.loadedPath}${modified ? ' (modified)' : ''}${note}`;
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
    console.log("Fetching grammars via POST request");

    this.dataService.getFileTree({ grammar : directory }).subscribe(
      data => {
        console.log(data)
        if (data.hasOwnProperty("children")) {
          console.log("Grammar file tree:", data.children);
          this.grammarFileTree = this.buildFileTree(data.children); // Pass only children
        }
      },
      error => {
        console.error("Failed to fetch grammars:", error);
      }
    );
  }


  buildFileTree(nodes: any[]): FileTree[] {
    return nodes.map(node => ({
      name: node.name,
      path: node.path,
      isDirectory: node.isDirectory || node.directory,  // Map correctly to isDirectory
      children: node.children && node.children.length > 0 ? this.buildFileTree(node.children) : []
    }));
  }
}
