import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { RedisGrammarFileService } from './redis-grammar-file.service';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

const STORE = 'http://localhost:8083/grammar_store/grammars';

/** Lets a promise's pending HTTP request reach the testing controller. */
const tick = () => new Promise<void>((resolve) => setTimeout(resolve));

describe('RedisGrammarFileService', () => {
  let service: RedisGrammarFileService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
    imports: [],
    providers: [RedisGrammarFileService, provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting()]
});
    service = TestBed.inject(RedisGrammarFileService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function open(): Promise<void> {
    const opening = service.useWorkspace('grammars');
    http.expectOne(`${STORE}/manifest`).flush({
      store: 'grammars', revision: 7, files: {
        'g/main.lfg.glue': { sha256: 'm1', kind: 'text', revision: 3 },
        'g/lex.lfg': { sha256: 'l1', kind: 'text', revision: 5 },
        'g/liger/g.liger.yaml': { sha256: 'y1', kind: 'text', revision: 1 },
        'g/tok.fst': { sha256: 'b1', kind: 'binary', revision: 1 },
        'g/old.lfg': { deleted: true, revision: 6 },
      },
    });
    await opening;
  }

  it('lists only the live text files the explorer indexes', async () => {
    await open();
    expect(await service.listFiles()).toEqual(['g/lex.lfg', 'g/main.lfg.glue']);
    expect(service.manifest?.revision).toBe(7);
  });

  it('opens one grammar: its folder, subfolders included, and names its main file', async () => {
    const opening = service.useWorkspace('store:grammars/g/main.lfg.glue');
    http.expectOne(`${STORE}/manifest`).flush({
      store: 'grammars', revision: 7, files: {
        'g/main.lfg.glue': { sha256: 'm1', kind: 'text', revision: 3 },
        'g/lexica/lex.lfg': { sha256: 'l1', kind: 'text', revision: 5 },
        'other/x.lfg': { sha256: 'x1', kind: 'text', revision: 1 },
        'top.lfg': { sha256: 't1', kind: 'text', revision: 1 },
      },
    });
    const picked = await opening;
    expect(await service.listFiles()).toEqual(['g/lexica/lex.lfg', 'g/main.lfg.glue']);
    expect(picked.opened).toBe('g/main.lfg.glue');
    expect(picked.root).toBe('store:grammars/g/main.lfg.glue');
    expect(service.store).toBe('grammars');
  });

  describe('with LiGER rules', () => {
    const text = (path: string, content: string) => ({ [path]: { text: content, sha256: `sha-${path}`, revision: 1 } });
    const FILES = Object.fromEntries(['g/main.lfg.glue', 'g/liger/g.liger.yaml', 'g/liger/a.liger', 'g/sub/other.liger.yaml',
      'ud/en/liger/ud.liger.yaml', 'ud/en/liger/b.liger'].map(path => [path, { sha256: 'x', kind: 'text', revision: 1 }]));
    const openAs = async (path: string) => {
      const opening = service.useWorkspace(`store:grammars/${path}`);
      http.expectOne(`${STORE}/manifest`).flush({ store: 'grammars', revision: 7, files: FILES });
      return opening;
    };
    const ruleSets = async (files: object) => {
      const reading = service.ruleSets();
      await tick();
      http.expectOne(`${STORE}/read`).flush({ files });
      return reading;
    };

    it('names the grammar\'s own: its config, sections and files, and what is missing', async () => {
      await openAs('g/main.lfg.glue');
      const sets = await ruleSets(text('g/liger/g.liger.yaml', 'semantics:\n  - a.liger\nlexica:\n  - ../dicts/d.txt\n'));
      expect(sets.map(set => [set.kind, set.path])).toEqual([['LiGER', 'g/liger/g.liger.yaml']]);
      expect(sets[0].sections).toEqual([
        { name: 'semantics', language: 'liger', files: [{ path: 'g/liger/a.liger', missing: false }] },
        { name: 'lexica', language: 'text', files: [{ path: 'g/dicts/d.txt', missing: true }] }]);
    });

    it('opens a rule set without a grammar, as a UD model\'s: nothing to index, and its own rules only', async () => {
      const picked = await openAs('ud/en/liger/ud.liger.yaml');
      expect(picked.opened).toBe('ud/en/liger/ud.liger.yaml');
      expect(await service.listFiles()).toEqual([]);
      const sets = await ruleSets(text('ud/en/liger/ud.liger.yaml', 'semantics: [b.liger]'));
      expect(sets.map(set => set.path)).toEqual(['ud/en/liger/ud.liger.yaml']);
      expect(sets[0].sections[0].files).toEqual([{ path: 'ud/en/liger/b.liger', missing: false }]);
    });
  });

  it('refuses a grammar the store does not have', async () => {
    const opening = service.useWorkspace('store:grammars/g/gone.lfg.glue');
    http.expectOne(`${STORE}/manifest`).flush({ store: 'grammars', revision: 7, files: {} });
    await expectAsync(opening).toBeRejectedWithError(/not in the grammar store/);
  });

  it('reads the whole grammar at once and saves on the sha it read', async () => {
    await open();
    const reading = service.readFile('g/lex.lfg');
    const read = http.expectOne(`${STORE}/read`);
    expect(JSON.parse(read.request.body).paths.sort()).toEqual(['g/lex.lfg', 'g/main.lfg.glue']);
    read.flush({ files: {
      'g/lex.lfg': { text: 'LEX', sha256: 'l1' },
      'g/main.lfg.glue': { text: 'MAIN', sha256: 'm1' },
    } });
    expect(await reading).toBe('LEX');
    expect(await service.readFile('g/main.lfg.glue')).toBe('MAIN');  // cached: no request

    const saving = service.writeFile('g/lex.lfg', 'LEX2');
    await tick();
    const write = http.expectOne(`${STORE}/file`);
    expect(JSON.parse(write.request.body)).toEqual(
      jasmine.objectContaining({ path: 'g/lex.lfg', text: 'LEX2', baseSha256: 'l1' }));
    write.flush({ path: 'g/lex.lfg', sha256: 'l2', revision: 8, changed: true });
    await saving;

    // The next save is based on what this one wrote.
    const again = service.writeFile('g/lex.lfg', 'LEX3');
    await tick();
    const second = http.expectOne(`${STORE}/file`);
    expect(JSON.parse(second.request.body).baseSha256).toBe('l2');
    second.flush({ path: 'g/lex.lfg', sha256: 'l3', revision: 9, changed: true });
    await again;
  });

  it('turns a refused save into a message that says what to do', async () => {
    await open();
    const saving = service.writeFile('g/lex.lfg', 'mine');
    await tick();
    http.expectOne(`${STORE}/file`).flush(
      { detail: { message: 'changed', currentSha256: 'other' } },
      { status: 409, statusText: 'Conflict' });
    await expectAsync(saving).toBeRejectedWithError(/changed in the grammar store since it was opened here/);
  });

  it('rereads past the cache and takes the new sha as the base', async () => {
    await open();
    const rereading = service.reread('g/lex.lfg');
    await tick();
    http.expectOne(`${STORE}/read`).flush({ files: { 'g/lex.lfg': { text: 'THEIRS', sha256: 'l9' } } });
    expect(await rereading).toBe('THEIRS');
    const saving = service.writeFile('g/lex.lfg', 'MINE');
    await tick();
    const write = http.expectOne(`${STORE}/file`);
    expect(JSON.parse(write.request.body).baseSha256).toBe('l9');
    write.flush({ path: 'g/lex.lfg', sha256: 'l10', revision: 10, changed: true });
    await saving;
  });

  it('creates a file only where none exists', async () => {
    await open();
    const creating = service.createFile('g/new.lfg', 'NEW');
    await tick();
    const write = http.expectOne(`${STORE}/file`);
    expect(JSON.parse(write.request.body).baseSha256).toBeNull();
    write.flush({ path: 'g/new.lfg', sha256: 'n1', revision: 8, changed: true });
    await creating;
    expect(await service.listFiles()).toContain('g/new.lfg');
  });

  it('reports an unreachable API as unavailable', async () => {
    const probing = service.probe();
    http.expectOne('http://localhost:8083/grammar_stores').error(new ProgressEvent('error'));
    expect(await probing).toBeFalse();
    expect(service.available).toBeFalse();
  });
});
