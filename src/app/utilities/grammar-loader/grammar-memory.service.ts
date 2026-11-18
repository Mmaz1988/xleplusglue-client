import { Injectable } from '@angular/core';

/** The grammar a view's user last loaded by hand, per view, for the rest of the app session
 *  (not across a reload). A view that remembers one loads it again when it is shown, instead of
 *  the default: a grammar selected on purpose stays selected. */
@Injectable({ providedIn: 'root' })
export class GrammarMemoryService {
  private readonly selected = new Map<string, string>();

  get(view: string): string | undefined {
    return this.selected.get(view);
  }

  set(view: string, path: string): void {
    this.selected.set(view, path);
  }
}
