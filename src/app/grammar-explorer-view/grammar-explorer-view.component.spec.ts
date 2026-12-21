import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { FormsModule } from '@angular/forms';
import { Component, Input, NO_ERRORS_SCHEMA } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';

import { XleOracle } from 'xle-grammar-explorer';
import { LigerXleOracle } from './liger-xle-oracle';
import { GrammarExplorerViewComponent } from './grammar-explorer-view.component';
import { DataService } from '../data.service';
import { SyntaxSourceService } from '../syntax-source/syntax-source.service';
import { GrammarStoreSummary, GrammarUploadResult, XLE_SOURCE } from '../models/models';
import { guessDestination, normalizeFolder } from './grammar-upload';
import { SERVICE_CONFIG } from '../service-addresses';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

/** Stands in for the library's explorer: these specs are about the view around it. */
@Component({
    selector: 'app-grammar-explorer', template: '',
    standalone: false
})
class FakeExplorerComponent {
  static created = 0;
  @Input() directory?: string;
  constructor() { FakeExplorerComponent.created++; }
}

const DEFAULT = 'dev/lfgxdrt_inference_grammar/main_lfgxdrt_inference_grammar.lfg.glue';
const FRACAS = 'demo/fracas/main_fracas_grammar.lfg.glue';
const LAST_GRAMMAR_KEY = 'xleplusglue.shared-grammar';

