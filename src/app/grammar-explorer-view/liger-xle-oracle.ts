import { Injectable } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { XleOracle, type OracleStatus, type XleEdge } from 'xle-grammar-explorer';

import { DataService } from '../data.service';
import { RedisGrammarFileService } from './redis-grammar-file.service';

const LIGER_DOWN = 'LiGER is not reachable; start it to check with XLE (see the Services page).';
const NO_XLE = 'LiGER is running, but has no XLE to check with.';

/**
 * The grammar explorer's XLE, behind LiGER (xleplusglue docs/plans/EXPLORER_XLE_VIA_LIGER_PLAN.md):
 * the sentence bar's words are checked with the shown grammar as last saved in the store,
 * whatever grammar LiGER has loaded for the other views.
 */
@Injectable()
export class LigerXleOracle extends XleOracle {
  override absentHint = LIGER_DOWN;

  /** LiGER said it has no XLE: nothing is asked until a Retry. */
  private noXle = false;

  /** Questions asked: only the latest one's outcome is shown. */
  private asked = 0;

  constructor(private data: DataService, private files: RedisGrammarFileService) {
    super();
  }

  /** Asked when the bar opens, so it can say at once that XLE is not there. While LiGER is
   *  down every question still asks, so a LiGER started meanwhile is picked up. */
  async check(): Promise<OracleStatus> {
    return this.status === 'unchecked' ? this.recheck() : this.status;
  }

  async recheck(): Promise<OracleStatus> {
    const mine = ++this.asked;
    this.noXle = false;
    this.report('checking', '');
    try {
      const health = await firstValueFrom(this.data.ligerHealth());
      if (mine !== this.asked) return this.status;  // a question asked since tells more
      this.noXle = health.xle === false;
      if (this.noXle) this.absentHint = NO_XLE;
      this.report(this.noXle ? 'absent' : 'ready', this.noXle ? health.message ?? '' : '');
    } catch (error) {
      if (mine === this.asked) this.unreachable(error) ? this.down() : this.report('ready', '');
    }
    return this.status;
  }

  async coverage(mainPath: string, sentence: string): Promise<XleEdge[] | undefined> {
    if (this.noXle) return undefined;
    const mine = ++this.asked;
    try {
      const { edges } = await firstValueFrom(
        this.data.xleLexicalEdges({ store: this.files.store, path: mainPath, sentence }));
      if (mine === this.asked) this.report('ready', '');
      return edges;
    } catch (error) {
      if (mine === this.asked) this.refused(error);
      return undefined;
    }
  }

  private refused(error: unknown): void {
    if (this.unreachable(error)) {
      this.down();
      return;
    }
    const body = error instanceof HttpErrorResponse ? error.error : undefined;
    // Spring answers an unknown address itself, naming the path; a store refusal names the file.
    const outdated = error instanceof HttpErrorResponse && error.status === 404 && !!body?.path;
    this.report('ready', outdated
      ? 'The running LiGER is too old to check sentences; rebuild and restart it.'
      : typeof body?.error === 'string' ? body.error : String((error as Error)?.message ?? error));
  }

  private unreachable(error: unknown): boolean {
    return error instanceof HttpErrorResponse && error.status === 0;
  }

  private down(): void {
    this.absentHint = LIGER_DOWN;
    this.report('absent', '');
  }

  private report(status: OracleStatus, error: string): void {
    this.status = status;
    this.error = error;
  }
}
