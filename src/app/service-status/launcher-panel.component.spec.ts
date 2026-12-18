import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, tick } from '@angular/core/testing';
import { DEFAULT_ADDRESSES, SERVICE_CONFIG } from '../service-addresses';
import { LauncherPanelComponent } from './launcher-panel.component';
import { LauncherComponent, LauncherState } from './launcher.service';
import { ServiceStatusComponent } from './service-status.component';

const SETTINGS = { javaMemoryMb: 1536, logLevel: 'INFO', keepProofFiles: false };
const STATE: LauncherState = {
  programs: [{ name: 'storage', services: ['storage'], state: 'running', message: null },
             { name: 'liger-gswb', services: ['liger', 'gswb'], state: 'failed', message: 'ended with code 1' }],
  components: [],
  settings: SETTINGS, applied: SETTINGS, choices: { logLevel: ['INFO', 'DEBUG'], javaMemoryMb: [512, 16384] },
  restore: { waiting: false, replaced: null },
  dataFolder: '/data folder', dataFolderBytes: 12_300_000,
};

describe('LauncherPanelComponent', () => {
  let fixture: ComponentFixture<LauncherPanelComponent>;
  let http: HttpTestingController;

  const configure = (launcherToken?: string) => {
    TestBed.configureTestingModule({
      imports: [LauncherPanelComponent, ServiceStatusComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: SERVICE_CONFIG,
        useValue: { addresses: DEFAULT_ADDRESSES, problems: [], launcherToken } }],
    });
    http = TestBed.inject(HttpTestingController);
  };
  const render = () => { fixture.detectChanges(); tick(0); fixture.detectChanges(); };
  const open = () => {
    configure('abc');
    fixture = TestBed.createComponent(LauncherPanelComponent);
    render();
    const request = http.expectOne('/launcher/state');
    expect(request.request.headers.get('X-Launcher-Token')).toBe('abc');
    request.flush(STATE);
    render();
  };
  const close = () => { fixture.destroy(); discardPeriodicTasks(); };
  const text = () => fixture.nativeElement.textContent.replace(/\s+/g, ' ');
  const click = (label: string) => {
    ([...fixture.nativeElement.querySelectorAll('button')] as HTMLButtonElement[])
      .find(button => button.textContent!.trim() === label)!.click();
    render();
  };
  const setMemory = (value: string) => {
    const input = fixture.nativeElement.querySelector('input[type=number]');
    input.value = value;
    input.dispatchEvent(new Event('input'));
    render();
  };

  it('shows what failed, the data folder, and a log when asked', fakeAsync(() => {
    open();
    expect(text()).toContain('liger and gswb: ended with code 1.');
    expect(text()).toContain('/data folder (12 MB)');
    click('storage');
    http.expectOne('/launcher/log?name=storage').flush({ text: 'a line', path: '/l/storage.log', cut: true });
    render();
    expect(text()).toContain('the end of /l/storage.log');
    expect(fixture.nativeElement.querySelector('pre').textContent).toBe('a line');
    close();
  }));

  it('saves settings for the next start, and polling leaves an unsaved change alone', fakeAsync(() => {
    open();
    const save = () => fixture.nativeElement.querySelector('button.save') as HTMLButtonElement;
    expect(save().disabled).toBeTrue();
    setMemory('2048');
    tick(10_000);
    http.expectOne('/launcher/state').flush(STATE);
    render();
    expect(fixture.nativeElement.querySelector('input[type=number]').value).toBe('2048');
    click('Save');
    const request = http.expectOne('/launcher/settings');
    expect(request.request.body).toEqual({ ...SETTINGS, javaMemoryMb: 2048 });
    request.flush({ ...STATE, settings: { ...SETTINGS, javaMemoryMb: 2048 } });
    render();
    expect(save().disabled).toBeTrue();
    expect(text()).toContain('apply when XLE+Glue is started the next time');
    close();
  }));

  it('installs a component with its progress, cancels, and removes only after asking', fakeAsync(() => {
    const component = (more: Partial<LauncherComponent> = {}): LauncherState => ({ ...STATE, components: [
      { name: 'lm', state: 'absent', done: 0, total: 0, download: 1_550_000_000, size: 1_900_000_000, error: null, ...more }] });
    const polled = (state: LauncherState) => { http.expectOne('/launcher/state').flush(state); render(); };
    open();
    expect(text()).not.toContain('Optional components');
    tick(10_000);
    polled(component());
    expect(text()).toContain('Not installed: 1.6 GB to download, 1.9 GB on the disk.');

    click('Install');
    http.expectOne('/launcher/install?name=lm').flush(component({ state: 'downloading' }));
    tick(1_000);
    polled(component({ state: 'downloading', done: 500_000_000, total: 1_550_000_000 }));
    expect(text()).toContain('Downloading: 500 MB of 1.6 GB');
    expect(fixture.nativeElement.querySelector('progress').value).toBe(500_000_000);
    click('Cancel');
    http.expectOne('/launcher/cancel').flush(component({ state: 'downloading', done: 500_000_000, total: 1_550_000_000 }));
    render();
    expect(text()).toContain('Cancelling…');
    tick(1_000);
    polled(component({ error: 'The download failed.' }));
    expect(text()).toContain('The download failed.');

    tick(1_000);
    http.expectNone('/launcher/state');  // calm again
    tick(9_000);
    polled(component({ state: 'installed' }));
    click('Remove…');
    http.expectNone('/launcher/remove?name=lm');
    click('Remove');
    http.expectOne('/launcher/remove?name=lm').flush({ message: 'Busy.' }, { status: 409, statusText: 'x' });
    render();
    expect(text()).toContain('Busy.');
    close();
  }));

  it('says why settings were refused', fakeAsync(() => {
    open();
    setMemory('5');
    click('Save');
    http.expectOne('/launcher/settings').flush({ message: 'Too little.' }, { status: 422, statusText: 'x' });
    render();
    expect(text()).toContain('Too little.');
    close();
  }));

  it('downloads a back-up with the launcher\'s name for it', fakeAsync(() => {
    open();
    let name = '';
    spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) { name = this.download; });
    spyOn(URL, 'createObjectURL').and.returnValue('blob:x');
    click('Make a back-up');
    expect(text()).toContain('Making the back-up');
    http.expectOne('/launcher/backup').flush(new Blob(['x'.repeat(2_000_000)]),
      { headers: { 'Content-Disposition': 'attachment; filename="xleplusglue-backup-2026-12-18.sqlite3"' } });
    render();
    expect(name).toBe('xleplusglue-backup-2026-12-18.sqlite3');
    expect(text()).toContain('(2.0 MB)');
    close();
  }));

  it('restores a back-up only after asking, at the next start, and can call it off', fakeAsync(() => {
    open();
    const input = fixture.nativeElement.querySelector('input.restore-input') as HTMLInputElement;
    const file = new File(['db'], 'mine.sqlite3');
    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change'));
    render();
    expect(text()).toContain('Restore mine.sqlite3');
    http.expectNone('/launcher/restore');

    click('Restore');
    const request = http.expectOne('/launcher/restore');
    expect([request.request.method, request.request.body]).toEqual(['PUT', file]);
    request.flush({ message: 'This file is not a back-up of XLE+Glue.' }, { status: 422, statusText: 'refused' });
    render();
    expect(text()).toContain('mine.sqlite3 was not taken: This file is not a back-up of XLE+Glue.');

    click('Restore');
    http.expectOne('/launcher/restore').flush({ ...STATE, restore: { waiting: true, replaced: null } });
    render();
    expect(text()).toContain('waits to be restored');
    click('Do not restore it');
    http.expectOne('/launcher/forget-restore').flush(STATE);
    render();
    expect(text()).not.toContain('waits to be restored');
    close();
  }));

  it('says where the database is that a restore replaced', fakeAsync(() => {
    configure('abc');
    fixture = TestBed.createComponent(LauncherPanelComponent);
    render();
    http.expectOne('/launcher/state').flush({ ...STATE, restore: { waiting: false, replaced: '/d/replaced databases/x.sqlite3' } });
    render();
    expect(text()).toContain('/d/replaced databases/x.sqlite3');
    close();
  }));

  it('quits only after asking', fakeAsync(() => {
    open();
    click('Quit XLE+Glue…');
    http.expectNone('/launcher/quit');
    click('Quit');
    http.expectOne('/launcher/quit').flush({});
    render();
    expect(text()).toContain('XLE+Glue has been quit');
    tick(20_000);
    http.expectNone('/launcher/state');
    close();
  }));

  it('is on the Services page only with a launcher', () => {
    const shown = (token?: string) => {
      TestBed.resetTestingModule();
      configure(token);
      const page = TestBed.createComponent(ServiceStatusComponent);
      page.detectChanges();
      const panel = page.nativeElement.querySelector('app-launcher-panel');
      page.destroy();
      return !!panel;
    };
    expect(shown()).toBeFalse();
    expect(shown('abc')).toBeTrue();
  });
});
