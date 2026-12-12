import { Component, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { Subscription, combineLatest, from } from 'rxjs';
import { concatMap, distinctUntilChanged, map, switchMap, toArray } from 'rxjs/operators';
import { FileTree } from '../models/models';
import { LigerFileSource } from './liger-file-source.service';
import { LigerWorkspaceService, RuleSetOrigin } from './liger-workspace.service';
import { serverRelative } from './liger-paths';
import { StoreCopy, StoreCopyService } from './store-copy.service';
import { SyntaxSourceService } from '../syntax-source/syntax-source.service';
import { ToggleDisplayComponent } from '../utilities/toggle-display/toggle-display.component';

/** A folder the picker lists, and which of its files can be opened. */
export interface ConfigRoot {
  dir: string;
  label: string;
  keep: (name: string) => boolean;
}

const isConfig = (name: string) => /\.liger\.ya?ml$/i.test(name);

const ORIGIN_LABELS: Record<RuleSetOrigin, string> = {
  default: 'default at startup',
  grammar: 'from the grammar',
  selected: 'selected',
};

/** Where LiGER configs are picked from (GRAMMAR_STORE_PLAN.md Stage 6): the configs in the
 *  store copy of the grammar LiGER has loaded, so a store grammar is never paired with LiGER
 *  files from disk. In UD mode, the UD models' folders (a UD model is not a store grammar). */
export function configRoots(copy: StoreCopy | null, ud: boolean): ConfigRoot[] {
  if (ud) {
    return [{ dir: './grammars/ud', label: 'grammars/ud', keep: isConfig }];
  }
  return copy ? [{ dir: copy.root, label: `store ${copy.ref.store}, r${copy.ref.revision}`, keep: isConfig }] : [];
}

/** Picks the LiGER config independently of the grammar, like the grammar and testsuite
 *  selections beside it. It opens the choice in the shared LiGER workspace, so the rule set
 *  every view shows is the one picked here. */
@Component({
  selector: 'app-liger-config-loader',
  templateUrl: './liger-config-loader.component.html',
  styleUrls: ['./liger-config-loader.component.css'],
})
export class LigerConfigLoaderComponent implements OnInit, OnDestroy {

  fileTree: FileTree[] = [];
  /** The folders listed: empty until LiGER has a store grammar loaded. */
  roots: ConfigRoot[] = [];
  selectedPath = '';
  @ViewChild('picker') picker?: ToggleDisplayComponent;
  private directories = new Set<string>();
  private listing?: Subscription;

  constructor(private files: LigerFileSource, readonly workspace: LigerWorkspaceService,
              private storeCopy: StoreCopyService, private syntaxSource: SyntaxSourceService) {}

  ngOnInit(): void {
    this.listing = combineLatest([this.storeCopy.copy$, this.syntaxSource.kind$]).pipe(
      map(([copy, kind]) => configRoots(copy, kind === 'ud')),
      distinctUntilChanged((a, b) => a.map(r => r.dir).join('|') === b.map(r => r.dir).join('|')),
      // One folder at a time: concurrent HttpClient calls joined together have dropped a
      // response in this app before. A new copy replaces a listing still under way.
      switchMap(roots => from(roots).pipe(
        concatMap(root => this.files.browse(root.dir).pipe(map(children => ({ root, children })))),
        toArray(),
        map(listed => ({ roots, listed })),
      )),
    ).subscribe({
      next: ({ roots, listed }) => {
        this.roots = roots;
        this.fileTree = listed
          .map(({ root, children }) => ({
            name: root.label, path: root.dir, isDirectory: true,
            children: prune(children, root.keep),
          }))
          .filter(node => node.children.length > 0);
        this.directories = new Set(directoriesOf(this.fileTree));
      },
      error: error => console.error('[LiGER config] could not list configs', error),
    });
  }

  ngOnDestroy(): void {
    this.listing?.unsubscribe();
  }

  get statusMessage(): string {
    const state = this.workspace.state;
    if (state.loading) {
      return `Loading LiGER config: ${state.loading}…`;
    }
    if (state.openFailed) {
      return `Failed to load LiGER config: ${state.openFailed}`;
    }
    if (state.ruleSet) {
      const kind = state.ruleSet.kind === 'rules' ? 'rule file' : 'config';
      const origin = state.origin ? ` (${ORIGIN_LABELS[state.origin]})` : '';
      return `Currently loaded LiGER ${kind}: ${state.ruleSet.source}${origin}`;
    }
    return 'No LiGER config loaded.';
  }

  get canLoad(): boolean {
    return !!this.selectedPath && !this.directories.has(this.selectedPath);
  }

  onFileSelected(path: string): void {
    this.selectedPath = path;
  }

  load(): void {
    if (!this.canLoad) {
      return;
    }
    if (this.workspace.hasEdits && typeof window !== 'undefined'
        && !window.confirm(`Load ${this.selectedPath}? Your in-memory rule set edits will be lost.`)) {
      return;
    }
    this.workspace.open(serverRelative(this.selectedPath));
    if (this.picker) {
      this.picker.isHidden = true;
    }
  }
}

/** Keeps the files `keep` accepts and the folders that still hold one. */
function prune(nodes: FileTree[], keep: (name: string) => boolean): FileTree[] {
  return nodes.flatMap(node => {
    if (node.isDirectory) {
      const children = prune(node.children ?? [], keep);
      return children.length ? [{ ...node, children }] : [];
    }
    return keep(node.name) ? [node] : [];
  });
}

function directoriesOf(nodes: FileTree[]): string[] {
  return nodes.flatMap(node => node.isDirectory
    ? [node.path, ...directoriesOf(node.children ?? [])] : []);
}
