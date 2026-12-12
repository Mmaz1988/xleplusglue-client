import { Injectable } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { BehaviorSubject, Observable, Subscription, firstValueFrom, from } from 'rxjs';
import { concatMap, distinctUntilChanged, map, toArray } from 'rxjs/operators';
import { LigerConfigField, LigerConfigTree, LigerRuleSet } from '../models/models';
import { LigerFileSource } from './liger-file-source.service';
import { sameStoreFile, storeFileOf } from './grammar-store-ref';
import { StoreCopyService } from './store-copy.service';
import { assembleFiles, absolutizeLexiconDirectives } from './liger-assembly';

/** One file of the active config. Keyed by its path: a file listed under two fields is one
 *  document, since it is one file. */
export interface WorkspaceDocument {
  path: string;
  name: string;
  /** The first field listing the file; decides its editor mode. */
  field: LigerConfigField;
  /** The text as read from LiGER; null until read (lexica are read when first selected). */
  loadedText: string | null;
  /** The text as edited in memory; equals loadedText while unedited. */
  currentText: string | null;
  /** Lexica: LiGER reads them from disk, so an in-memory edit could not take effect. */
  readOnly: boolean;
  /** The store revision an edit was made on, when that is older than the copy the file is
   *  shown from (another file was saved meanwhile): what saving it must not overwrite. */
  baseRevision?: number;
}

/** The last save to the store, for the file it was of. */
export interface WorkspaceSave {
  path: string;
  status: 'saving' | 'saved' | 'failed';
  message: string;
}

/** How the open rule set came to be open: the startup default, the loaded grammar's own
 *  config, or picked by hand (LiGER config selection, Open…). A hand-picked one stays when a
 *  grammar is loaded; the others give way to the grammar's config. */
export type RuleSetOrigin = 'default' | 'grammar' | 'selected';

export interface WorkspaceState {
  ruleSet: LigerRuleSet | null;
  tree: LigerConfigTree | null;
  documents: Record<string, WorkspaceDocument>;
  /** The path being opened, while it is. */
  loading: string | null;
  /** Why the last open or read failed, as LiGER put it. */
  error: string | null;
  /** The path the last open failed for, while what is shown is still the rule set before
   *  it; null once an open succeeds. */
  openFailed: string | null;
  /** How the open rule set came to be open; null while none is. */
  origin: RuleSetOrigin | null;
  /** The origin of the rule set being opened, while one is. */
  loadingOrigin: RuleSetOrigin | null;
  /** Whether the open in progress restores saved text (a session): nothing may replace it. */
  restoring: boolean;
  /** Rule and axiom files left out of runs, by path: a run sends its section without them.
   *  For trying a rule set without some of its files; nothing on disk changes. */
  excluded: string[];
  save: WorkspaceSave | null;
}

/** The fields whose files a run can leave out: lexica are LiGER's own, read from disk. */
export type SelectableField = Exclude<LigerConfigField, 'lexica'>;

const EMPTY: WorkspaceState = {
  ruleSet: null, tree: null, documents: {}, loading: null, error: null, openFailed: null,
  origin: null, loadingOrigin: null, restoring: false, excluded: [], save: null,
};

export function isEdited(doc: WorkspaceDocument | undefined): boolean {
  return !!doc && doc.loadedText !== null && doc.currentText !== doc.loadedText;
}

/** The active LiGER rule set as files, and the rule text each view sends: the one source of
 *  truth that replaces the per-view rules/axioms text fields (EDITOR_WORKSPACE_PLAN.md).
 *
 *  Edits are in memory until saved to the grammar store ({@link save}). An edited rule or
 *  axiom file applies to the next run either way, because rule and axiom text travels to
 *  LiGER and Vampire as request text: see {@link assembled}. */
@Injectable({ providedIn: 'root' })
export class LigerWorkspaceService {

  private readonly stateSubject = new BehaviorSubject<WorkspaceState>(EMPTY);
  readonly state$ = this.stateSubject.asObservable();

  readonly semantics$ = this.field$('semantics');
  readonly pragmatics$ = this.field$('pragmatics');
  readonly axioms$ = this.field$('axioms');

  private opening?: Subscription;

