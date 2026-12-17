import { AfterViewInit, Component, ElementRef, Input, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { Subscription } from 'rxjs';
import { EditorComponent } from '../editor/editor.component';
import { SyntaxSourceService } from '../syntax-source/syntax-source.service';
import { isUdEntry, sameStoreFile, storeCopyRootOf } from './grammar-store-ref';
import { StoreCopyService } from './store-copy.service';
import { FileTree, LigerConfigField, LigerConfigTreeFile, LigerConfigTreeSection } from '../models/models';
import { LigerFileSource } from './liger-file-source.service';
import { LigerWorkspaceService, SelectableField, WorkspaceDocument, WorkspaceState, counterpart, isEdited } from './liger-workspace.service';

const FIELD_ICONS: Record<LigerConfigField, string> = {
  semantics: 'account_tree',
  pragmatics: 'forum',
  lexica: 'menu_book',
  axioms: 'functions',
};

const COUNT_UNITS: Record<LigerConfigField, string> = {
  semantics: 'rules',
  pragmatics: 'rules',
  lexica: 'labels',
  axioms: 'formulas',
};

const EDITOR_MODES: Record<LigerConfigField, string> = {
  semantics: 'liger',
  pragmatics: 'liger',
  lexica: 'text',
  axioms: 'vampire',
};

/** The active LiGER config as a working tree beside one editor pane, laid out after
 *  ../xle-grammar-explorer: the tree fills a resizable left pane, and the whole workspace is
 *  a box of fixed height, so it takes the place a rules editor used to and displaces
 *  nothing (EDITOR_WORKSPACE_PLAN.md). State lives in LigerWorkspaceService, so every view
 *  showing a workspace shows the same rule set and the same in-memory edits. */
@Component({
    selector: 'app-liger-workspace',
    templateUrl: './liger-workspace.component.html',
    styleUrls: ['./liger-workspace.component.css'],
    standalone: false
})
export class LigerWorkspaceComponent implements OnInit, AfterViewInit, OnDestroy {

  @ViewChild('editor') editor?: EditorComponent;
  @ViewChild('rightPane') rightPane?: ElementRef<HTMLElement>;

  /** Where "Open…" browses while no rule set is open and LiGER has no store grammar loaded;
   *  otherwise the open config's scope, or the store copy. (No rule set opens by default: a
   *  grammar's config opens with the grammar, from its store copy.) */
  @Input() browseDirectory = './grammars';
  /** The section this view opens on (its first file): the parse view shows semantics,
   *  post-processing pragmatics. Which file is open is per view; the rule set and its edits
   *  are shared by every view. */
  @Input() preferField: LigerConfigField = 'semantics';
  /** Overrides the workspace's height, which is otherwise an editor's (the shared
   *  --editor-height) plus the toolbar; its bottom edge can be dragged either way. */
  @Input() height: string | null = null;

  state!: WorkspaceState;
  sections: LigerConfigTreeSection[] = [];
  /** The file this view shows. */
  activePath: string | null = null;
  active: WorkspaceDocument | null = null;

  /** The tree pane's share of the width, as in the explorer. */
  splitFraction = 0.3;
  /** Whether the tree starts shown. Hidden by default, so the editor keeps the room a rules
   *  editor always had; a view where the workspace has a tab to itself can start it open. */
  @Input() treeOpen = false;
  /** Whether the list of files a run uses, below the editor, is expanded. */
  runFilesOpen = false;
  browsing = false;
  browseTree: FileTree[] = [];
  /** The folder "Open…" is showing; ".." goes up from it. */
  browseDir = '';
  browseLoading = false;

  private collapsedFields = new Set<LigerConfigField>();
  private openBrowseDirs = new Set<string>();
  private dragging = false;

  /** Set while the editor is being filled from state. app-editor emits contentChange for
   *  its own updateContent, twice (cleared, then filled): without this, switching files
   *  would briefly record the new file as emptied, and the rule text as changed. */
  private hydrating = false;
  private subscription?: Subscription;
  private resizes?: ResizeObserver;

  constructor(readonly workspace: LigerWorkspaceService, private files: LigerFileSource,
              private host: ElementRef<HTMLElement>, private storeCopy: StoreCopyService,
              private syntaxSource: SyntaxSourceService) {}

  ngOnInit(): void {
    this.subscription = this.workspace.state$.subscribe(state => {
      this.state = state;
      this.sections = state.tree?.sections ?? [];
      if (!this.activePath || !state.documents[this.activePath]) {
        // The same file of a newer store copy after a save, else the first one.
        this.activePath = (this.activePath && counterpart(state.documents, this.activePath)?.path)
          || this.firstFile(state);
      }
      this.active = this.activePath ? state.documents[this.activePath] ?? null : null;
      if (this.active && this.active.loadedText === null) {
        this.workspace.load(this.active.path);  // a lexicon, read when first shown
      }
      this.syncEditor();
    });
  }

  ngAfterViewInit(): void {
    this.syncEditor();
    // CodeMirror measures itself once. Re-measure whenever the editor's pane changes size:
    // when the box's bottom edge or the divider is dragged, when the tree is shown or
    // hidden, and when an app-toggle-display showing it switches from display: none, which
    // CodeMirror would otherwise render blank.
    if (typeof ResizeObserver !== 'undefined') {
      this.resizes = new ResizeObserver(() => this.editor?.refresh());
      this.resizes.observe(this.rightPane?.nativeElement ?? this.host.nativeElement);
    }
  }

  ngOnDestroy(): void {
    this.subscription?.unsubscribe();
    this.resizes?.disconnect();
  }

  get mode(): string {
    return this.active ? EDITOR_MODES[this.active.field] : 'liger';
  }

  get sourceName(): string {
    const source = this.state?.ruleSet?.source ?? '';
    return source.substring(source.lastIndexOf('/') + 1);
  }

  isEdited(path: string): boolean {
    return isEdited(this.state.documents[path]);
  }

  isReadOnly(path: string): boolean {
    return !!this.state.documents[path]?.readOnly;
  }

  /** Whether runs use `path`. Lexica are always used; they are not LiGER request text. */
  isIncluded(path: string): boolean {
    return this.isReadOnly(path) || this.workspace.isIncluded(path);
  }

  /** The sections a run can leave files out of: rules and axioms, each with files. */
  get runSections(): LigerConfigTreeSection[] {
    return this.sections.filter(section => section.field !== 'lexica' && section.files.length);
  }

  /** Every rule and axiom file once, even one listed under two fields. */
  private get runFiles(): string[] {
    return [...new Set(this.runSections.flatMap(section => section.files.map(file => file.path)))];
  }

  get runFileCount(): number {
    return this.runFiles.length;
  }

  get includedRunFileCount(): number {
    return this.runFiles.filter(path => this.workspace.isIncluded(path)).length;
  }

  runFilesSummary(): string {
    const total = this.runFileCount;
    const included = this.includedRunFileCount;
    return included === total ? `all ${total} files` : `${included} of ${total} files`;
  }

  sectionIncluded(section: LigerConfigTreeSection): 'all' | 'some' | 'none' {
    const included = section.files.filter(file => this.workspace.isIncluded(file.path)).length;
    return included === section.files.length ? 'all' : included ? 'some' : 'none';
  }

  setIncluded(path: string, event: Event): void {
    this.workspace.setIncluded(path, (event.target as HTMLInputElement).checked);
  }

  /** A section's box: takes in every file of a section with one left out, else leaves all out. */
  setSectionIncluded(section: LigerConfigTreeSection, event: Event): void {
    this.workspace.setAllIncluded(section.files.map(file => file.path),
      (event.target as HTMLInputElement).checked);
  }

  includeAll(): void {
    this.workspace.setAllIncluded(this.runFiles, true);
  }

  runSectionTooltip(section: LigerConfigTreeSection): string {
    const field = section.field as SelectableField;
    switch (this.sectionIncluded(section)) {
      case 'all': return `${field}: runs use every file`;
      case 'some': return `${field}: runs use the checked files only`;
      default: return field === 'pragmatics'
        ? 'pragmatics: no file selected, so post-processing is skipped'
        : `${field}: no file selected, runs send none`;
    }
  }

  toggleRunFiles(): void {
    this.runFilesOpen = !this.runFilesOpen;
  }

  /** Where "Open…" starts: the open config's scope, so a grammar's other configs are one
   *  click away; ".." leads up to the project's grammars folder and no further. */
  get browseRoot(): string {
    const scope = this.state?.tree?.scope;
    const project = this.projectRoot;
    if (!scope) {
      return project ?? this.browseDirectory;
    }
    return project && !isWithin(scope, project) ? project : scope;
  }

  /** The project's grammars folder: for a config in a store copy, that copy (LiGER reports
   *  the checkout's grammars/, which a store grammar must not be paired with); else as
   *  LiGER reports it; null if it has none. */
  get projectRoot(): string | null {
    const scope = this.state?.tree?.scope;
    if (scope) {
      return storeCopyRootOf(scope) ?? this.state?.tree?.projectRoot ?? null;
    }
    return this.storeCopy.files?.root ?? null;
  }

  /** ".." stops at the project's grammars folder, so browsing cannot leave the project. */
  get canBrowseUp(): boolean {
    const project = this.projectRoot;
    return !project || (isWithin(this.browseDir, project) && trimSlash(this.browseDir) !== trimSlash(project));
  }

  countLabel(file: LigerConfigTreeFile): string {
    return `${file.count}${this.isEdited(file.path) ? '*' : ''}`;
  }

  countTooltip(field: LigerConfigField, file: LigerConfigTreeFile): string {
    const text = `${file.count} ${COUNT_UNITS[field]}`;
    return this.isEdited(file.path) ? `${text} on disk; the in-memory edit is not counted` : text;
  }

  /** A section's total, or empty when a file could not be counted. */
  sectionCount(section: LigerConfigTreeSection): string {
    if (section.files.some(file => file.count === null)) {
      return '';
    }
    const total = section.files.reduce((sum, file) => sum + (file.count ?? 0), 0);
    const edited = section.files.some(file => this.isEdited(file.path));
    return `${total}${edited ? '*' : ''}`;
  }

  sectionCountTooltip(section: LigerConfigTreeSection): string {
    const total = this.sectionCount(section).replace('*', '');
    return total
      ? `${total} ${COUNT_UNITS[section.field]} in ${section.files.length} file(s)`
      : `${section.files.length} file(s); LiGER could not count them all`;
  }

  get browseDirName(): string {
    return this.browseDir.replace(/\/+$/, '');
  }

  toggleTree(): void {
    this.treeOpen = !this.treeOpen;
  }

  fieldTooltip(section: LigerConfigTreeSection): string {
    if (section.present) {
      return `${section.field}: ${section.files.length} file(s) listed in the config`;
    }
    return section.field === 'pragmatics'
      ? 'pragmatics: none listed, so post-processing is skipped'
      : `${section.field}: none listed`;
  }

  fieldIcon(field: LigerConfigField): string {
    return FIELD_ICONS[field];
  }

  isCollapsed(field: LigerConfigField): boolean {
    return this.collapsedFields.has(field);
  }

  toggleSection(field: LigerConfigField): void {
    if (!this.collapsedFields.delete(field)) {
      this.collapsedFields.add(field);
    }
  }

  select(path: string): void {
    if (!this.state.documents[path]) {
      return;
    }
    this.activePath = path;
    this.active = this.state.documents[path];
    this.workspace.load(path);
    this.syncEditor();
  }

  /** The first file of the preferred section, or of the first section that has one. */
  private firstFile(state: WorkspaceState): string | null {
    const sections = state.tree?.sections ?? [];
    const preferred = sections.find(section => section.field === this.preferField)?.files[0];
    return (preferred ?? sections.flatMap(section => section.files)[0])?.path ?? null;
  }

  onEditorChange(text: string): void {
    if (!this.hydrating && this.active) {
      this.workspace.edit(this.active.path, text);
    }
  }

  revert(): void {
    if (this.active) {
      this.workspace.revert(this.active.path);
    }
  }

  get canSave(): boolean {
    return !!this.active && this.isEdited(this.active.path) && this.workspace.isStored(this.active.path)
      && !this.state.loading && this.state.save?.status !== 'saving';
  }

  get saveTooltip(): string {
    return !this.active || this.workspace.isStored(this.active.path)
      ? 'Save this file to the grammar store'
      : 'Not a rule or axiom file of the grammar store: download it to keep an edit';
  }

  /** What became of the last save, while this view shows its file and it is still so. */
  get saveNote(): { text: string; failed: boolean } | null {
    const save = this.state.save;
    if (!save || !sameStoreFile(save.path, this.active?.path)
        || (save.status === 'saved' && !this.state.loading && this.isEdited(this.active!.path))) {
      return null;
    }
    return { text: save.message, failed: save.status === 'failed' };
  }

  save(): void {
    if (this.canSave) {
      void this.workspace.save(this.active!.path, question => window.confirm(question));
    }
  }

  download(): void {
    if (this.active) {
      this.editor?.downloadFile(this.active.name);
    }
  }

  reload(): void {
    if (this.confirmDroppingEdits('Read the rule set again?')) {
      this.workspace.reload();
    }
  }

  toggleBrowse(): void {
    this.browsing = !this.browsing;
    if (this.browsing) {
      this.browseInto(this.browseRoot);
    }
  }

  /** Shows `dir`'s folders and files. */
  browseInto(dir: string): void {
    this.browseDir = dir;
    this.browseTree = [];
    this.openBrowseDirs.clear();
    this.browseLoading = true;
    this.files.browse(dir).subscribe({
      next: tree => {
        // As in the config picker: UD rules are no use to an XLE session.
        this.browseTree = this.syntaxSource.isUd ? tree : tree.filter(node => !isUdEntry(node.path));
        this.browseLoading = false;
      },
      error: err => { this.browseLoading = false; console.error('Failed to list', dir, err); },
    });
  }

  /** Goes up one folder. Lexically: ".." of a symlinked folder is its link's parent, which is
   *  where the user came from. */
  browseUp(): void {
    if (!this.canBrowseUp) {
      return;
    }
    const dir = this.browseDir.replace(/\/+$/, '');
    const cut = dir.lastIndexOf('/');
    if (cut > 0) {
      this.browseInto(dir.substring(0, cut));
    } else if (cut === 0) {
      this.browseInto('/');
    } else {
      this.browseInto(`${dir}/..`);
    }
  }

  isBrowseOpen(path: string): boolean {
    return this.openBrowseDirs.has(path);
  }

  toggleBrowseDir(path: string): void {
    if (!this.openBrowseDirs.delete(path)) {
      this.openBrowseDirs.add(path);
    }
  }

  isConfigFile(name: string): boolean {
    return /\.liger\.ya?ml$/i.test(name);
  }

  openBrowsed(path: string): void {
    if (path && this.confirmDroppingEdits(`Open ${path}?`)) {
      this.browsing = false;
      this.workspace.open(path);
    }
  }

  startDrag(event: MouseEvent): void {
    event.preventDefault();
    this.dragging = true;
  }

  onDrag(event: MouseEvent): void {
    if (!this.dragging) {
      return;
    }
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.splitFraction = Math.min(0.6, Math.max(0.15, (event.clientX - box.left) / box.width));
  }

  endDrag(): void {
    this.dragging = false;
  }

  /** Puts the active document's text into the editor when it differs from what the editor
   *  shows: on switching files, on revert, on an edit made in another view's workspace.
   *  Not on the user's own typing, which already matches. */
  private syncEditor(): void {
    if (!this.editor) {
      return;
    }
    const text = this.active?.currentText ?? '';
    if (this.editor.getContent() !== text) {
      this.hydrating = true;
      try {
        this.editor.updateContent(text);
      } finally {
        this.hydrating = false;
      }
    }
  }

  private confirmDroppingEdits(question: string): boolean {
    if (!this.workspace.hasEdits || typeof window === 'undefined') {
      return true;
    }
    return window.confirm(`${question} Your in-memory edits will be lost.`);
  }
}

const trimSlash = (path: string) => path.replace(/\/+$/, '');

/** Whether `path` is `root` or lies under it, lexically (both are real paths from LiGER). */
function isWithin(path: string, root: string): boolean {
  const p = trimSlash(path);
  const r = trimSlash(root);
  return p === r || p.startsWith(`${r}/`);
}
