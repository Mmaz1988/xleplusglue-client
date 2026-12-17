import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { Subscription, catchError, exhaustMap, forkJoin, map, of, tap, timeout, timer } from 'rxjs';
import { DataService } from '../data.service';
import { LigerHealth, XleCheck } from '../models/models';
import { SERVICE_CONFIG, ServiceId } from '../service-addresses';
import { LauncherPanelComponent } from './launcher-panel.component';
import { LauncherService } from './launcher.service';
import { CHECKING, SERVICES, STATE_LABELS, ServiceDescription, ServiceReport, grammarLine, reportOf,
         reportOfError } from './service-status';

const EVERY_MS = 10_000;
const ANSWER_WITHIN_MS = 5_000;

/** The services behind the interface: which run, in which version, and what they are missing
 *  (xleplusglue docs/plans/INSTALLER_PLAN.md, Stage 3). Asks their /health while it is open. */
@Component({
    selector: 'app-service-status',
    templateUrl: './service-status.component.html',
    styleUrls: ['./service-status.component.css'],
    imports: [LauncherPanelComponent],
})
export class ServiceStatusComponent implements OnInit, OnDestroy {
  readonly services = SERVICES;
  readonly labels = STATE_LABELS;
  /** Whether this is an installation, whose launcher the page can ask. */
  readonly installed = inject(LauncherService).available;
  readonly configProblems = inject(SERVICE_CONFIG).problems;
  readonly addresses: Record<ServiceId, string>;
  reports: Record<ServiceId, ServiceReport>;
  /** LiGER's loaded XLE grammar, or why it has none. */
  grammar = '';

  xleRunning = false;
  xleCheck: XleCheck | null = null;
  xleError = '';

  private polling?: Subscription;
  private xle?: Subscription;

  constructor(private data: DataService) {
    this.addresses = data.serviceAddresses;
    this.reports = Object.fromEntries(SERVICES.map(service => [service.id, CHECKING])) as Record<ServiceId, ServiceReport>;
  }

  ngOnInit(): void {
    this.refresh();
  }

  ngOnDestroy(): void {
    this.polling?.unsubscribe();
    this.xle?.unsubscribe();
  }

  /** Asks now, and from now on every few seconds. A round ends before the next one starts. */
  refresh(): void {
    this.polling?.unsubscribe();
    this.polling = timer(0, EVERY_MS)
      .pipe(exhaustMap(() => forkJoin(this.services.map(service => this.ask(service)))))
      .subscribe();
  }

  checkXle(): void {
    this.xleRunning = true;
    this.xleCheck = null;
    this.xleError = '';
    this.xle = this.data.checkXle().subscribe({
      next: check => { this.xleRunning = false; this.xleCheck = check; },
      error: error => {
        this.xleRunning = false;
        this.xleError = error?.status === 404 ? 'This LiGER cannot test XLE yet; update and restart it.'
          : error?.status ? `LiGER answered with an error (HTTP ${error.status}).` : 'LiGER cannot be reached.';
      },
    });
  }

  private ask(service: ServiceDescription) {
    return this.data.serviceHealth(service.id).pipe(
      timeout(ANSWER_WITHIN_MS),
      tap(health => { if (service.id === 'liger') this.grammar = grammarLine(health as LigerHealth); }),
      map(reportOf),
      catchError(error => {
        if (service.id === 'liger') this.grammar = '';
        return of(reportOfError(error, service.optional));
      }),
      tap(report => { this.reports[service.id] = report; }),
    );
  }
}