  constructor(private files: LigerFileSource, private storeCopy: StoreCopyService = new StoreCopyService()) {}

  get state(): WorkspaceState {
    return this.stateSubject.value;
  }

  get semantics(): string | null { return this.assembled('semantics'); }
  get pragmatics(): string | null { return this.assembled('pragmatics'); }
  get axioms(): string | null { return this.assembled('axioms'); }

  get hasEdits(): boolean {
    return Object.values(this.state.documents).some(isEdited);
  }

  isIncluded(path: string): boolean {
    return !this.state.excluded.includes(path);
  }

  /** Leaves `path` out of runs, or takes it back in. */
  setIncluded(path: string, included: boolean): void {
    this.setAllIncluded([path], included);
  }

  setAllIncluded(paths: string[], included: boolean): void {
    const excluded = included
      ? this.state.excluded.filter(path => !paths.includes(path))
      : [...new Set([...this.state.excluded, ...paths.filter(path => this.state.documents[path])])];
    if (excluded.length !== this.state.excluded.length) {
      this.patch({ excluded });
    }
  }

  /** Opens `path` unless something is open or opening already, so the first view to show
   *  the workspace loads the default and later views share what is open. */
  ensureOpen(path: string): void {
    if (!this.state.ruleSet && !this.state.loading) {
      this.open(path, undefined, 'default');
    }
  }

  /** Loads a config or single rule file: /load_rules for the assembled text, /config_tree
   *  for the files, then reads every rule and axiom file, one request at a time. They are
   *  read up front because editing one file of a section means assembling the section
   *  from all its files. A failure keeps what was open before.
   *
   *  `saved` restores a stored session: each listed file whose text differs from disk
   *  opens as an in-memory edit of it, in the same state change that opens the rule set, so
   *  nothing ever observes the disk text in between. A saved file the rule set no longer
   *  lists cannot be applied, and is reported as the error.
   *
   *  `excluded` leaves those files out of runs again (a session's, or reload's); a newly
   *  opened rule set otherwise runs with all its files. */
  open(path: string, saved?: Record<string, string>, origin: RuleSetOrigin = 'selected',
       excluded: string[] = []): void {
    this.openWith(path, origin, !!saved, null, () => excluded, documents => {
      const unapplied: string[] = [];
      for (const [filePath, text] of Object.entries(saved ?? {})) {
        // LiGER spells a listed file absolutely, a session's is rebased onto the copy's root.
        const doc = counterpart(documents, filePath);
        if (!doc || doc.readOnly || doc.loadedText === null) {
          unapplied.push(filePath);
        } else {
          documents[doc.path] = { ...doc, currentText: text,
            baseRevision: this.state.documents[doc.path]?.baseRevision };
        }
      }
      return unapplied;
    });
  }

  /** `applyEdits` puts in-memory text onto the files as read, and names what it could not
   *  place. It and `excluded` are asked once everything is read, so edits made while the
   *  files were being read count. */
  private openWith(path: string, origin: RuleSetOrigin, restoring: boolean, save: WorkspaceSave | null,
                   excluded: () => string[],
                   applyEdits: (documents: Record<string, WorkspaceDocument>) => string[]): void {
    this.opening?.unsubscribe();
    this.patch({ loading: path, loadingOrigin: origin, restoring, error: null, save });

    this.opening = this.files.loadRuleSet(path).pipe(
      concatMap(ruleSet => this.files.listConfig(path).pipe(map(tree => ({ ruleSet, tree })))),
      concatMap(({ ruleSet, tree }) => {
        const documents = documentsOf(tree);
        // Every file a rule or axiom section needs, even one that is also listed as a lexicon.
        const toRead = [...new Set(tree.sections
          .filter(section => section.field !== 'lexica')
          .flatMap(section => section.files.map(file => file.path)))];
        // Sequential on purpose: concurrent HttpClient calls joined with forkJoin have
        // silently dropped a response in this app before.
        return from(toRead).pipe(
          concatMap(filePath => this.files.read(filePath).pipe(map(text => ({ path: filePath, text })))),
          toArray(),
          map(texts => {
            for (const { path: filePath, text } of texts) {
              documents[filePath] = { ...documents[filePath], loadedText: text, currentText: text };
            }
            const unapplied = applyEdits(documents);
            const kept = excluded().map(filePath => counterpart(documents, filePath))
              .filter(doc => doc && !doc.readOnly).map(doc => doc!.path);
            return { ruleSet, tree, documents, unapplied, kept };
          }));
      }),
    ).subscribe({
      next: ({ ruleSet, tree, documents, unapplied, kept }) => {
        const error = unapplied.length
          ? `Saved text not applied, the rule set no longer lists: ${unapplied.join(', ')}`
          : null;
        this.stateSubject.next({ ruleSet, tree, documents, loading: null, error, openFailed: null,
          origin, loadingOrigin: null, restoring: false, excluded: kept, save });
      },
      error: err => this.patch({ loading: null, loadingOrigin: null, restoring: false,
        error: `Failed to open ${path}: ${reason(err)}`, openFailed: path }),
    });
  }

