import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { GrammarLoaderComponent } from './grammar-loader.component';
import { GrammarMemoryService } from './grammar-memory.service';
import { sameFile, serverRelative } from '../../liger-workspace/liger-paths';
import { LigerFileSource } from '../../liger-workspace/liger-file-source.service';
import { LigerWorkspaceService } from '../../liger-workspace/liger-workspace.service';
import { FILES, RULE_SET, TREE, fileSourceSpy } from '../../liger-workspace/liger-workspace.testing';
import { SyntaxSourceService } from '../../syntax-source/syntax-source.service';
import { XLE_SOURCE } from '../../models/models';
import { StoreCopyService } from '../../liger-workspace/store-copy.service';
import { throwError } from 'rxjs';

/** The /use_stored_grammar request standing in for a disk path under grammars/. */
const req = (disk: string, revision: number | null = null) =>
  ({ store: 'grammars', path: disk.replace(/^\.\/grammars\//, ''), revision });
const copyOf = (path: string, revision = 3) => `./grammar_store_cache/grammars/r${revision}/${path}`;
const resolved = (disk: string, revision = 3) => `store:grammars/${req(disk).path}@r${revision}`;

/**
 * Loading a grammar opens its LiGER config, unless one was picked by hand or a session's is
 * being restored. Built by hand: GrammarLoaderComponent's TestBed spec needs HttpClient it
 * is not given. The workspace is the real one, over a fake file source.
 */
describe('GrammarLoaderComponent, the grammar\'s LiGER config', () => {
  const PREFIXED = '/Users/me/liger/./grammars/dev/g/liger/g.liger.yaml';
  const RELATIVE = './grammars/dev/g/liger/g.liger.yaml';
  let files: jasmine.SpyObj<LigerFileSource>;
  let workspace: LigerWorkspaceService;
  let loader: GrammarLoaderComponent;
  let syntaxSource: SyntaxSourceService;
  let dataService: { storeGrammars: jasmine.Spy; useStoredGrammar: jasmine.Spy; copyStoredFiles: jasmine.Spy };
  let storeCopy: StoreCopyService;

  beforeEach(() => {
    files = fileSourceSpy();
    files.listConfigsForGrammar.and.returnValue(of([PREFIXED]));
    TestBed.configureTestingModule({ providers: [{ provide: LigerFileSource, useValue: files }] });
    workspace = TestBed.inject(LigerWorkspaceService);
    spyOn(workspace, 'open').and.callThrough();
    syntaxSource = TestBed.inject(SyntaxSourceService);
    dataService = {
      storeGrammars: jasmine.createSpy('storeGrammars').and.returnValue(of({ revision: 3,
        paths: ['dev/lfgxdrt_inference_grammar/main_lfgxdrt_inference_grammar.lfg.glue'] })),
      useStoredGrammar: jasmine.createSpy('useStoredGrammar').and.callFake(
        ({ store, path, revision }: any) => of({ grammar: copyOf(path, revision ?? 3), store, revision: revision ?? 3,
          currentRevision: 3 })),
      copyStoredFiles: jasmine.createSpy('copyStoredFiles').and.callFake(
        ({ store, path, revision }: any) => of({ grammar: copyOf(path, revision ?? 3), store, revision: revision ?? 3,
          currentRevision: 3 })),
    };
    storeCopy = new StoreCopyService();
    loader = new GrammarLoaderComponent(dataService as any, { detectChanges: () => {} } as any, files, workspace,
      syntaxSource, new GrammarMemoryService(), storeCopy);
    // Loaded and confirmed, as before a grammar's config is opened in the app.
    loader.restoreSessionGrammar('./grammars/dev/g/g.lfg');
    dataService.useStoredGrammar.calls.reset();
  });

  it('reads LiGER\'s prefixed paths back as the relative ones sessions store', () => {
    expect(serverRelative(PREFIXED)).toBe(RELATIVE);
    expect(serverRelative(RELATIVE)).toBe(RELATIVE);
    expect(sameFile(PREFIXED, 'grammars/dev/g/liger/g.liger.yaml')).toBeTrue();
    expect(sameFile(RELATIVE, './grammars/dev/other.liger.yaml')).toBeFalse();
  });

  it('opens the grammar\'s config over the startup default, as from the grammar', () => {
    workspace.ensureOpen(RULE_SET.source);
    expect(workspace.state.origin).toBe('default');

    loader.openGrammarConfig('./grammars/dev/g/g.lfg');

    expect(workspace.open).toHaveBeenCalledWith(RELATIVE, undefined, 'grammar');
  });

  it('keeps a config picked by hand, and says so', () => {
    workspace.open(RULE_SET.source);  // LiGER config selection / Open…
    (workspace.open as jasmine.Spy).calls.reset();

    loader.openGrammarConfig('./grammars/dev/g/g.lfg');

    expect(workspace.open).not.toHaveBeenCalled();
    expect(loader.configNote).toContain('selected by hand');
    expect(loader.currentStatusMessage).toContain('selected by hand');
  });

  it('never replaces a session\'s rule set while it is being restored', () => {
    const tree = new Subject<any>();
    files.listConfig.and.returnValue(tree);
    workspace.open(RULE_SET.source, { '/res/rules/p.liger': 'P SAVED' }, 'grammar');
    (workspace.open as jasmine.Spy).calls.reset();

    loader.openGrammarConfig('./grammars/dev/g/g.lfg');

    expect(workspace.open).not.toHaveBeenCalled();
  });

  it('reads the grammar\'s config from disk again when it is already open, keeping edits', () => {
    files.listConfigsForGrammar.and.returnValue(of([RULE_SET.source]));
    workspace.ensureOpen(RULE_SET.source);
    workspace.edit('/res/rules/a.liger', 'A EDITED');
    workspace.setIncluded('/res/axioms/x.p', false);
    (workspace.open as jasmine.Spy).calls.reset();

    loader.openGrammarConfig('./grammars/dev/g/g.lfg');

    expect(workspace.open).toHaveBeenCalledWith(RULE_SET.source, { '/res/rules/a.liger': 'A EDITED' },
      'grammar', ['/res/axioms/x.p']);
    expect(workspace.state.origin).toBe('grammar');
    expect(workspace.hasEdits).toBeTrue();
    expect(workspace.isIncluded('/res/axioms/x.p')).toBeFalse();
  });

  it('shows a file added to the config when the grammar is loaded again', () => {
    files.listConfigsForGrammar.and.returnValue(of([RULE_SET.source]));
    workspace.ensureOpen(RULE_SET.source);
    const withNewFile = JSON.parse(JSON.stringify(TREE));
    withNewFile.sections[1].files.push({ path: '/res/rules/q.liger', name: 'q.liger', inScope: true, count: 1 });
    files.listConfig.and.returnValue(of(withNewFile));
    files.read.and.callFake((path: string) => of(path === '/res/rules/q.liger' ? 'Q RULES\n' : FILES[path]));

    loader.openGrammarConfig('./grammars/dev/g/g.lfg');

    expect(workspace.state.documents['/res/rules/q.liger']?.loadedText).toBe('Q RULES\n');
  });

  it('opens nothing when the grammar has no config, or several, and says so', () => {
    files.listConfigsForGrammar.and.returnValue(of([]));
    loader.openGrammarConfig('./grammars/dev/g/g.lfg');
    expect(loader.configNote).toBe('no LiGER config beside it');

    files.listConfigsForGrammar.and.returnValue(of([PREFIXED, '/x/./grammars/dev/g/other.liger.yaml']));
    loader.openGrammarConfig('./grammars/dev/g/g.lfg');
    expect(loader.configNote).toContain('2 LiGER configs');

    expect(workspace.open).not.toHaveBeenCalled();
  });

  it('drops a late answer for a grammar that is no longer the loaded one', () => {
    const late = new Subject<string[]>();
    files.listConfigsForGrammar.and.returnValues(late, of([]));

    loader.openGrammarConfig('./grammars/a.lfg');
    loader.openGrammarConfig('./grammars/b.lfg');
    late.next([PREFIXED]);

    expect(workspace.open).not.toHaveBeenCalled();
  });

  describe('in a UD session', () => {
    const UD_CONFIG = '/Users/me/liger/./grammar_store_cache/grammars/r3/ud/en/liger/ud-lfgxdrt.liger.yaml';
    let loaded: string[];

    beforeEach(() => {
      files.listConfigsForGrammar.and.callFake((path: string) =>
        of(path === copyOf('ud/en') ? [UD_CONFIG] : [PREFIXED]));
      syntaxSource.setUdModels([{ id: 'en', language: 'English', package: 'combined' }]);
      loaded = [];
      loader.grammarLoaded.subscribe(path => loaded.push(path));
      loader.ngOnInit();
      // The XLE grammar the loader shows was loaded at init; the switch is what is under test.
      dataService.useStoredGrammar.calls.reset();
    });

    afterEach(() => loader.ngOnDestroy());

    it('switching to UD opens the model\'s config and reports its folder as the grammar', () => {
      syntaxSource.select({ kind: 'ud', model: 'en' });

      expect(loaded).toEqual(['store:grammars/ud/en@r3']);
      expect(workspace.open).toHaveBeenCalledWith('./grammar_store_cache/grammars/r3/ud/en/liger/ud-lfgxdrt.liger.yaml', undefined, 'grammar');
      expect(loader.currentStatusMessage).toContain('Stanza model en');
      expect(loader.currentStatusMessage).toContain('store grammars, r3');
      expect(dataService.copyStoredFiles).toHaveBeenCalledOnceWith({ store: 'grammars', path: 'ud/en', revision: null });
      expect(storeCopy.files?.root).toBe('./grammar_store_cache/grammars/r3');
      expect(dataService.useStoredGrammar).not.toHaveBeenCalled();
    });

    it('picking a model from the list makes the session UD', () => {
      loader.selectUdModel('en');

      expect(syntaxSource.source).toEqual({ kind: 'ud', model: 'en' });
      expect(loader.isLoadedUdModel('en')).toBeTrue();
      expect(loaded).toEqual(['store:grammars/ud/en@r3']);
    });

    it('switching back to XLE loads the XLE grammar it had before, at the store\'s latest revision', () => {
      syntaxSource.select({ kind: 'ud', model: 'en' });
      syntaxSource.select(XLE_SOURCE);

      expect(dataService.useStoredGrammar).toHaveBeenCalledWith(req('./grammars/dev/g/g.lfg'));
      expect(loaded).toEqual(['store:grammars/ud/en@r3', resolved('./grammars/dev/g/g.lfg')]);
      expect((workspace.open as jasmine.Spy).calls.mostRecent().args[0]).toBe(RELATIVE);
    });

    it('a switch opens the other parser\'s config even over one picked by hand', () => {
      workspace.open(RULE_SET.source);  // LiGER config selection / Open…: picked by hand
      (workspace.open as jasmine.Spy).calls.reset();

      syntaxSource.select({ kind: 'ud', model: 'en' });
      expect((workspace.open as jasmine.Spy).calls.mostRecent().args)
        .toEqual(['./grammar_store_cache/grammars/r3/ud/en/liger/ud-lfgxdrt.liger.yaml', undefined, 'grammar']);

      // A restored session marks its config as picked by hand, too.
      workspace.open('./grammar_store_cache/grammars/r3/ud/en/liger/ud-lfgxdrt.liger.yaml', undefined, 'selected');
      (workspace.open as jasmine.Spy).calls.reset();
      syntaxSource.select(XLE_SOURCE);
      expect((workspace.open as jasmine.Spy).calls.mostRecent().args).toEqual([RELATIVE, undefined, 'grammar']);
    });

    it('a model the store has no files for still becomes the session\'s, and the loader says so', () => {
      dataService.copyStoredFiles.and.returnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
      syntaxSource.select({ kind: 'ud', model: 'de' });

      expect(loaded).toEqual(['store:grammars/ud/de']);  // not the XLE grammar it had
      expect(loader.storeWarning).toContain('ud/de');
      expect(loader.currentStatusMessage).toContain('Failed');
    });

    it('drops a UD answer that comes after the switch back to XLE', () => {
      const late = new Subject<any>();
      dataService.copyStoredFiles.and.returnValue(late);
      syntaxSource.select({ kind: 'ud', model: 'en' });
      syntaxSource.select(XLE_SOURCE);
      late.next({ grammar: copyOf('ud/en'), store: 'grammars', revision: 3, currentRevision: 3 });

      expect(loader.loadedPath).toBe(resolved('./grammars/dev/g/g.lfg'));
      expect(loaded).toEqual([resolved('./grammars/dev/g/g.lfg')]);
    });

    it('a restored UD session changes nothing on the grammar side', () => {
      syntaxSource.restore({ kind: 'ud', model: 'en' });

      expect(loaded).toEqual([]);
      expect(workspace.open).not.toHaveBeenCalled();
    });
  });

  describe('mounted after a switch made on another page', () => {
    function mount(): GrammarLoaderComponent {
      const fresh = new GrammarLoaderComponent(dataService as any, { detectChanges: () => {} } as any, files, workspace,
        syntaxSource, new GrammarMemoryService(), storeCopy);
      fresh.ngOnInit();
      return fresh;
    }

    it('opens the parser\'s config when the open one is the other parser\'s, picked by hand or not', () => {
      files.listConfigsForGrammar.and.callFake((path: string) =>
        of(path === copyOf('ud/en') ? ['/x/./grammar_store_cache/grammars/r3/ud/en/liger/ud-lfgxdrt.liger.yaml'] : [PREFIXED]));
      workspace.open('./grammars/dev/g/liger/g.liger.yaml', undefined, 'selected');
      syntaxSource.restore({ kind: 'ud', model: 'en' });
      (workspace.open as jasmine.Spy).calls.reset();

      const fresh = mount();

      expect((workspace.open as jasmine.Spy).calls.mostRecent().args)
        .toEqual(['./grammar_store_cache/grammars/r3/ud/en/liger/ud-lfgxdrt.liger.yaml', undefined, 'grammar']);
      fresh.ngOnDestroy();
    });

    it('keeps a hand-picked config that fits the parser', () => {
      workspace.open(RULE_SET.source, undefined, 'selected');
      (workspace.open as jasmine.Spy).calls.reset();

      const fresh = mount();

      expect(workspace.open).not.toHaveBeenCalled();
      expect(fresh.configNote).toContain('selected by hand');
      fresh.ngOnDestroy();
    });
  });

  describe('a restored session\'s grammar', () => {
    const SESSION = './grammars/demo/fracas/main_fracas_grammar.lfg.glue';

    beforeEach(() => {
      loader.loadedPath = '';
      files.listConfigsForGrammar.calls.reset();
    });

    it('loads the grammar it shows when it is created, so the status line is what LiGER has', () => {
      loader.loadedPath = SESSION;
      loader.ngOnInit();

      expect(dataService.useStoredGrammar).toHaveBeenCalledWith(req(SESSION));
      expect(dataService.useStoredGrammar).toHaveBeenCalledTimes(1);
      expect(files.listConfigsForGrammar).not.toHaveBeenCalled();
      loader.ngOnDestroy();
    });

    it('a view that remembers a grammar picked by hand loads it again instead of the default', () => {
      const memory = new GrammarMemoryService();
      const chat = () => {
        const view = new GrammarLoaderComponent(dataService as any, { detectChanges: () => {} } as any, files,
          workspace, syntaxSource, memory, storeCopy);
        view.rememberAs = 'chat';
        return view;
      };
      const first = chat();
      first.ngOnInit();
      expect(dataService.useStoredGrammar.calls.mostRecent().args[0])
        .toEqual(req('./grammars/dev/lfgxdrt_inference_grammar/main_lfgxdrt_inference_grammar.lfg.glue'));

      first.selectedPath = SESSION;  // a disk path: the same grammar in the store
      first.updateGrammar();
      first.ngOnDestroy();
      dataService.useStoredGrammar.calls.reset();

      const again = chat();
      again.ngOnInit();
      expect(dataService.useStoredGrammar.calls.allArgs()).toEqual([[req(SESSION)]]);
      expect(again.loadedPath).toBe(resolved(SESSION));
      again.ngOnDestroy();
    });

    it('does not load the default first when a session is about to be restored', () => {
      loader.loadOnInit = false;
      loader.ngOnInit();

      expect(dataService.useStoredGrammar).not.toHaveBeenCalled();
      loader.ngOnDestroy();
    });

    it('the default grammar of chat and analysis is the LFGxDRT inference grammar in the store', () => {
      expect(loader.defaultGrammar)
        .toBe('store:grammars/dev/lfgxdrt_inference_grammar/main_lfgxdrt_inference_grammar.lfg.glue');
    });

    it('loads the default when no session is restored, as before', () => {
      loader.ngOnInit();

      expect(dataService.useStoredGrammar).toHaveBeenCalledWith(
        req('./grammars/dev/lfgxdrt_inference_grammar/main_lfgxdrt_inference_grammar.lfg.glue'));
      loader.ngOnDestroy();
    });

    it('asks LiGER for no default grammar the store does not have, as in a new installation', () => {
      for (const [paths, message] of [[[], 'Upload a grammar folder'], [['mine/a.lfg'], 'pick one']] as const) {
        dataService.storeGrammars.and.returnValue(of({ revision: 0, paths: [...paths] }));
        const settled: unknown[] = [];
        const view = new GrammarLoaderComponent(dataService as any, { detectChanges: () => {} } as any, files,
          workspace, syntaxSource, new GrammarMemoryService(), storeCopy);
        view.grammarSettled.subscribe(load => settled.push(load));
        view.ngOnInit();
        expect(dataService.useStoredGrammar).not.toHaveBeenCalled();
        expect(view.currentStatusMessage).toContain(message);
        expect(settled).toEqual([{ path: '', copy: null }]);
        view.ngOnDestroy();
      }
    });

    it('loads a grammar handed in while the store was being listed, not the default', () => {
      const listed = new Subject<any>();
      dataService.storeGrammars.and.returnValue(listed);
      const view = new GrammarLoaderComponent(dataService as any, { detectChanges: () => {} } as any, files,
        workspace, syntaxSource, new GrammarMemoryService(), storeCopy);
      view.ngOnInit();
      view.restoreSessionGrammar(SESSION);
      listed.next({ revision: 3, paths: ['dev/lfgxdrt_inference_grammar/main_lfgxdrt_inference_grammar.lfg.glue'] });
      expect(dataService.useStoredGrammar.calls.allArgs()).toEqual([[req(SESSION)]]);
      view.ngOnDestroy();
    });

    it('loads the session\'s grammar on LiGER without opening its config or reporting a change', () => {
      const emitted: string[] = [];
      loader.grammarLoaded.subscribe(path => emitted.push(path));

      loader.restoreSessionGrammar(SESSION);

      expect(dataService.useStoredGrammar).toHaveBeenCalledWith(req(SESSION));
      expect(loader.loadedPath).toBe(resolved(SESSION));
      expect(loader.currentStatusMessage).toContain('demo/fracas/main_fracas_grammar.lfg.glue (store grammars, r3)');
      expect(files.listConfigsForGrammar).not.toHaveBeenCalled();
      expect(emitted).toEqual([]);
    });

    it('notes that a session\'s disk grammar may have changed, loading the store\'s copy of it', () => {
      const settled: any[] = [];
      loader.grammarSettled.subscribe(event => settled.push(event));

      loader.restoreSessionGrammar(SESSION);

      // Information in the status line, not a warning: the session's exact grammar was never recorded.
      expect(loader.storeWarning).toBe('');
      expect(loader.currentStatusMessage).toBe('Currently loaded grammar: demo/fracas/main_fracas_grammar.lfg.glue '
        + '(store grammars, r3) · the grammar may have changed since the last use');
      expect(settled.length).toBe(1);
      expect(settled[0].path).toBe(resolved(SESSION));
      expect(settled[0].copy.root).toBe('./grammar_store_cache/grammars/r3');
      expect(storeCopy.current?.ref).toEqual({ store: 'grammars', path: 'demo/fracas/main_fracas_grammar.lfg.glue', revision: 3 });
    });

    it('a pick from the store is not warned about; a path outside grammars/ fails and says why', () => {
      loader.selectedPath = 'store:grammars/dev/g/g.lfg';
      loader.updateGrammar();
      expect(loader.storeWarning).toBe('');

      const settled: any[] = [];
      loader.grammarSettled.subscribe(event => settled.push(event));
      loader.selectedPath = '/elsewhere/x.lfg';
      dataService.useStoredGrammar.calls.reset();
      loader.updateGrammar();
      expect(dataService.useStoredGrammar).not.toHaveBeenCalled();
      expect(loader.storeWarning).toContain('is not a grammar of the store');
      expect(loader.currentStatusMessage).toBe('Failed to load grammar: /elsewhere/x.lfg');
      expect(settled).toEqual([{ path: '/elsewhere/x.lfg', copy: null }]);
    });

    it('loads a grammar a view hands in later, and calls it loaded only once LiGER confirms', () => {
      const answer = new Subject<any>();
      dataService.useStoredGrammar.and.returnValue(answer);
      loader.loadOnInit = false;
      loader.ngOnInit();

      loader.loadedPath = SESSION;
      loader.ngOnChanges({ loadedPath: { currentValue: SESSION, previousValue: '', firstChange: false,
        isFirstChange: () => false } });

      expect(dataService.useStoredGrammar).toHaveBeenCalledWith(req(SESSION));
      expect(loader.currentStatusMessage).toContain('Loading grammar');
      answer.next({ grammar: copyOf(req(SESSION).path), store: 'grammars', revision: 3, currentRevision: 3 });
      expect(loader.currentStatusMessage).toBe('Currently loaded grammar: demo/fracas/main_fracas_grammar.lfg.glue '
        + '(store grammars, r3) · the grammar may have changed since the last use');

      // The same grammar handed in again is not loaded again, nor its resolved reference.
      dataService.useStoredGrammar.calls.reset();
      loader.ngOnChanges({ loadedPath: { currentValue: SESSION, previousValue: SESSION, firstChange: false,
        isFirstChange: () => false } });
      loader.ngOnChanges({ loadedPath: { currentValue: resolved(SESSION), previousValue: SESSION, firstChange: false,
        isFirstChange: () => false } });
      expect(dataService.useStoredGrammar).not.toHaveBeenCalled();
      loader.ngOnDestroy();
    });

    it('keeps saying a handed-in grammar failed to load', () => {
      dataService.useStoredGrammar.and.returnValue(throwError(() => new Error('LiGER refused it')));
      loader.loadOnInit = false;
      loader.ngOnInit();

      loader.loadedPath = SESSION;
      loader.ngOnChanges({ loadedPath: { currentValue: SESSION, previousValue: '', firstChange: false,
        isFirstChange: () => false } });
      loader.ngOnChanges({ selectedPath: { currentValue: SESSION, previousValue: '', firstChange: false,
        isFirstChange: () => false } } as any);

      expect(loader.currentStatusMessage).toBe(`Failed to load grammar: ${SESSION}`);
      loader.ngOnDestroy();
    });

    it('asks LiGER nothing for a session without a grammar', () => {
      loader.restoreSessionGrammar('');
      expect(dataService.useStoredGrammar).not.toHaveBeenCalled();
    });

    it('copies a UD session\'s files at its revision, an older session\'s at the current one', () => {
      const settled: any[] = [];
      loader.grammarSettled.subscribe(s => settled.push(s));
      loader.restoreSessionGrammar('store:grammars/ud/en@r2');
      expect(dataService.copyStoredFiles.calls.mostRecent().args[0].revision).toBe(2);
      loader.restoreSessionGrammar('./grammars/ud/en');
      expect(dataService.copyStoredFiles.calls.mostRecent().args[0]).toEqual({ store: 'grammars', path: 'ud/en', revision: null });

      expect(dataService.useStoredGrammar).not.toHaveBeenCalled();
      expect(loader.loadedPath).toBe('store:grammars/ud/en@r3');
      expect(settled.map(s => s.copy.root)).toEqual(['./grammar_store_cache/grammars/r2', './grammar_store_cache/grammars/r3']);
      expect(files.listConfigsForGrammar).not.toHaveBeenCalled();
    });
  });
});
