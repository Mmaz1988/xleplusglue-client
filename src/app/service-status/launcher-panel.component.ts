import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { EMPTY, Subscription, catchError, exhaustMap, timer } from 'rxjs';
import { LauncherLog, LauncherProgram, LauncherService, LauncherSettings, LauncherState } from './launcher.service';

const EVERY_MS = 10_000;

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

  askedToQuit = false;
  quitError = '';
  ended = false;
  unreachable = false;

  private polling?: Subscription;
  private logRequest?: Subscription;

  ngOnInit(): void {
    this.polling = timer(0, EVERY_MS).pipe(
      exhaustMap(() => this.launcher.state().pipe(catchError(() => {
        this.unreachable = true;
        return EMPTY;
      }))),
    ).subscribe(state => {
      this.unreachable = false;
      this.state = state;
      this.form ??= { ...state.settings };
    });
  }

  ngOnDestroy(): void {
    this.polling?.unsubscribe();
    this.logRequest?.unsubscribe();
  }

  get failed(): LauncherProgram[] {
    return this.state?.programs.filter(program => program.state === 'failed') ?? [];
  }

  get changed(): boolean {
    return !!this.state && !!this.form && !same(this.form, this.state.settings);
  }

  /** Saved, but the running services were started with other settings. */
  get pending(): boolean {
    return !!this.state && !same(this.state.settings, this.state.applied);
  }

  get size(): string {
    const mb = (this.state?.dataFolderBytes ?? 0) / 1e6;
    return mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
  }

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

  quit(): void {
    this.quitError = '';
    this.launcher.quit().subscribe({
      next: () => { this.ended = true; this.polling?.unsubscribe(); },
      error: () => this.quitError = 'The launcher did not answer.',
    });
  }
}

function same(a: LauncherSettings, b: LauncherSettings): boolean {
  return a.javaMemoryMb === b.javaMemoryMb && a.logLevel === b.logLevel && a.keepProofFiles === b.keepProofFiles;
}
