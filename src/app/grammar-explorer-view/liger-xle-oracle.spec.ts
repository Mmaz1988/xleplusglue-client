import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { LigerXleOracle } from './liger-xle-oracle';
import { RedisGrammarFileService } from './redis-grammar-file.service';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

const URL = 'http://localhost:8080/xle_lexical_edges';
const HEALTH = 'http://localhost:8080/health';
const MAIN = 'dev/g/main.lfg.glue';
const EDGE = {
  handle: '(Edge)0x1', label: 'owl:1[0,3]', isSurface: true, surface: '', lexentryFound: true, unknown: false,
};

describe('LigerXleOracle', () => {
  let oracle: LigerXleOracle;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
    imports: [],
    providers: [LigerXleOracle, RedisGrammarFileService, provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting()]
});
    oracle = TestBed.inject(LigerXleOracle);
    TestBed.inject(RedisGrammarFileService).store = 'grammars';
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const refuse = async (status: number, body: object) => {
    const answer = oracle.coverage(MAIN, 'owl');
    http.expectOne(URL).flush(body, { status, statusText: 'refused' });
    expect(await answer).toBeUndefined();
  };

  it('asks about the shown grammar at the store\'s current revision', async () => {
    const answer = oracle.coverage(MAIN, 'owl');
    const request = http.expectOne(URL);
    expect(request.request.body).toEqual({ store: 'grammars', path: MAIN, sentence: 'owl' });
    request.flush({ edges: [EDGE], store: 'grammars', revision: 81, currentRevision: 81 });
    expect(await answer).toEqual([EDGE]);
    expect(oracle.status).toBe('ready');
    expect(oracle.error).toBe('');
  });

  it('shows what LiGER says when it refuses: no such file, a revision gone, XLE\'s own message', async () => {
    for (const [status, message] of [
      [404, 'The store \'grammars\' has no file x.lfg at r3'],
      [410, 'revision 3 is not in the store\'s history'],
      [422, 'Cannot open file lex.lfg\nCould not load main.lfg.'],
    ] as [number, string][]) {
      await refuse(status, { error: message });
      expect(oracle.status).toBe('ready');
      expect(oracle.error).toBe(message);
    }
  });

  it('names a LiGER without the endpoint as such', async () => {
    await refuse(404, { status: 404, error: 'Not Found', path: '/xle_lexical_edges' });
    expect(oracle.error).toContain('restart');
  });

  it('is absent while LiGER is down and back with its next answer', async () => {
    const down = oracle.coverage(MAIN, 'owl');
    http.expectOne(URL).error(new ProgressEvent('error'));
    expect(await down).toBeUndefined();
    expect(oracle.status).toBe('absent');
    expect(oracle.error).toBe('');

    const up = oracle.coverage(MAIN, 'owl');
    http.expectOne(URL).flush({ edges: [], store: 'grammars', revision: 81, currentRevision: 81 });
    expect(await up).toEqual([]);
    expect(oracle.status).toBe('ready');
  });

  it('asks once, when the bar opens, whether LiGER has an XLE', async () => {
    const checked = oracle.check();
    expect(oracle.status).toBe('checking');
    http.expectOne(HEALTH).flush({ status: 'ok', xle: true, message: null });
    expect(await checked).toBe('ready');
    expect(await oracle.check()).toBe('ready');
  });

  it('says at once that LiGER is down, and Retry finds it back', async () => {
    const checked = oracle.check();
    http.expectOne(HEALTH).error(new ProgressEvent('error'));
    expect(await checked).toBe('absent');
    expect(oracle.absentHint).toContain('not reachable');

    const again = oracle.recheck();
    http.expectOne(HEALTH).flush({ status: 'ok', xle: null, message: null });  // it cannot tell
    expect(await again).toBe('ready');
  });

  it('tells a LiGER without XLE apart from none, and asks it nothing', async () => {
    const checked = oracle.check();
    http.expectOne(HEALTH).flush({ status: 'ok', xle: false, message: 'No xle program in /xle/bin' });
    expect(await checked).toBe('absent');
    expect(oracle.absentHint).toContain('LiGER is running');
    expect(oracle.error).toContain('/xle/bin');
    expect(await oracle.coverage(MAIN, 'owl')).toBeUndefined();  // afterEach: no request
  });

  it('leaves a LiGER without /health to the first question', async () => {
    const checked = oracle.check();
    http.expectOne(HEALTH).flush({}, { status: 404, statusText: 'Not Found' });
    expect(await checked).toBe('ready');
  });

  it('keeps a question\'s answer over a health check that fails later', async () => {
    const checked = oracle.check();
    const answer = oracle.coverage(MAIN, 'owl');
    http.expectOne(URL).flush({ edges: [EDGE], store: 'grammars', revision: 81, currentRevision: 81 });
    await answer;
    http.expectOne(HEALTH).error(new ProgressEvent('error'));
    expect(await checked).toBe('ready');
  });

  it('does not let an earlier question\'s failure replace the latest answer', async () => {
    const first = oracle.coverage(MAIN, 'ow');
    const second = oracle.coverage(MAIN, 'owl');
    const [a, b] = http.match(URL);
    b.flush({ edges: [EDGE], store: 'grammars', revision: 81, currentRevision: 81 });
    await second;
    a.flush({ error: 'late' }, { status: 422, statusText: 'refused' });
    await first;
    expect(oracle.error).toBe('');
  });
});
