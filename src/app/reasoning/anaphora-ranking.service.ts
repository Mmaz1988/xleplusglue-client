import { Injectable } from '@angular/core';
import { AsyncSubject, Observable, ReplaySubject, Subject, catchError, concatMap, defer, from, map, of, tap, timeout, toArray } from 'rxjs';
import { DataService } from '../data.service';
import {
  anaphoraRankingMatchesSelection, anaphoraRankingRequest, attachAnaphoraRanking, carryAnaphoraRanking, needsAnaphoraRanking,
} from '../analysis-model';
import { AnaphoraRankerSelection, AnaphoraRanking, DiscourseUpdate, XlePlusGlueDocument } from '../models/models';

export type AnaphoraRankingResult =
  | { status: 'ranked'; ranking: AnaphoraRanking }
  /** lm was asked and could not answer (down, timed out, error response). */
  | { status: 'unavailable'; reason: string }
  /** lm was not asked: nothing to rank, or the document lacks the inputs. */
  | { status: 'not-applicable'; reason: string };

/** What a view supplies to an AnaphoraRankingTracker: the rest is the same in every view. */
export interface AnaphoraRankingHost {
  /** The rankers a request sent now asks for. A request keeps the selection it was sent with;
   *  a changed selection applies to the next one. */
  selection(): AnaphoraRankerSelection;
  /** Whether the reading selection in force for `update` orders by the LM ranking: an update
   *  is ranked only then. */
  usesRanking(update: DiscourseUpdate): boolean;
  /** An update was written into `document` (save it, send it on, ...). */
  stored?(document: XlePlusGlueDocument, update: DiscourseUpdate): void;
  /** lm answered a request; `update` is the update as stored with its ranking, null when
   *  there was none to store (not ranked, or the update was replaced meanwhile). */
  answered?(outcome: AnaphoraRankingOutcome): void;
}

/** A pending request, or how the latest request for an update ended. */
export type AnaphoraRankingStatus = AnaphoraRankingResult | { status: 'pending' };

export interface AnaphoraRankingOutcome {
  result: AnaphoraRankingResult;
  /** The document's current update with the ranking attached; null unless ranked and still
   *  current (see attachAnaphoraRanking). */
  update: DiscourseUpdate | null;
}

/** Long enough for lm to load its model on the first request. */
const RANKING_TIMEOUT_MS = 120_000;

/** The one pronoun ranker every view uses. Reads its inputs from the document, never from a
 *  view, so the analysis, chat and regression documents get the same annotation for the same
 *  data. Never throws into a view: an lm failure is an `unavailable` result, and every flow
 *  works without a ranking. */
@Injectable({ providedIn: 'root' })
export class AnaphoraRankingService {
  // One request at a time: concurrent HttpClient calls joined elsewhere have silently hung,
  // and the lm service encodes serially anyway.
  private readonly queue = new Subject<Observable<unknown>>();

  constructor(private dataService: DataService) {
    this.queue.pipe(concatMap(job => job)).subscribe();
  }

  /** The discourse-update bookkeeping a view needs around ranking: one per view. */
  tracker(host: AnaphoraRankingHost): AnaphoraRankingTracker {
    return new AnaphoraRankingTracker(this, host);
  }

  /** Ranks with `selection`'s rankers and averager (see anaphoraRankerSelection). */
  rank(
    document: XlePlusGlueDocument,
    update: DiscourseUpdate,
    selection: AnaphoraRankerSelection,
  ): Observable<AnaphoraRankingResult> {
    // Built now, from the document as it is when the update is stored.
    const prepared = anaphoraRankingRequest(document, update, selection);
    if ('reason' in prepared) {
      return of({ status: 'not-applicable', reason: prepared.reason });
    }

    const result = new AsyncSubject<AnaphoraRankingResult>();
    this.queue.next(defer(() => this.dataService.lmRankAnaphora(prepared.request)).pipe(
      timeout(RANKING_TIMEOUT_MS),
      map((ranking): AnaphoraRankingResult => ({ status: 'ranked', ranking })),
      catchError(error => of<AnaphoraRankingResult>({
        status: 'unavailable',
        reason: error?.status === 0 ? 'lm service unreachable' : (error?.message ?? String(error)),
      })),
      tap((outcome: AnaphoraRankingResult) => {
        result.next(outcome);
        result.complete();
      }),
    ));
    return result.asObservable();
  }

