import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';

import { GrammarLoaderComponent } from './grammar-loader.component';
import { grammarCandidates, grammarMains, pathTree } from '../../liger-workspace/grammar-store-ref';
import { ShownGrammarService } from '../../syntax-source/shown-grammar.service';
import { GrammarMemoryService } from './grammar-memory.service';
import { LigerFileSource } from '../../liger-workspace/liger-file-source.service';
import { LigerWorkspaceService } from '../../liger-workspace/liger-workspace.service';
import { fileSourceSpy } from '../../liger-workspace/liger-workspace.testing';
import { SyntaxSourceService } from '../../syntax-source/syntax-source.service';
import { LigerStoredGrammar } from '../../models/models';
import { ParserReadinessService } from '../../syntax-source/parser-readiness.service';

/**
 * Store grammars in the grammar loader (GRAMMAR_STORE_PLAN.md): a pick loads the store's
 * current revision and fixes it in the reference the views and sessions keep; restoring
 * asks for that revision again, and says so when the store's history no longer has it.
 * Built by hand, as grammar-loader-configs.spec.ts is.
 */
describe('GrammarLoaderComponent, grammars from the grammar store', () => {
  const COPY = '/srv/liger/./grammar_store_cache/grammars/r9/dev/g/main.lfg.glue';
  let files: jasmine.SpyObj<LigerFileSource>;
  let loader: GrammarLoaderComponent;
  let data: { storeGrammars: jasmine.Spy; useStoredGrammar: jasmine.Spy; grammarStoreManifest: jasmine.Spy };
  let emitted: string[];
  let memory: GrammarMemoryService;
  let shown: ShownGrammarService;

  const answer = (revision: number, currentRevision = revision): LigerStoredGrammar =>
    ({ grammar: COPY.replace('/r9/', `/r${revision}/`), store: 'grammars', revision, currentRevision });

  beforeEach(() => {
    files = fileSourceSpy();
    files.listConfigsForGrammar.and.returnValue(of([]));
    TestBed.configureTestingModule({ providers: [{ provide: LigerFileSource, useValue: files }] });
    data = {
      storeGrammars: jasmine.createSpy('storeGrammars').and.returnValue(of({ revision: 9, paths: ['dev/g/main.lfg.glue'] })),
      useStoredGrammar: jasmine.createSpy('useStoredGrammar'),
      grammarStoreManifest: jasmine.createSpy('grammarStoreManifest'),
    };
    memory = new GrammarMemoryService();
    shown = new ShownGrammarService();
    loader = new GrammarLoaderComponent(data as any, { detectChanges: () => {} } as any, files,
      TestBed.inject(LigerWorkspaceService), TestBed.inject(SyntaxSourceService), memory, undefined, shown);
    loader.rememberAs = 'chat';
    emitted = [];
    loader.grammarLoaded.subscribe(path => emitted.push(path));
  });

  it('names the grammar LiGER confirmed as the one shown, and none while loading or after a failure', () => {
    const pending = new Subject<LigerStoredGrammar>();
    data.useStoredGrammar.and.returnValue(of(answer(9)));
    loader.onStoreFileSelected('dev/g/main.lfg.glue');
    loader.updateGrammar();
    expect(shown.current).toEqual({ store: 'grammars', path: 'dev/g/main.lfg.glue', revision: 9 });

    data.useStoredGrammar.and.returnValue(pending);
    loader.updateGrammar();
    expect(shown.current).toBeNull();
    pending.error(new HttpErrorResponse({ status: 502 }));
    expect(shown.current).toBeNull();
  });

  it('tells the parse buttons whether a grammar is ready: loading, loaded, failed', () => {
    const readiness = new ParserReadinessService(TestBed.inject(SyntaxSourceService));
    const own = new GrammarLoaderComponent(data as any, { detectChanges: () => {} } as any, files,
      TestBed.inject(LigerWorkspaceService), TestBed.inject(SyntaxSourceService), memory, undefined, shown, readiness);
    const pending = new Subject<LigerStoredGrammar>();
    data.useStoredGrammar.and.returnValue(pending);
    own.onStoreFileSelected('dev/g/main.lfg.glue');
    own.updateGrammar();
    expect(readiness.grammarState).toBe('loading');
    expect(readiness.blockedReason).toBe('The grammar is still loading.');
    pending.next(answer(9));
    expect(readiness.grammarState).toBe('loaded');
    expect(readiness.blockedReason).toBeNull();

    data.useStoredGrammar.and.returnValue(throwError(() => new HttpErrorResponse({ status: 502 })));
    own.updateGrammar();
    expect(readiness.grammarState).toBe('failed');
    expect(readiness.blockedReason).toContain('could not be loaded');
  });

  it('offers each Stanza model with the store\'s rule folders named after it (en, en-toy)', () => {
    const source = TestBed.inject(SyntaxSourceService);
    source.setUdModels([{ id: 'en', language: 'English', package: 'combined_charlm' } as any,
      { id: 'de', language: 'German' } as any]);
    data.storeGrammars.and.returnValue(of({ revision: 9, paths: [], udFolders: ['de', 'en', 'en-toy', 'fr-x'] }));
    loader.loadStoreTree();

    expect(loader.udChoices).toEqual([
      { folder: 'en', label: 'English (en, combined_charlm)' },
      { folder: 'en-toy', label: 'English (en-toy)' },
      { folder: 'de', label: 'German (de)' },
    ]);  // fr-x: no French model installed
  });

  it('loads a pick at the current revision and keeps that revision', () => {
    data.useStoredGrammar.and.returnValue(of(answer(9)));
    loader.onStoreFileSelected('dev/g/main.lfg.glue');
    loader.updateGrammar();

    expect(data.useStoredGrammar).toHaveBeenCalledWith({ store: 'grammars', path: 'dev/g/main.lfg.glue', revision: null });
    expect(emitted).toEqual(['store:grammars/dev/g/main.lfg.glue@r9']);
    expect(memory.get('chat')).toBe('store:grammars/dev/g/main.lfg.glue');  // the latest, next time
    // The grammar's config is looked for beside the copy LiGER loaded.
    expect(files.listConfigsForGrammar).toHaveBeenCalledWith(COPY);
    expect(loader.currentStatusMessage).toContain('dev/g/main.lfg.glue (store grammars, r9)');
    expect(loader.currentStatusMessage).not.toContain('(modified)');
  });

  it('restores the revision a session used, and says the store moved on', () => {
    data.useStoredGrammar.and.returnValue(of(answer(5, 9)));
    loader.restoreSessionGrammar('store:grammars/dev/g/main.lfg.glue@r5');

    expect(data.useStoredGrammar).toHaveBeenCalledWith({ store: 'grammars', path: 'dev/g/main.lfg.glue', revision: 5 });
    expect(emitted).toEqual([]);  // restoring is not a change to the session
    expect(loader.storeWarning).toBe('');
    expect(loader.currentStatusMessage).toContain('r5');
    expect(loader.currentStatusMessage).toContain('the store has moved on to r9');
  });

  it('loads the current revision with a warning when the session\'s one is gone', () => {
    data.useStoredGrammar.and.callFake((request: { revision: number | null }) => request.revision === 5
      ? throwError(() => new HttpErrorResponse({ status: 410 }))
      : of(answer(9)));
    loader.restoreSessionGrammar('store:grammars/dev/g/main.lfg.glue@r5');

    expect(data.useStoredGrammar.calls.allArgs().map(([r]) => r.revision)).toEqual([5, null]);
    expect(loader.loadedPath).toBe('store:grammars/dev/g/main.lfg.glue@r9');
    expect(loader.storeWarning).toContain('has been modified since');
    expect(loader.storeWarning).toContain('cannot be recovered');
    expect(emitted).toEqual([]);  // the session keeps its own reference, so its reports flag it
  });

  it('reports any other failure as a failed load, without retrying', () => {
    data.useStoredGrammar.and.returnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    loader.restoreSessionGrammar('store:grammars/dev/g/missing.lfg@r5');
    expect(data.useStoredGrammar).toHaveBeenCalledTimes(1);
    expect(loader.currentStatusMessage).toContain('Failed to load grammar');
  });

  it('a pick after a restore that warned clears the warning', () => {
    data.useStoredGrammar.and.callFake((r: { revision: number | null }) => r.revision === 5
      ? throwError(() => new HttpErrorResponse({ status: 410 })) : of(answer(9)));
    loader.restoreSessionGrammar('store:grammars/dev/g/main.lfg.glue@r5');
    expect(loader.storeWarning).not.toBe('');
    loader.onStoreFileSelected('dev/g/main.lfg.glue');
    loader.updateGrammar();
    expect(loader.storeWarning).toBe('');
  });

  it('lists the store\'s grammars when it is created, with no disk listing', () => {
    data.useStoredGrammar.and.returnValue(of(answer(9)));
    loader.ngOnInit();
    expect(data.storeGrammars).toHaveBeenCalledWith('grammars');
    expect(loader.storeTree.map(n => n.name)).toEqual(['dev']);
    expect(files.browse).not.toHaveBeenCalled();
    loader.ngOnDestroy();
  });

  it('lists the store\'s grammars: main files with a CONFIG, not lexica or generated files', () => {
    const entry = { kind: 'text' as const, sha256: 's', revision: 1, updatedAt: '', updatedBy: '' };
    const manifest = { store: 'grammars', revision: 3, files: {
      'dev/g/main.lfg.glue': entry,
      'dev/g/main.lfg': entry,
      'dev/g/lexica/lex.lfg.glue': entry,
      'dev/plain.lfg': entry,
      'dev/g/liger/g.liger.yaml': entry,
      'dev/g/tok.fst': { ...entry, kind: 'binary' as const },
      'dev/gone.lfg': { revision: 2, updatedAt: '', updatedBy: '', deleted: true },
    } };
    expect(grammarCandidates(manifest)).toEqual(['dev/g/lexica/lex.lfg.glue', 'dev/g/main.lfg.glue', 'dev/plain.lfg']);
    const mains = grammarMains({
      'dev/g/main.lfg.glue': { text: '"comment"\nDEMO   ENGLISH   CONFIG (1.0)\n  ROOTCAT S.\n' },
      'dev/g/lexica/lex.lfg.glue': { text: 'A ENGLISH LEXICON (1.0)\nowl N * @Y.\n' },
      'dev/plain.lfg': { text: 'P ENGLISH CONFIG(1.0)\n' },
    });
    expect(mains).toEqual(['dev/g/main.lfg.glue', 'dev/plain.lfg']);
    const flat = (nodes: ReturnType<typeof pathTree>): string[] => nodes.flatMap(n => n.isDirectory ? flat(n.children) : [n.path]);
    expect(flat(pathTree(mains))).toEqual(mains);
    expect(pathTree(mains)[0].name).toBe('dev');
  });
});
