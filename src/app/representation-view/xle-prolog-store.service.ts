import { Injectable } from '@angular/core';

/** XLE's own output of the current discourse's sentences, in memory only: it is not part of the
 *  analysis document and never saved. */
@Injectable({ providedIn: 'root' })
export class XlePrologStore {
  private bySentence = new Map<string, Record<string, string>>();

  /** What a parse of `sentenceId` returned, by syntax id; replaces an earlier parse of it. */
  put(sentenceId: string, prolog: Record<string, string> | undefined): void {
    this.bySentence.set(sentenceId, prolog ?? {});
  }

  get(sentenceId: string, synId: string): string | undefined {
    return this.bySentence.get(sentenceId)?.[synId];
  }

  clear(): void {
    this.bySentence.clear();
  }
}