  /** Ranks `update` and attaches the ranking to the update as it stands in the document when
   *  the answer arrives. `currentDocument` is read at that point, not now, so a replaced
   *  document or update (new conversation, regenerated PCDRS) drops a late ranking instead of
   *  writing it into the wrong place. The caller upserts `update` when it is non-null. */
  rankAndAttach(
    currentDocument: () => XlePlusGlueDocument | undefined,
    update: DiscourseUpdate,
    selection: AnaphoraRankerSelection,
  ): Observable<AnaphoraRankingOutcome> {
    const document = currentDocument();
    if (!document) {
      return of({ result: { status: 'not-applicable', reason: 'no document' }, update: null });
    }
    return this.rank(document, update, selection).pipe(map(result => {
      if (result.status !== 'ranked') {
        if (result.status === 'unavailable') {
          console.warn('[AnaphoraRanking] lm ranking unavailable', { updateId: update.id, reason: result.reason });
        }
        return { result, update: null };
      }
      if (!anaphoraRankingMatchesSelection(result.ranking, selection)) {
        // Kept all the same -- it is lm's answer -- but the views will not ask again for it.
        console.warn('[AnaphoraRanking] lm ranked with other rankers than asked (an lm image without ranker fusion?)', {
          updateId: update.id, asked: selection, answered: result.ranking.methods ?? result.ranking.method,
        });
      }
      const latest = currentDocument();
      const attached = latest ? attachAnaphoraRanking(latest, update, result.ranking) : null;
      console.info('[AnaphoraRanking] ranked', {
        updateId: update.id,
        method: result.ranking.method,
        branches: result.ranking.branches.length,
        attached: !!attached,
        warnings: result.ranking.warnings.length,
      });
      return { result, update: attached };
    }));
  }
}

/**
 * Stores a view's discourse updates and ranks them: an update keeps a ranking that still applies
 * and was made with the selected rankers, and is ranked otherwise; lm's answer is stored when it
 * arrives, in the update's place. Requests are tracked per update id, so a selection that needs
 * a ranking can wait for it (`rankingOf`). Analysis, chat and regression differ only in their
 * host.
 */
export class AnaphoraRankingTracker {
  /** By update id: the latest request's status (the analysis view shows it). */
  readonly status: Record<string, AnaphoraRankingStatus> = {};
  private readonly pending = new Map<string, ReplaySubject<void>>();

  constructor(private readonly service: AnaphoraRankingService, private readonly host: AnaphoraRankingHost) {}

  /** Writes `update` into `document`, in place of the update with its id, else at the end. */
  store(document: XlePlusGlueDocument, update: DiscourseUpdate): void {
    const updates = document.discourseUpdates ?? [];
    const index = updates.findIndex(existing => existing.id === update.id);
    document.discourseUpdates = index < 0
      ? [...updates, update]
      : updates.map((existing, i) => i === index ? update : existing);
    this.host.stored?.(document, update);
  }

  /** Stores `update` -- with the stored one's ranking when that still applies -- and asks for
   *  a ranking when its selection uses one and it has none made with the current rankers.
   *  Returns the update as stored. */
  upsert(document: XlePlusGlueDocument, update: DiscourseUpdate, currentDocument: () => XlePlusGlueDocument | undefined): DiscourseUpdate {
    const selection = this.host.selection();
    const previous = document.discourseUpdates?.find(existing => existing.id === update.id);
    const stored = carryAnaphoraRanking(previous, update, selection);
    this.store(document, stored);
    this.rankIfUsed(stored, currentDocument);
    return stored;
  }

  /** Asks for `update`'s ranking when its selection uses one, it has none made with the
   *  current rankers, and none is being asked for. */
  rankIfUsed(update: DiscourseUpdate, currentDocument: () => XlePlusGlueDocument | undefined): void {
    if (this.host.usesRanking(update) && needsAnaphoraRanking(update, this.host.selection()) && !this.isPending(update.id)) {
      this.rank(update, currentDocument);
    }
  }

  /** Asks lm for `update`'s ranking with the current selection. `currentDocument` is read when
   *  lm answers, so a replaced document or update drops a late answer. */
  rank(update: DiscourseUpdate, currentDocument: () => XlePlusGlueDocument | undefined): void {
    const done = new ReplaySubject<void>(1);
    this.pending.set(update.id, done);
    this.status[update.id] = { status: 'pending' };
    const latest = () => this.pending.get(update.id) === done;
    this.service.rankAndAttach(currentDocument, update, this.host.selection()).subscribe({
      next: outcome => {
        const document = currentDocument();
        if (outcome.update && document) {
          // Stored as lm answered, never re-requested on its account: a ranking that does
          // not match what was asked (an older lm) would otherwise be requested forever.
          this.store(document, outcome.update);
        }
        // A newer request for the update (a changed selection) still shows as pending.
        if (latest()) this.status[update.id] = outcome.result;
        this.host.answered?.(outcome);
      },
      complete: () => {
        if (latest()) this.pending.delete(update.id);
        done.next();
        done.complete();
      },
    });
  }

  isPending(updateId: string): boolean {
    return this.pending.has(updateId);
  }

  /** Completes once the update's latest ranking request has ended (the service times out, so
   *  this always completes); at once when none is pending. */
  rankingOf(updateId: string): Observable<void> {
    return this.pending.get(updateId)?.asObservable() ?? of(undefined);
  }

  /** Completes once every one of the updates' rankings has (see `rankingOf`). */
  rankingsOf(updateIds: string[]): Observable<void> {
    return from(updateIds).pipe(concatMap(id => this.rankingOf(id)), toArray(), map(() => undefined));
  }

  /** Forgets the statuses and pending requests (a new document or conversation): nothing
   *  waits for a running request any more, and its late answer is dropped if its update is gone. */
  reset(): void {
    Object.keys(this.status).forEach(id => delete this.status[id]);
    this.pending.clear();
  }
}