  /** Whether loading a grammar may open its config now: not over a hand-picked rule set,
   *  and not while a session's rule set is being restored. */
  get yieldsToGrammar(): boolean {
    const { loading, loadingOrigin, origin, restoring } = this.state;
    if (restoring) return false;
    return (loading ? loadingOrigin : origin) !== 'selected';
  }

  /** Drops the message of a failed open or read, e.g. when the session that asked for it is
   *  gone. What is open stays open. */
  clearError(): void {
    if (this.state.error || this.state.openFailed) {
      this.patch({ error: null, openFailed: null });
    }
  }

  /** The current text of every rule and axiom file, keyed by path: what a session stores so
   *  that `open(path, saved)` can bring the rule set back exactly. Lexica are left out, since
   *  they cannot be edited here. */
  fileTexts(): Record<string, string> {
    const texts: Record<string, string> = {};
    for (const doc of Object.values(this.state.documents)) {
      if (!doc.readOnly && doc.currentText !== null) {
        texts[doc.path] = doc.currentText;
      }
    }
    return texts;
  }

  /** Reads the open rule set from disk again without losing work: the config's file list
   *  and every unedited file come from disk, the in-memory edits of files it still lists and
   *  the files left out of runs stay. What loading a grammar does when its config is open
   *  already, so a changed config shows. */
  refresh(origin: RuleSetOrigin = this.state.origin ?? 'selected'): void {
    const { ruleSet, documents, excluded } = this.state;
    if (!ruleSet) {
      return;
    }
    const edits: Record<string, string> = {};
    for (const doc of Object.values(documents)) {
      if (isEdited(doc)) {
        edits[doc.path] = doc.currentText!;
      }
    }
    this.open(ruleSet.source, Object.keys(edits).length ? edits : undefined, origin, excluded);
  }

  /** Opens the rule set afresh from disk, as a new session starts: no edits, every file in
   *  runs, and no longer counted as picked by hand, so the next grammar opens its own. A
   *  rule set still being opened (a previous session's) is opened afresh instead. Returns
   *  whether anything is being opened. */
  reset(): boolean {
    const path = this.state.loading ?? this.state.ruleSet?.source;
    if (!path) {
      return false;
    }
    this.open(path, undefined, 'default');
    return true;
  }

  /** Opens the current rule set again, picking up changed files: from the store's current
   *  revision when it is a store's. Drops edits; keeps the files left out of runs. */
  reload(): void {
    const source = this.state.ruleSet?.source;
    if (!source) {
      return;
    }
    if (storeFileOf(source)) {
      this.reopenFromStore(source, null, () => []).catch(err =>
        this.patch({ error: `Failed to read the rule set from the store: ${reason(err)}` }));
    } else {
      this.open(source, undefined, this.state.origin ?? 'selected', this.state.excluded);
    }
  }

  /** Whether `path` is a rule or axiom file of the store. */
  isStored(path: string): boolean {
    return !this.state.documents[path]?.readOnly && !!storeFileOf(path);
  }

