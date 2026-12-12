import { Injectable } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { XleOracle, type OracleStatus, type XleEdge } from 'xle-grammar-explorer';

import { DataService } from '../data.service';
import { RedisGrammarFileService } from './redis-grammar-file.service';

/**
 * The grammar explorer's XLE, behind LiGER (xleplusglue docs/plans/EXPLORER_XLE_VIA_LIGER_PLAN.md):
 * the sentence bar's words are checked with the shown grammar as last saved in the store,
 * whatever grammar LiGER has loaded for the other views.
 */
@Injectable()
export class LigerXleOracle extends XleOracle {
  override readonly absentHint = 'LiGER (localhost:8080) is not reachable; start it to check with XLE.';

  /** Questions asked: only the latest one's outcome is shown. */
  private asked = 0;

  constructor(private data: DataService, private files: RedisGrammarFileService) {
    super();
  }

  /** There is nothing to probe for: the first question tells whether LiGER is there, and
   *  every later one asks again, so a LiGER started meanwhile is picked up. */
  async check(): Promise<OracleStatus> {
    if (this.status === 'unchecked') this.status = 'ready';
    return this.status;
  }

  async recheck(): Promise<OracleStatus> {
    this.error = '';
    return (this.status = 'ready');
  }

  async coverage(mainPath: string, sentence: string): Promise<XleEdge[] | undefined> {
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
    if (error instanceof HttpErrorResponse && error.status === 0) {
      this.report('absent', '');
      return;
    }
    const body = error instanceof HttpErrorResponse ? error.error : undefined;
    // Spring answers an unknown address itself, naming the path; a store refusal names the file.
    const outdated = error instanceof HttpErrorResponse && error.status === 404 && !!body?.path;
    this.report('ready', outdated
      ? 'The running LiGER is too old to check sentences; rebuild and restart it.'
      : typeof body?.error === 'string' ? body.error : String((error as Error)?.message ?? error));
  }

  private report(status: OracleStatus, error: string): void {
    this.status = status;
    this.error = error;
  }
}
