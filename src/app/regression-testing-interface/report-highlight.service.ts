import { Injectable } from '@angular/core';

/** Which tints the parsing and inference reports draw. Shared by both reports' rows; all on by
 *  default. Kept per browser (a viewing preference, not session data). */
export interface ReportHighlights {
  /** Red: a sentence without a parse, an item predicted against its gold label. */
  unsuccessful: boolean;
  /** Yellow: a sentence with several selected parses, an item sending several readings. */
  ambiguous: boolean;
  /** Orange: an item one of whose sentences still has several selected parses. */
  ambiguousSource: boolean;
}

const STORAGE_KEY = 'regression-report-highlights';
const DEFAULTS: ReportHighlights = { unsuccessful: true, ambiguous: true, ambiguousSource: true };

@Injectable({ providedIn: 'root' })
export class ReportHighlightService {
  highlights: ReportHighlights = ReportHighlightService.load();

  set(key: keyof ReportHighlights, on: boolean): void {
    this.highlights = { ...this.highlights, [key]: on };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.highlights));
    } catch { /* storage unavailable: the choice lasts until reload */ }
  }

  private static load(): ReportHighlights {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
      if (stored && typeof stored === 'object') {
        return {
          unsuccessful: stored.unsuccessful !== false,
          ambiguous: stored.ambiguous !== false,
          ambiguousSource: stored.ambiguousSource !== false,
        };
      }
    } catch { /* fall through to the defaults */ }
    return { ...DEFAULTS };
  }
}