  /**
   * Saves a file's in-memory text to the grammar store, then shows the rule set from the
   * revision that made: LiGER copies it, so a new session or a config picked again has the
   * saved text too. Other files' edits stay, unsaved. LiGER's loaded grammar is untouched.
   *
   * `overwrite` is asked when the store's version is not the one the edit was made on; false
   * leaves both as they are. Resolves to whether the text is in the store.
   */
  async save(path: string, overwrite: (question: string) => boolean): Promise<boolean> {
    const doc = this.state.documents[path];
    const file = storeFileOf(path);
    const source = this.state.ruleSet?.source;
    if (!doc || !file || !source || !this.isStored(path) || !isEdited(doc)
        || this.state.loading || this.state.save?.status === 'saving') {
      return false;
    }
    const text = withLineEndsOf(doc.loadedText!, doc.currentText!);
    const base = doc.baseRevision ?? file.revision;
    this.patch({ save: { path, status: 'saving', message: 'Saving…' } });
    let revision: number | null = null;
    try {
      const now = await firstValueFrom(this.files.readStored(file.store, file.path));
      if (now?.text !== text) {
        const unchanged = (now?.sha256 ?? null) === await this.shaAt(file.store, file.path, base);
        if (!unchanged && !overwrite(`${doc.name} was ${now ? 'changed' : 'deleted'} in the grammar store since `
            + `you opened it (r${base}). Replace the store's version with yours?`)) {
          this.patch({ save: { path, status: 'failed', message: 'Not saved: the store has another version' } });
          return false;
        }
        revision = (await firstValueFrom(
          this.files.writeStored(file.store, file.path, text, now?.sha256 ?? null))).revision;
      }
    } catch (err) {
      this.patch({ save: { path, status: 'failed', message: `Not saved: ${reason(err)}` } });
      return false;
    }
    const message = revision === null ? 'The store has this text already' : `Saved to the store (r${revision})`;
    try {
      this.patch({ save: { path, status: 'saved', message } });
      await this.reopenFromStore(source, this.state.save, documents => this.carryEdits(documents, path));
    } catch (err) {
      this.patch({ save: { path, status: 'failed',
        message: `${message}, but LiGER could not read it back: ${reason(err)}` } });
    }
    return true;
  }