describe('GrammarExplorerViewComponent', () => {
  let fixture: ComponentFixture<GrammarExplorerViewComponent>;
  let view: GrammarExplorerViewComponent;
  let data: jasmine.SpyObj<DataService>;

  const UPLOAD_KEY = 'xleplusglue.grammar-upload';
  beforeEach(() => { localStorage.removeItem(LAST_GRAMMAR_KEY); localStorage.removeItem(UPLOAD_KEY); });
  afterEach(() => { localStorage.removeItem(LAST_GRAMMAR_KEY); localStorage.removeItem(UPLOAD_KEY); });

  async function create(stores: Observable<{ stores: GrammarStoreSummary[] }>,
                        grammars: string[] = [DEFAULT, FRACAS],
                        manifest: Observable<any> = of({ files: {} })): Promise<HTMLElement> {
    data = jasmine.createSpyObj<DataService>('DataService',
      ['grammarStores', 'storeGrammars', 'grammarStoreManifest', 'uploadGrammarFolder', 'readGrammarStore']);
    data.grammarStores.and.returnValue(stores);
    data.storeGrammars.and.returnValue(of({ revision: 9, paths: grammars }));
    data.grammarStoreManifest.and.returnValue(manifest);
    await TestBed.configureTestingModule({
    declarations: [GrammarExplorerViewComponent, FakeExplorerComponent],
    schemas: [NO_ERRORS_SCHEMA],
    imports: [FormsModule],
    providers: [{ provide: DataService, useValue: data }, provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting()]
}).compileComponents();
    FakeExplorerComponent.created = 0;
    fixture = TestBed.createComponent(GrammarExplorerViewComponent);
    view = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  const explorers = () =>
    fixture.debugElement.queryAll((d) => d.componentInstance instanceof FakeExplorerComponent);
  const ONE_STORE = of({ stores: [{ store: 'grammars', revision: 9, fileCount: 80 }] });

  it('opens the app\'s default grammar of the grammars store', async () => {
    await create(of({ stores: [
      { store: 'scratch', revision: 2, fileCount: 3 },
      { store: 'grammars', revision: 9, fileCount: 80 },
    ] }));
    expect(data.storeGrammars).toHaveBeenCalledWith('grammars');
    expect(explorers().length).toBe(1);
    expect(explorers()[0].componentInstance.directory).toBe(`store:grammars/${DEFAULT}`);
    expect(view.pickerOpen).toBeFalse();
  });

  it('shows the store\'s grammars in the app\'s file tree and opens the one picked, once', async () => {
    const element = await create(ONE_STORE);
    view.togglePicker();
    fixture.detectChanges();
    const tree = fixture.debugElement.query((d) => d.name === 'app-file-tree');
    const nodes = (tree.properties['fileTree'] as { name: string }[]).map(n => n.name);
    expect(nodes).toEqual(['demo', 'dev']);

    // A click selects; Open (or a double click) opens.
    tree.triggerEventHandler('nodeSelected', FRACAS);
    fixture.detectChanges();
    expect(FakeExplorerComponent.created).toBe(1);
    element.querySelector<HTMLButtonElement>('.picker button.open')!.click();
    fixture.detectChanges();

    expect(view.pickerOpen).toBeFalse();
    expect(explorers()[0].componentInstance.directory).toBe(`store:grammars/${FRACAS}`);
    expect(localStorage.getItem(LAST_GRAMMAR_KEY)).toBe(`store:grammars/${FRACAS}`);
    expect(FakeExplorerComponent.created).toBe(2);
    fixture.detectChanges();
    expect(FakeExplorerComponent.created).toBe(2);

    view.togglePicker();
    fixture.detectChanges();
    fixture.debugElement.query((d) => d.name === 'app-file-tree').triggerEventHandler('nodeDoubleClicked', DEFAULT);
    fixture.detectChanges();
    expect(explorers()[0].componentInstance.directory).toBe(`store:grammars/${DEFAULT}`);
  });

  describe('with rules for a UD model in the store', () => {
    const UD = 'ud/en/liger/ud-lfgxdrt.liger.yaml';
    const settle = async () => { await new Promise(resolve => setTimeout(resolve)); fixture.detectChanges(); };
    const leaves = (nodes = view.tree): string[] => nodes.flatMap(n => n.isDirectory ? leaves(n.children) : [n.path]);
    const manifest = (paths: string[]) => of({ store: 'grammars', revision: 9,
      files: Object.fromEntries(paths.map(path => [path, { sha256: 'x', kind: 'text', revision: 1 }])) } as any);

    it('lists them beside the grammars, whose own configs are not listed', async () => {
      await create(ONE_STORE, [DEFAULT], manifest([DEFAULT, 'dev/lfgxdrt_inference_grammar/liger/lfgxdrt.liger.yaml', UD]));
      expect(leaves()).toEqual([DEFAULT, UD]);
      view.chooseGrammar(UD);
      fixture.detectChanges();
      expect(explorers()[0].componentInstance.directory).toBe(`store:grammars/${UD}`);
      expect(fixture.nativeElement.querySelector('.store-bar .grammar').textContent).toContain('LiGER rules');
      expect(localStorage.getItem(LAST_GRAMMAR_KEY)).toBeNull();
    });

    it('shows only them while the session parses with UD, and the grammar again afterwards', async () => {
      await create(ONE_STORE, [DEFAULT], manifest([DEFAULT, UD]));
      const source = TestBed.inject(SyntaxSourceService);
      source.select({ kind: 'ud', model: 'en' });
      await settle();
      expect(leaves()).toEqual([UD]);
      expect(explorers()[0].componentInstance.directory).toBe(`store:grammars/${UD}`);
      source.select(XLE_SOURCE);
      await settle();
      expect(explorers()[0].componentInstance.directory).toBe(`store:grammars/${DEFAULT}`);
    });

    it('keeps a grammar with unsaved changes on screen when the session switches to UD', async () => {
      const element = await create(ONE_STORE, [DEFAULT], manifest([DEFAULT, UD]));
      view.explorer = { dirtyPanes: [{}] } as any;
      TestBed.inject(SyntaxSourceService).select({ kind: 'ud', model: 'en' });
      await settle();
      expect(view.grammar).toBe(DEFAULT);
      expect(element.querySelector('.ud-notice')?.textContent).toContain('unsaved changes');
    });

    it('says what to upload where there are none', async () => {
      const element = await create(ONE_STORE, [DEFAULT], manifest([DEFAULT]));
      TestBed.inject(SyntaxSourceService).select({ kind: 'ud', model: 'en' });
      await settle();
      expect(explorers().length).toBe(0);
      expect(element.querySelector('.message')?.textContent).toContain('ud/en');
    });
  });

  it('gives the explorer LiGER as its XLE', async () => {
    await create(ONE_STORE);
    expect(explorers()[0].injector.get(XleOracle)).toBeInstanceOf(LigerXleOracle);
  });

  it('opens the grammar shared with analysis', async () => {
    localStorage.setItem(LAST_GRAMMAR_KEY, `store:grammars/${FRACAS}`);
    await create(ONE_STORE);
    expect(explorers()[0].componentInstance.directory).toBe(`store:grammars/${FRACAS}`);
  });

  it('asks for a grammar when the store lacks the default one', async () => {
    await create(ONE_STORE, [FRACAS]);
    expect(explorers().length).toBe(0);
    expect(view.pickerOpen).toBeTrue();
  });

  it('rebuilds the explorer on reload, once per reload', async () => {
    await create(ONE_STORE);
    expect(FakeExplorerComponent.created).toBe(1);
    await view.reload();
    fixture.detectChanges();
    expect(FakeExplorerComponent.created).toBe(2);
    fixture.detectChanges();
    expect(FakeExplorerComponent.created).toBe(2, 'change detection alone builds nothing new');
  });

  it('says how to fill an empty store', async () => {
    const element = await create(of({ stores: [] }), []);
    expect(element.textContent).toContain('python3 tools/grammar_sync.py sync');
    expect(explorers().length).toBe(0);
  });

  it('says when the storage service is down', async () => {
    const element = await create(throwError(() => new Error('down')), []);
    expect(element.querySelector('.message.error')?.textContent).toContain('storage service is not reachable');
  });

  describe('with unsaved explorer edits', () => {
    beforeEach(async () => {
      await create(ONE_STORE);
      view.explorer = { dirtyPanes: [{}, {}] } as any;
    });

    it('asks before another grammar, a reload or leaving the view throws them away', async () => {
      const confirm = spyOn(window, 'confirm').and.returnValue(false);

      view.chooseGrammar(FRACAS);
      await view.reload();
      expect(view.grammar).toBe(DEFAULT);
      expect(view.confirmDiscard()).toBeFalse();
      expect(confirm.calls.mostRecent().args[0]).toContain('unsaved changes in 2 files');
      expect(FakeExplorerComponent.created).toBe(1);

      confirm.and.returnValue(true);
      view.chooseGrammar(FRACAS);
      fixture.detectChanges();
      expect(view.grammar).toBe(FRACAS);
      expect(FakeExplorerComponent.created).toBe(2);
    });

    it('does not ask when nothing is unsaved', () => {
      const confirm = spyOn(window, 'confirm');
      view.explorer = { dirtyPanes: [] } as any;
      expect(view.confirmDiscard()).toBeTrue();
      expect(confirm).not.toHaveBeenCalled();
    });
  });

  describe('uploading a folder', () => {
    const file = (path: string, text: string) => {
      const f = new File([text], path.split('/').pop()!);
      Object.defineProperty(f, 'webkitRelativePath', { value: path });
      return f;
    };
    const input = (...files: File[]) => ({ files, value: 'x' }) as unknown as HTMLInputElement;
    const result = (over: Partial<GrammarUploadResult>): GrammarUploadResult => ({
      store: 'grammars', folder: 'dev/lfgxdrt_inference_grammar', revision: 9, applied: false, ignored: [],
      actions: [], base: {}, ...over,
    });

    beforeEach(async () => {
      await create(ONE_STORE);
      data.grammarStoreManifest.and.returnValue(of({ store: 'grammars', revision: 9, files: {
        [DEFAULT]: { kind: 'text', sha256: 'a', revision: 1, updatedAt: '', updatedBy: '' },
      } } as any));
    });

    it('puts the folder where the store has it, previews, then uploads and shows it again', async () => {
      data.uploadGrammarFolder.and.callFake((_store, request) => of(request.dryRun
        ? result({ actions: [
            { path: `dev/lfgxdrt_inference_grammar/lex.lfg`, action: 'update' },
            { path: `dev/lfgxdrt_inference_grammar/main_lfgxdrt_inference_grammar.lfg.glue`, action: 'conflict',
              wouldBe: 'update', reason: 'changed in the store since the last upload' },
          ] })
        : result({ applied: true, revision: 10, base: { 'dev/lfgxdrt_inference_grammar/lex.lfg': 's' },
            actions: [{ path: 'dev/lfgxdrt_inference_grammar/lex.lfg', action: 'update' }] })));

      await view.pickFolder(input(
        file('lfgxdrt_inference_grammar/lex.lfg', 'L'),
        file('lfgxdrt_inference_grammar/main_lfgxdrt_inference_grammar.lfg.glue', 'M'),
        file('lfgxdrt_inference_grammar/.DS_Store', 'x'),
        file('lfgxdrt_inference_grammar/main.lfg.fileindexdir/i', 'x'),
      ));
      fixture.detectChanges();

      const [store, preview] = data.uploadGrammarFolder.calls.mostRecent().args;
      expect(store).toBe('grammars');
      expect(preview.folder).toBe('dev/lfgxdrt_inference_grammar');
      expect(preview.dryRun).toBeTrue();
      expect(preview.base).toBeNull();
      expect(Object.keys(preview.files).sort()).toEqual(['lex.lfg', 'main_lfgxdrt_inference_grammar.lfg.glue']);
      expect(atob(preview.files['lex.lfg'])).toBe('L');
      const element: HTMLElement = fixture.nativeElement;
      expect(element.querySelector('.upload .summary')!.textContent).toContain('1 conflicts');
      expect(view.uploadChanges).toBe(1);

      await view.applyUpload();
      fixture.detectChanges();
      const applied = data.uploadGrammarFolder.calls.mostRecent().args[1];
      expect(applied.dryRun).toBeFalse();
      expect(applied.overwrite).toEqual([]);  // the conflict was not ticked
      expect(JSON.parse(localStorage.getItem(UPLOAD_KEY)!)['grammars/dev/lfgxdrt_inference_grammar'])
        .toEqual({ 'dev/lfgxdrt_inference_grammar/lex.lfg': 's' });
      // The grammar shown is in the uploaded folder: it is read again.
      expect(FakeExplorerComponent.created).toBe(2);
      expect(element.querySelector('.upload .summary')!.textContent).toContain('r10');
    });

    it('writes a ticked conflict over the store, and sends the last upload\'s base', async () => {
      localStorage.setItem(UPLOAD_KEY, JSON.stringify({ 'grammars/dev/lfgxdrt_inference_grammar': { p: 's0' } }));
      data.uploadGrammarFolder.and.returnValue(of(result({ actions: [
        { path: 'dev/lfgxdrt_inference_grammar/a.lfg', action: 'conflict', wouldBe: 'delete', reason: 'r' }] })));
      await view.pickFolder(input(file('lfgxdrt_inference_grammar/b.lfg', 'B')));
      expect(data.uploadGrammarFolder.calls.mostRecent().args[1].base).toEqual({ p: 's0' });
      expect(view.uploadChanges).toBe(0);

      view.toggleOverwrite('dev/lfgxdrt_inference_grammar/a.lfg');
      expect(view.uploadChanges).toBe(1);
      await view.applyUpload();
      expect(data.uploadGrammarFolder.calls.mostRecent().args[1].overwrite)
        .toEqual(['dev/lfgxdrt_inference_grammar/a.lfg']);
    });

    it('says why an upload was refused, and refuses a folder outside the store', async () => {
      data.uploadGrammarFolder.and.returnValue(throwError(() => ({ error: { detail: 'bad path' } })));
      await view.pickFolder(input(file('g/a.lfg', 'A')));
      expect(view.upload!.error).toContain('refused');

      data.uploadGrammarFolder.calls.reset();
      await view.setDestination('../up');
      expect(data.uploadGrammarFolder).not.toHaveBeenCalled();
      expect(view.upload!.error).toContain('store folder');
    });

    it('places a folder by the store folder of its name, else at the top', () => {
      expect(guessDestination('g', ['dev/g/a.lfg', 'dev/g/b/c.lfg'])).toBe('dev/g');
      expect(guessDestination('g', ['dev/g/a.lfg', 'demo/g/a.lfg'])).toBe('g');
      expect(guessDestination('g', [])).toBe('g');
      expect(normalizeFolder(' dev//g/./ ')).toBe('dev/g');
      expect(normalizeFolder('/abs')).toBe('');
      expect(normalizeFolder('a/../b')).toBe('');
    });
  });

  describe('downloading and deleting a folder', () => {
    const FOLDER = 'dev/lfgxdrt_inference_grammar';
    const LEX = `${FOLDER}/lex.lfg`;
    const manifest = (paths: string[]) => of({ store: 'grammars', revision: 9, files: {
      ...Object.fromEntries(paths.map(path => [path, { sha256: `sha-${path}`, kind: 'text', revision: 1 }])),
      [`${FOLDER}/gone.lfg`]: { deleted: true, revision: 2 } } } as any);
    const button = (name: string) => [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')]
      .find(b => b.textContent!.trim() === name)!;
    const text = () => (fixture.nativeElement as HTMLElement).textContent!;
    const settle = async () => { await new Promise(resolve => setTimeout(resolve)); fixture.detectChanges(); };
    const select = (folder: string) => {
      if (!view.pickerOpen) view.togglePicker();
      fixture.detectChanges();
      fixture.debugElement.query(d => d.name === 'app-file-tree').triggerEventHandler('folderSelected', folder);
      fixture.detectChanges();
    };

    beforeEach(async () => {
      await create(ONE_STORE, [DEFAULT, FRACAS], manifest([DEFAULT, LEX, FRACAS, 'stray/notes.txt']));
      localStorage.setItem(LAST_GRAMMAR_KEY, `store:grammars/${DEFAULT}`);
      localStorage.setItem(UPLOAD_KEY, JSON.stringify({ [`grammars/${FOLDER}`]: { [DEFAULT]: 'a', [LEX]: 'b' },
        'grammars/dev': { [LEX]: 'b', 'dev/other.lfg': 'c' } }));
    });

    it('downloads the shown grammar\'s folder from the top bar, as saved', async () => {
      data.readGrammarStore.and.returnValue(of({ files: { [DEFAULT]: { text: 'M' }, [LEX]: { base64: btoa('L') } } } as any));
      const made = spyOn(URL, 'createObjectURL').and.returnValue('blob:x');
      let name = '';
      spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) { name = this.download; });
      button('Download folder').click();
      await settle();
      expect(data.readGrammarStore).toHaveBeenCalledOnceWith('grammars', [LEX, DEFAULT]);
      expect(name).toBe('lfgxdrt_inference_grammar.zip');
      expect(await (made.calls.mostRecent().args[0] as Blob).text()).toContain('lfgxdrt_inference_grammar/lex.lfg');
      expect(text()).toContain('2 files');
    });

    it('lists a folder without a grammar, too, and opens only files', () => {
      select('stray');
      expect(view.pickerTree.map(n => n.name)).toContain('stray');
      expect(view.tree.map(n => n.name)).not.toContain('stray');
      expect(button('Open').disabled).toBeTrue();
      view.selectFile(FRACAS);
      fixture.detectChanges();
      expect([button('Open').disabled, button('Delete folder…').disabled]).toEqual([false, true]);
    });

    it('says what a deletion deletes, and deletes it only when confirmed', async () => {
      select(FOLDER);
      button('Delete folder…').click();
      await settle();
      expect(data.uploadGrammarFolder).not.toHaveBeenCalled();
      for (const said of [`${FOLDER}/ (2 files)`, 'main_lfgxdrt_inference_grammar.lfg.glue', 'open in this explorer', 'Analysis page',
        'grammar_sync.py sync deletes it']) expect(text()).toContain(said);

      data.uploadGrammarFolder.and.returnValue(of({ actions: [DEFAULT, LEX].map(path => ({ path, action: 'delete' })) } as any));
      data.storeGrammars.and.returnValue(of({ revision: 10, paths: [FRACAS] }));
      data.grammarStoreManifest.and.returnValue(manifest([FRACAS]));
      button('Delete').click();
      await settle();
      expect(data.uploadGrammarFolder).toHaveBeenCalledOnceWith('grammars', { folder: FOLDER, files: {},
        base: { [DEFAULT]: `sha-${DEFAULT}`, [LEX]: `sha-${LEX}` }, overwrite: [], dryRun: false });
      expect(explorers().length).toBe(0);
      expect(view.pickerTree.map(n => n.name)).toEqual(['demo']);
      expect(localStorage.getItem(LAST_GRAMMAR_KEY)).toBeNull();
      // Uploading the folder again is no conflict with its deletion.
      expect(JSON.parse(localStorage.getItem(UPLOAD_KEY)!)).toEqual({ 'grammars/dev': { 'dev/other.lfg': 'c' } });
      expect(text()).toContain('was deleted');
    });

    it('names the files it kept because they changed meanwhile', async () => {
      select(FOLDER);
      await view.askDelete(FOLDER);
      data.uploadGrammarFolder.and.returnValue(of({ actions: [{ path: LEX, action: 'delete' }, { path: DEFAULT, action: 'conflict' }] } as any));
      await view.confirmDelete();
      fixture.detectChanges();
      expect(view.grammar).toBe(DEFAULT);
      expect(view.notice).toEqual({ text: jasmine.stringContaining(`changed meanwhile: ${DEFAULT}`) as any, failed: true });
    });

    it('copies a folder under a new name: the files as saved, previewed, then created; the original stays', async () => {
      data.readGrammarStore.and.returnValue(of({ files: { [DEFAULT]: { text: 'M' }, [LEX]: { base64: btoa('L') } } } as any));
      const created = { actions: [`${FOLDER}-copy/lex.lfg`, `${FOLDER}-copy/main_lfgxdrt_inference_grammar.lfg.glue`]
        .map(path => ({ path, action: 'create' })), folder: `${FOLDER}-copy`, revision: 10, applied: true, base: {}, ignored: [] };
      data.uploadGrammarFolder.and.returnValue(of(created as any));
      select(FOLDER);
      button('Copy folder…').click();
      await settle();

      expect(view.upload!.copyOf).toBe(FOLDER);
      expect(view.upload!.destination).toBe(`${FOLDER}-copy`);
      expect(data.uploadGrammarFolder).toHaveBeenCalledOnceWith('grammars', { folder: `${FOLDER}-copy`,
        files: { 'main_lfgxdrt_inference_grammar.lfg.glue': btoa('M'), 'lex.lfg': btoa('L') },
        base: null, overwrite: [], dryRun: true });  // a new folder: no earlier upload
      expect(text()).toContain(`Copy ${FOLDER}/ (2 files) to the new store folder`);
      expect(button('Copy 2 files')).toBeTruthy();

      button('Copy 2 files').click();
      await settle();
      expect(data.uploadGrammarFolder.calls.mostRecent().args[1].dryRun).toBeFalse();
      expect(data.uploadGrammarFolder.calls.mostRecent().args[1].folder).toBe(`${FOLDER}-copy`);
      expect(text()).toContain(`Copied to ${FOLDER}-copy`);
    });

    it('copies only to a folder that does not exist yet', async () => {
      data.readGrammarStore.and.returnValue(of({ files: { [DEFAULT]: { text: 'M' } } } as any));
      await view.askCopy(FOLDER);
      data.uploadGrammarFolder.calls.reset();
      await view.setDestination('demo');  // demo/fracas... is there
      expect(view.upload!.error).toContain('demo/ exists already');
      expect(data.uploadGrammarFolder).not.toHaveBeenCalled();
    });

    it('says how a copy under ud/ gets into the UD menu', async () => {
      TestBed.inject(SyntaxSourceService).setUdModels([{ id: 'en', language: 'English' } as any]);
      expect(view.udCopyHint('ud/en-toy-copy')).toBe('');
      expect(view.udCopyHint('ud/mine')).toContain('ud/en-mine');
      expect(view.udCopyHint('dev/mine')).toBe('');
    });

    it('does neither over unsaved changes in the folder', async () => {
      view.explorer = { dirtyPanes: [{ path: LEX }] } as any;
      await view.downloadFolder(FOLDER);
      expect(view.notice!.text).toContain(LEX);
      await view.askDelete(FOLDER);
      expect(view.deletion).toBeNull();
      expect(data.readGrammarStore).not.toHaveBeenCalled();
      await view.askDelete('demo/fracas');
      expect(view.deletion).not.toBeNull();
    });
  });

  it('speaks of no checkout in an installation', async () => {
    TestBed.overrideProvider(SERVICE_CONFIG, { useValue: { addresses: {}, problems: [], launcherToken: 't' } });
    const element = await create(ONE_STORE);
    expect(element.textContent).not.toContain('grammar_sync');
    expect(element.querySelector('.hint')!.textContent).toContain('gives you a copy');
  });

  it('places rules without a grammar, in a folder named for a language, under ud/', () => {
    const rules = ['liger/ud.liger.yaml', 'liger/a.liger'];
    expect(guessDestination('en', [], rules)).toBe('ud/en');
    expect(guessDestination('en', ['ud/en/liger/x.liger.yaml'], rules)).toBe('ud/en');
    expect(guessDestination('ud', [], rules.map(path => `en/${path}`))).toBe('ud');
    expect(guessDestination('en', [], [...rules, 'main.lfg.glue'])).toBe('en');
  });

  it('places a liger/ folder by itself where the store has its config, else with the UD model in use, else asks', async () => {
    const rules = ['ud.liger.yaml', 'semantics/a.liger'];
    const other = ['g/main.lfg', 'g/liger/g.liger.yaml'];
    expect(guessDestination('liger', other, rules)).toBe('');
    expect(guessDestination('liger', other, rules, 'en')).toBe('ud/en/liger');
    expect(guessDestination('liger', other, ['g.liger.yaml'], 'en')).toBe('g/liger');
    // A copy at the top of the store, where UD does not look, is not its place.
    expect(guessDestination('liger', ['liger/ud.liger.yaml'], rules, 'en')).toBe('ud/en/liger');
    expect(guessDestination('liger', ['liger/ud.liger.yaml', 'ud/en/liger/ud.liger.yaml'], rules)).toBe('ud/en/liger');

    await create(ONE_STORE);
    const file = new File(['x'], 'ud.liger.yaml');
    Object.defineProperty(file, 'webkitRelativePath', { value: 'liger/ud.liger.yaml' });
    await view.pickFolder({ files: [file], value: 'x' } as unknown as HTMLInputElement);
    expect(data.uploadGrammarFolder).not.toHaveBeenCalled();
    expect(view.upload!.error).toContain('ud/en/liger');
  });

  it('opens a sentence in a new analysis tab, with the shown grammar', async () => {
    await create(of({ stores: [] }));
    view.store = 'grammars';
    const open = spyOn(window, 'open');
    view.openInAnalysis({ sentence: 'Is it A&B?', mainPath: FRACAS });
    const [url, target] = open.calls.mostRecent().args as string[];
    const params = new URL(url, 'http://localhost').searchParams;
    expect(target).toBe('_blank');
    expect(url.startsWith('/demo?')).toBeTrue();
    expect(params.get('sentence')).toBe('Is it A&B?');
    expect(params.get('grammar')).toBe(`store:grammars/${FRACAS}`);
  });
});
