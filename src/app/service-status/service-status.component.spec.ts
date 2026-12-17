import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, tick } from '@angular/core/testing';
import { DEFAULT_ADDRESSES, SERVICE_CONFIG } from '../service-addresses';
import { ServiceStatusComponent } from './service-status.component';

const PORTS = { liger: 8080, gswb: 8081, vampire: 8082, storage: 8083, lm: 8084, stanza: 8085 };
type Id = keyof typeof PORTS;

describe('ServiceStatusComponent', () => {
  let fixture: ComponentFixture<ServiceStatusComponent>;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [ServiceStatusComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ServiceStatusComponent);
  });

  const health = (id: Id) => http.expectOne(`http://localhost:${PORTS[id]}/health`);
  const ok = { status: 'ok', version: 'built today', needs: {}, message: null };
  const unreachable = (id: Id) => health(id).error(new ProgressEvent('error'));
  const row = (id: Id): string => {
    fixture.detectChanges();
    return fixture.nativeElement.querySelector(`[data-service=${id}]`).textContent.replace(/\s+/g, ' ');
  };
  const open = () => { fixture.detectChanges(); tick(0); };
  const close = () => { fixture.destroy(); discardPeriodicTasks(); };

  it('tells a missing service from an optional one that is not there', fakeAsync(() => {
    open();
    health('liger').flush({ ...ok, xle: true, grammar: '/x/grammar_store_cache/grammars/r92/dev/a.lfg', grammarMessage: null });
    health('gswb').flush({ ...ok, status: 'incomplete', message: 'No Prolog.' });
    unreachable('vampire');
    health('storage').flush({ ...ok, status: 'incomplete', message: 'The database cannot be read.' },
                            { status: 503, statusText: 'x' });
    unreachable('lm');
    health('stanza').flush({ status: 'running' });

    expect(row('liger')).toContain('running');
    expect(row('liger')).toContain('built today');
    expect(row('liger')).toContain('Grammar: dev/a.lfg (store grammars, r92)');
    expect(row('gswb')).toContain('something is missingNo Prolog.');
    expect(row('vampire')).toContain('not running');
    expect(row('storage')).toContain('The database cannot be read.');
    expect(row('lm')).toContain('not installed or not running');
    expect(row('stanza')).toContain('running, older version');
    close();
  }));

  it('shows the configured address and what is wrong with config.json', fakeAsync(() => {
    fixture.destroy();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      declarations: [ServiceStatusComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: SERVICE_CONFIG, useValue: {
        addresses: { ...DEFAULT_ADDRESSES, liger: '/liger' }, problems: ['An unknown service.'] } }],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ServiceStatusComponent);
    open();
    http.expectOne('/liger/health').flush({ ...ok, xle: true });
    expect(row('liger')).toContain('/liger');
    expect(fixture.nativeElement.textContent).toContain('An unknown service.');
    close();
  }));

  it('says when a service is older than /health', fakeAsync(() => {
    open();
    health('vampire').flush({ detail: 'Not Found' }, { status: 404, statusText: 'x' });
    expect(row('vampire')).toContain('no health check yet');
    close();
  }));

  it('asks again while it is open, a service that hangs included, and stops when it closes', fakeAsync(() => {
    open();
    (['gswb', 'vampire', 'storage', 'lm', 'stanza'] as Id[]).forEach(unreachable);
    const hanging = health('liger');
    tick(10_000);
    expect(hanging.cancelled).toBeTrue();
    expect(row('liger')).toContain('not running');
    health('liger').flush({ ...ok, xle: true, grammar: null, grammarMessage: 'Not chosen yet.' });
    expect(row('liger')).toContain('Grammar: none loaded. Not chosen yet.');
    http.match(() => true);
    fixture.destroy();
    tick(60_000);
    http.expectNone(() => true);
  }));

  it('tests XLE only when asked and shows what XLE printed', fakeAsync(() => {
    open();
    health('liger').flush({ ...ok, xle: true });
    http.expectNone('http://localhost:8080/check_xle');
    fixture.detectChanges();
    const button = () => fixture.nativeElement.querySelector('.xle button') as HTMLButtonElement;
    button().click();
    expect(row('liger')).toContain('Starting XLE…');
    expect(button().disabled).toBeTrue();
    http.expectOne('http://localhost:8080/check_xle').flush({ works: false, output: 'xle: command not found', elapsedMs: 5 });
    expect(row('liger')).toContain('XLE does not run:xle: command not found');
    button().click();
    http.expectOne('http://localhost:8080/check_xle').flush({ works: true, output: null, elapsedMs: 1234 });
    expect(row('liger')).toContain('XLE works (1.2 s).');
    close();
  }));
});
