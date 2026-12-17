import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { DataService, jsonRequestBody } from './data.service';
import { ShownGrammarService } from './syntax-source/shown-grammar.service';
import { SyntaxSourceService } from './syntax-source/syntax-source.service';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

describe('DataService', () => {
  let service: DataService;
  let http: HttpTestingController;
  let syntaxSource: SyntaxSourceService;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [], providers: [provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting()] });
    service = TestBed.inject(DataService);
    http = TestBed.inject(HttpTestingController);
    syntaxSource = TestBed.inject(SyntaxSourceService);
  });

  afterEach(() => http.verify());

  describe('the grammar a view shows, before an XLE parse', () => {
    const SHOWN = { store: 'grammars', path: 'dev/g/main.lfg.glue', revision: 9 };
    const copy = (path: string, revision = 9) => `./grammar_store_cache/grammars/r${revision}/${path}`;
    const PARSE = 'http://localhost:8080/apply_rules_xle';
    let result: unknown;

    const parse = () => {
      result = undefined;
      service.ligerAnnotate({ sentence: 'A dog barked.', ruleString: 'R' })
        .subscribe({ next: () => result = 'parsed', error: (error: Error) => result = error.message });
    };
    const health = () => http.expectOne('http://localhost:8080/health');

    beforeEach(() => TestBed.inject(ShownGrammarService).current = SHOWN);

    it('is left alone when LiGER still has it', () => {
      parse();
      health().flush({ status: 'ok', xle: true, message: null, grammar: copy(SHOWN.path), grammarMessage: null });
      http.expectOne(PARSE).flush({});
      expect(result).toBe('parsed');
    });

    for (const [what, grammar] of [
      ['another grammar', './grammars/dev/glue-basic-drt.lfg.glue'],
      ['another revision', copy(SHOWN.path, 8)],
      ['no grammar', null],
    ] as const) {
      it(`is loaded again first when LiGER has ${what}`, () => {
        parse();
        health().flush({ status: 'ok', xle: true, message: null, grammar, grammarMessage: null });
        http.expectNone(PARSE);
        const load = http.expectOne('http://localhost:8080/use_stored_grammar');
        expect(load.request.body).toEqual(SHOWN);
        load.flush({ grammar: copy(SHOWN.path), store: 'grammars', revision: 9, currentRevision: 9 });
        http.expectOne(PARSE).flush({});
        expect(result).toBe('parsed');
      });
    }

    it('that cannot be loaded again stops the parse, with the reason', () => {
      parse();
      health().flush({ status: 'ok', xle: true, message: null, grammar: null, grammarMessage: 'none yet' });
      http.expectOne('http://localhost:8080/use_stored_grammar')
        .flush({ error: 'r9 is gone' }, { status: 410, statusText: 'Gone' });
      http.expectNone(PARSE);
      expect(result).toContain('no grammar loaded');
      expect(result).toContain('r9 is gone');
    });

    it('does not hold up a parse with an older LiGER, or one whose /health fails', () => {
      parse();
      health().flush({ status: 'ok', xle: true, message: null });
      http.expectOne(PARSE).flush({});
      parse();
      health().flush('', { status: 500, statusText: 'x' });
      http.expectOne(PARSE).flush({});
      expect(result).toBe('parsed');
    });

    it('is not asked about for a UD parse', () => {
      syntaxSource.select({ kind: 'ud', model: 'en' });
      parse();
      http.expectOne(PARSE).flush({});
    });
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('names XLE with the analysis limit on all three parse requests', () => {
    syntaxSource.setMaxAnalyses(12);
    service.ligerAnnotate({ sentence: 'A dog barked.', ruleString: 'R' }).subscribe();
    service.ligerSequence({ sentences: ['A dog barked.'], ruleString: 'R' }).subscribe();
    service.ligerBatchAnnotate({ sentences: { '1': 'A dog barked.' }, ruleString: 'R' }).subscribe();

    for (const path of ['apply_rules_xle', 'apply_rules_xle_sequence', 'apply_rules_to_batch']) {
      const request = http.expectOne(`http://localhost:8080/${path}`);
      expect(request.request.body.parser).withContext(path).toEqual({ kind: 'xle', maxAnalyses: 12 });
      request.flush({});
    }
  });

  it('names the session\'s UD model on all three parse requests', () => {
    syntaxSource.select({ kind: 'ud', model: 'en' });
    const body = { sentence: 'A dog barked.', ruleString: 'R' };

    service.ligerAnnotate(body).subscribe();
    service.ligerSequence({ sentences: ['A dog barked.'], ruleString: 'R' }).subscribe();
    service.ligerBatchAnnotate({ sentences: { '1': 'A dog barked.' }, ruleString: 'R' }).subscribe();

    for (const path of ['apply_rules_xle', 'apply_rules_xle_sequence', 'apply_rules_to_batch']) {
      const request = http.expectOne(`http://localhost:8080/${path}`);
      expect(request.request.body.parser).withContext(path).toEqual({ kind: 'ud', model: 'en' });
      request.flush({});
    }
    expect('parser' in body).toBeFalse();
  });

  it('refuses the other parser\'s rules on all three parse requests, without calling LiGER', () => {
    const ruleString = '// ===== ./grammar_store_cache/grammars/r9/ud/en/liger/ud.liger =====\n#a X #b ==> #a Y #b.\n';
    const errors: string[] = [];
    const note = { error: (error: Error) => errors.push(error.message) };

    service.ligerAnnotate({ sentence: 'A dog barked.', ruleString }).subscribe(note);
    service.ligerSequence({ sentences: ['A dog barked.'], ruleString }).subscribe(note);
    service.ligerBatchAnnotate({ sentences: { '1': 'A dog barked.' }, ruleString }).subscribe(note);

    expect(errors.length).toBe(3);
    expect(errors[0]).toContain('Switch UD on');  // http.verify() checks that nothing was sent
  });

  it('refuses multistage parsing in a UD session, without calling LiGER', () => {
    syntaxSource.select({ kind: 'ud', model: 'en' });
    const errors: string[] = [];

    service.ligerMulti({ sentence: 'A dog barked.' }).subscribe({ error: error => errors.push(error.message) });
    service.ligerBatchMultistage({ sentences: {} }).subscribe({ error: error => errors.push(error.message) });

    expect(errors.length).toBe(2);
    expect(errors[0]).toContain('needs XLE');
    http.expectNone('http://localhost:8080/parse_xle');
    http.expectNone('http://localhost:8080/multistage_to_batch');
  });

  it('lists the UD models through LiGER', () => {
    let models: any;
    service.listUdModels().subscribe(list => models = list);

    http.expectOne('http://localhost:8080/list_ud_models').flush({ models: [{ id: 'en' }], error: null });

    expect(models.models[0].id).toBe('en');
  });
  describe('loading a regression session', () => {
    const base = 'http://localhost:8082/regression_session/lilt%20bank';

    it('reads the skeleton, then each document in turn, and puts them in analysis.documents', () => {
      let loaded: any;
      service.loadRegressionSession('lilt bank').subscribe(session => loaded = session);
      http.expectOne(`${base}/skeleton`).flush({
        session: { schemaVersion: 6, analysis: { system: { x: 1 }, documents: {} } }, documentIds: ['n0', 'n/1'],
      });
      expect(loaded).toBeUndefined();
      const first = http.expectOne(`${base}/document/n0`);
      http.expectNone(`${base}/document/n%2F1`);
      first.flush({ id: 'd0' });
      expect(loaded).toBeUndefined();
      http.expectOne(`${base}/document/n%2F1`).flush({ id: 'd1' });
      expect(loaded.analysis.system).toEqual({ x: 1 });
      expect(loaded.analysis.documents).toEqual({ n0: { id: 'd0' }, 'n/1': { id: 'd1' } });
    });

    it('takes a session without documents to read as it comes', () => {
      let loaded: any;
      service.loadRegressionSession('lilt bank').subscribe(session => loaded = session);
      http.expectOne(`${base}/skeleton`).flush({ session: {}, documentIds: [] });
      expect(loaded).toEqual({});
    });

    it('fails the load when a document cannot be read', () => {
      let failed = false;
      service.loadRegressionSession('lilt bank').subscribe({ error: () => failed = true });
      http.expectOne(`${base}/skeleton`).flush({ session: { analysis: {} }, documentIds: ['n0'] });
      http.expectOne(`${base}/document/n0`).flush('gone', { status: 404, statusText: 'Not Found' });
      expect(failed).toBeTrue();
    });
  });
});

describe('jsonRequestBody', () => {
  it('sends a small body as JSON text', done => {
    jsonRequestBody({ a: 1 }).subscribe(({ body, headers }) => {
      expect(body).toBe('{"a":1}');
      expect(headers['Content-Encoding']).toBeUndefined();
      done();
    });
  });

  it('gzips a large body, which decompresses to the same JSON', done => {
    const json = JSON.stringify({ readings: Array(20000).fill('([x1],[dog(x1)])') });
    jsonRequestBody(json).subscribe(async ({ body, headers }) => {
      expect(headers['Content-Encoding']).toBe('gzip');
      expect(headers['Content-Type']).toBe('application/json');
      const blob = body as Blob;
      expect(blob.size).toBeLessThan(json.length / 20);
      const text = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text();
      expect(text).toBe(json);
      done();
    });
  });
});
