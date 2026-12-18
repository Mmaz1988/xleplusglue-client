import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Observable, Subscription, catchError, defer, of, repeat, timer } from 'rxjs';
import { LauncherComponent, LauncherLog, LauncherProgram, LauncherService, LauncherSettings, LauncherState } from './launcher.service';

const EVERY_MS = 10_000;
/** While a component is being installed or removed. */
const BUSY_EVERY_MS = 1_000;

const COMPONENT_TITLES: Record<string, { title: string; role: string }> = {
  lm: { title: 'LM', role: 'ranks the readings of pronouns' },
  stanza: { title: 'Stanza', role: 'parses English with UD instead of XLE' },
};

/** What only an installation has: its settings, logs, data folder and Quit. */
@Component({
    selector: 'app-launcher-panel',
    templateUrl: './launcher-panel.component.html',
    styleUrls: ['./launcher-panel.component.css'],
    imports: [FormsModule],
})
export class LauncherPanelComponent implements OnInit, OnDestroy {
  private readonly launcher = inject(LauncherService);

  state: LauncherState | null = null;
  /** The form: the saved settings until the user changes something. */
  form: LauncherSettings | null = null;
  saving = false;
  saveError = '';

  logName = '';
  log: LauncherLog | null = null;
  logError = '';

  /** The component whose removal is to be confirmed. */
  askedToRemove = '';
  cancelling = false;
  componentError = '';

  backingUp = false;
  /** A back-up file picked, to be confirmed. */
  restoreFile: File | null = null;
  restoring = false;
  backupError = '';
  backupDone = '';

  askedToQuit = false;
  quitError = '';
  ended = false;
  unreachable = false;

  private polling?: Subscription;
  private logRequest?: Subscription;

  ngOnInit(): void {
    this.poll(0);
  }

  /** Asks after `wait` and then again and again, more often while a component is being installed. */
  private poll(wait: number): void {
    this.polling?.unsubscribe();
    this.polling = timer(wait).subscribe(() => {
      this.polling = defer(() => this.launcher.state()).pipe(
        catchError(() => of(null)),
        repeat({ delay: () => timer(this.busy ? BUSY_EVERY_MS : EVERY_MS) }),
      ).subscribe(state => {
        this.unreachable = !state;
        if (state) this.show(state);
      });
    });
  }

  private show(state: LauncherState): void {
    this.state = state;
    this.form ??= { ...state.settings };
    if (!this.busy) this.cancelling = false;
  }

  ngOnDestroy(): void {
    this.polling?.unsubscribe();
    this.logRequest?.unsubscribe();
  }

  get failed(): LauncherProgram[] {
    return this.state?.programs.filter(program => program.state === 'failed') ?? [];
  }

  /** The component that is being installed or removed. */
  get busy(): LauncherComponent | undefined {
    return this.state?.components.find(component => !['absent', 'outdated', 'installed'].includes(component.state));
  }

  title(component: LauncherComponent): string {
    return COMPONENT_TITLES[component.name]?.title ?? component.name;
  }

  role(component: LauncherComponent): string {
    return COMPONENT_TITLES[component.name]?.role ?? '';
  }

  progress(component: LauncherComponent): string {
    switch (component.state) {
      case 'downloading': return component.total
        ? `Downloading: ${bytes(component.done)} of ${bytes(component.total)}` : 'Preparing the download…';
      case 'unpacking': return `Unpacking: ${component.done} of ${component.total}`;
      case 'starting': return 'Starting…';
      case 'removing': return 'Removing…';
      default: return '';
    }
  }

  install(component: LauncherComponent): void {
    this.act(this.launcher.install(component.name));
  }

  cancelInstall(): void {
    this.cancelling = true;
    this.act(this.launcher.cancelInstall());
  }

  remove(component: LauncherComponent): void {
    this.askedToRemove = '';
    this.act(this.launcher.remove(component.name));
  }

  private act(request: Observable<LauncherState>): void {
    this.componentError = '';
    request.subscribe({
      next: state => {
        this.show(state);
        this.poll(BUSY_EVERY_MS);
      },
      error: error => {
        this.cancelling = false;
        this.componentError = error?.error?.message ?? 'The launcher did not answer.';
      },
    });
  }

  get changed(): boolean {
    return !!this.state && !!this.form && !same(this.form, this.state.settings);
  }

  /** Saved, but the running services were started with other settings. */
  get pending(): boolean {
    return !!this.state && !same(this.state.settings, this.state.applied);
  }

  readonly bytes = bytes;

  save(): void {
    if (!this.form) return;
    this.saving = true;
    this.saveError = '';
    this.launcher.save(this.form).subscribe({
      next: state => {
        this.saving = false;
        this.state = state;
        this.form = { ...state.settings };
      },
      error: error => {
        this.saving = false;
        this.saveError = error?.error?.message ?? 'The settings could not be saved.';
      },
    });
  }

  showLog(name: string): void {
    this.logRequest?.unsubscribe();
    this.logName = name;
    this.logError = '';
    this.logRequest = this.launcher.log(name).subscribe({
      next: log => this.log = log,
      error: () => { this.log = null; this.logError = 'The log could not be read.'; },
    });
  }

  closeLog(): void {
    this.logRequest?.unsubscribe();
    this.logName = '';
    this.log = null;
    this.logError = '';
  }

  backup(): void {
    this.backingUp = true;
    this.backupError = this.backupDone = '';
    this.launcher.backup().subscribe({
      next: response => {
        this.backingUp = false;
        const name = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '')?.[1] ?? 'xleplusglue-backup.sqlite3';
        const url = URL.createObjectURL(response.body!);
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        this.backupDone = `Saved as ${name} (${bytes(response.body!.size)}), where your browser puts downloads.`;
      },
      error: error => {
        this.backingUp = false;
        this.backupError = `The back-up could not be made: ${launcherMessage(error)}`;
      },
    });
  }

  pickRestore(input: HTMLInputElement): void {
    this.restoreFile = input.files?.[0] ?? null;
    input.value = '';  // the same file can be picked again
    this.backupError = this.backupDone = '';
  }

  restore(): void {
    const file = this.restoreFile;
    if (!file) return;
    this.restoring = true;
    this.launcher.restore(file).subscribe({
      next: state => {
        this.restoring = false;
        this.restoreFile = null;
        this.show(state);
      },
      error: error => {
        this.restoring = false;
        this.backupError = `${file.name} was not taken: ${launcherMessage(error)}`;
      },
    });
  }

  forgetRestore(): void {
    this.launcher.forgetRestore().subscribe({
      next: state => this.show(state),
      error: error => this.backupError = launcherMessage(error),
    });
  }

  quit(): void {
    this.quitError = '';
    this.launcher.quit().subscribe({
      next: () => { this.ended = true; this.polling?.unsubscribe(); },
      error: () => this.quitError = 'The launcher did not answer.',
    });
  }
}

function bytes(size: number): string {
  const mb = size / 1e6;
  return mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
}

function launcherMessage(error: any): string {
  return error?.error?.message ?? (error?.status === 0 ? 'the launcher did not answer' : error?.message ?? String(error));
}

function same(a: LauncherSettings, b: LauncherSettings): boolean {
  return a.javaMemoryMb === b.javaMemoryMb && a.logLevel === b.logLevel && a.keepProofFiles === b.keepProofFiles;
}
