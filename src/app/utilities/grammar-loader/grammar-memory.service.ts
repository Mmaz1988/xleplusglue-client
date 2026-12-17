import { Injectable } from '@angular/core';

/** Analysis and the grammar explorer share one grammar: a pick in either is the other's too.
 *  Chat and regression keep their own, since their reasoning settings depend on it. */
export const SHARED_GRAMMAR = 'analysis';

const STORAGE_KEY = 'xleplusglue.shared-grammar';

/** The grammar a view's user last loaded by hand, per view, for the rest of the app session.
 *  A view that remembers one loads it again when it is shown, instead of the default: a
 *  grammar selected on purpose stays selected. The shared one also outlives a reload. */
@Injectable({ providedIn: 'root' })
export class GrammarMemoryService {
  private readonly selected = new Map<string, string>();

  get(view: string): string | undefined {
    return this.selected.get(view) ?? (view === SHARED_GRAMMAR ? this.stored() : undefined);
  }

  set(view: string, path: string): void {
    this.selected.set(view, path);
    if (view !== SHARED_GRAMMAR) return;
    try {
      localStorage.setItem(STORAGE_KEY, path);
    } catch {
      // Private browsing: remembered until the reload.
    }
  }

  /** The grammar is gone: the view starts with the default again. */
  forget(view: string): void {
    this.selected.delete(view);
    if (view !== SHARED_GRAMMAR) return;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Private browsing: nothing was stored.
    }
  }

  private stored(): string | undefined {
    try {
      return localStorage.getItem(STORAGE_KEY) ?? undefined;
    } catch {
      return undefined;
    }
  }
}