  /** The sha of a store file at a revision: null when that has no such file, undefined when
   *  the revision has left the store's history. */
  private async shaAt(store: string, path: string, revision: number): Promise<string | null | undefined> {
    try {
      return (await firstValueFrom(this.files.readStored(store, path, revision)))?.sha256 ?? null;
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 410) return undefined;
      throw err;
    }
  }

  /** Shows the open rule set, `source`, from a copy of the store's current revision. Nothing
   *  happens when another one was opened meanwhile. */
  private async reopenFromStore(source: string, save: WorkspaceSave | null,
                                applyEdits: (documents: Record<string, WorkspaceDocument>) => string[]): Promise<void> {
    const file = storeFileOf(source)!;
    const copy = await firstValueFrom(this.files.copyFromStore(file.store, file.path));
    if (this.state.ruleSet?.source !== source || this.state.loading) {
      return;
    }
    const root = copy.grammar.slice(0, -(file.path.length + 1));
    this.storeCopy.filesFrom({ store: file.store, revision: copy.revision, root });
    this.openWith(copy.grammar, this.state.origin ?? 'selected', true, save, () => this.state.excluded, applyEdits);
  }

  /** Puts the current edits onto the same files of a newer copy. An edit of any file but the
   *  one just saved was made on the older one, which its own save has to know. */
  private carryEdits(documents: Record<string, WorkspaceDocument>, saved: string): string[] {
    const unapplied: string[] = [];
    for (const old of Object.values(this.state.documents)) {
      if (!isEdited(old)) continue;
      const doc = counterpart(documents, old.path);
      if (!doc || doc.readOnly || doc.loadedText === null) {
        unapplied.push(old.path);
      } else if (withLineEndsOf(doc.loadedText, old.currentText!) !== doc.loadedText) {
        documents[doc.path] = { ...doc, currentText: old.currentText,
          baseRevision: old.path === saved ? undefined : old.baseRevision ?? storeFileOf(old.path)?.revision };
      }
    }
    return unapplied;
  }

  /** Reads a document not read yet (a lexicon, when a view first shows it). Which file a view
   *  shows is the view's own: two workspaces on one page can show different files of the same
   *  rule set, and share its edits. */
  load(path: string): void {
    const doc = this.state.documents[path];
    if (!doc) {
      return;
    }
    if (doc.loadedText === null) {
      this.files.read(path).subscribe({
        next: text => this.patchDocument(path, { loadedText: text, currentText: text }),
        error: err => this.patch({ error: `Failed to read ${path}: ${reason(err)}` }),
      });
    }
  }

  edit(path: string, text: string): void {
    const doc = this.state.documents[path];
    if (doc && !doc.readOnly && doc.loadedText !== null && doc.currentText !== text) {
      this.patchDocument(path, { currentText: text });
    }
  }

  revert(path: string): void {
    const doc = this.state.documents[path];
    if (doc && doc.loadedText !== null) {
      this.patchDocument(path, { currentText: doc.loadedText, baseRevision: undefined });
    }
  }

  /** The rule text a view sends for `field`. /load_rules' text while no file of the section
   *  is edited or left out, so an unedited rule set is exactly what LiGER assembled;
   *  otherwise the section assembled here from its included files, edits included. A
   *  section with every file left out is sent empty: '' where LiGER listed files, so it
   *  stays apart from a field the config does not list (null). */
  assembled(field: SelectableField): string | null {
    const { ruleSet, tree, documents } = this.state;
    if (!ruleSet || !tree) {
      return null;
    }
    const section = tree.sections.find(s => s.field === field);
    if (!section || !section.files.some(file => isEdited(documents[file.path]) || !this.isIncluded(file.path))) {
      return ruleSet[field];
    }
    const included = section.files.filter(file => this.isIncluded(file.path));
    if (!included.length) {
      return '';
    }
    const texts = included.map(file => {
      const text = documents[file.path]?.currentText;
      if (text === null || text === undefined) {
        // Never assemble around a missing file: a rule set short of a file looks exactly
        // like rules that do not match.
        throw new Error(`LiGER workspace: ${file.path} was not read, cannot assemble ${field}`);
      }
      return { path: file.path, text };
    });
    if (tree.kind === 'rules' && field === 'semantics') {
      // A single rule file is sent as its text alone, without a marker line.
      return absolutizeLexiconDirectives(texts[0].text, texts[0].path);
    }
    return assembleFiles(texts, field === 'axioms' ? 'axioms' : 'rules');
  }

  private field$(field: SelectableField): Observable<string | null> {
    return this.state$.pipe(map(() => this.assembled(field)), distinctUntilChanged());
  }

  private patch(changes: Partial<WorkspaceState>): void {
    this.stateSubject.next({ ...this.state, ...changes });
  }

  private patchDocument(path: string, changes: Partial<WorkspaceDocument>): void {
    const documents = { ...this.state.documents, [path]: { ...this.state.documents[path], ...changes } };
    this.patch({ documents });
  }
}

function documentsOf(tree: LigerConfigTree): Record<string, WorkspaceDocument> {
  const documents: Record<string, WorkspaceDocument> = {};
  for (const section of tree.sections) {
    for (const file of section.files) {
      const existing = documents[file.path];
      documents[file.path] = existing
        ? { ...existing, readOnly: existing.readOnly || section.field === 'lexica' }
        : {
          path: file.path, name: file.name, field: section.field,
          loadedText: null, currentText: null, readOnly: section.field === 'lexica',
        };
    }
  }
  return documents;
}

/** The document of the same store file in another copy, or of the same path. */
export function counterpart(documents: Record<string, WorkspaceDocument>, path: string): WorkspaceDocument | null {
  return documents[path] ?? Object.values(documents).find(doc => sameStoreFile(doc.path, path)) ?? null;
}

/** The editor turns CRLF into LF: an edited file keeps the line ends it had. */
function withLineEndsOf(original: string, text: string): string {
  return original.includes('\r\n') ? text.replace(/\r?\n/g, '\r\n') : text;
}

/** LiGER names the file and field at fault for a broken config in `error`. */
function reason(err: any): string {
  if (err?.status === 0) return 'the service is not reachable';
  return err?.error?.error ?? detailText(err?.error?.detail) ?? err?.error?.message ?? err?.message ?? String(err);
}

/** The Redis API's refusal: a text, or an object with a message (409). */
function detailText(detail: any): string | undefined {
  return typeof detail === 'string' ? detail : detail?.message;
}
