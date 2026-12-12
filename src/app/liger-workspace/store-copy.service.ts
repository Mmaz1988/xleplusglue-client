import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { StoreGrammarRef } from './grammar-store-ref';

/** A store grammar as LiGER loaded it: written to its disk as a copy of one revision. */
export interface StoreCopy {
  ref: StoreGrammarRef & { revision: number };
  /** The grammar's main file in the copy, as LiGER reported it. */
  grammar: string;
  /** The copy's root ("./grammar_store_cache/grammars/r12"): where the grammar's LiGER
   *  files are read from, so a store grammar is never paired with disk files. */
  root: string;
}

/** The store copy LiGER files are picked from: the loaded grammar's, or a newer one written
 *  since (a rule file was saved to the store, or the rule set read from it again). */
export interface StoreFiles {
  store: string;
  revision: number;
  root: string;
}

/**
 * The store copy LiGER loaded last, for everything that reads LiGER files beside a grammar:
 * the LiGER config picker lists its configs, the workspace browses it, and a restored
 * session's rule set is reopened in it (GRAMMAR_STORE_PLAN.md Stage 6). LiGER has one
 * grammar loaded at a time, so there is one copy, set by whichever grammar loader loaded it.
 */
@Injectable({ providedIn: 'root' })
export class StoreCopyService {
  private readonly subject = new BehaviorSubject<StoreCopy | null>(null);
  readonly copy$: Observable<StoreCopy | null> = this.subject.asObservable();

  private readonly filesSubject = new BehaviorSubject<StoreFiles | null>(null);
  readonly files$: Observable<StoreFiles | null> = this.filesSubject.asObservable();

  get files(): StoreFiles | null {
    return this.filesSubject.value;
  }

  /** LiGER files come from this copy now; the loaded grammar stays what it was. */
  filesFrom(files: StoreFiles): void {
    this.filesSubject.next(files);
  }

  get current(): StoreCopy | null {
    return this.subject.value;
  }

  /** Records a grammar LiGER loaded from the store at `ref` (with its revision). */
  loaded(ref: StoreGrammarRef & { revision: number }, grammar: string): StoreCopy {
    const normalized = grammar.replace(/\\/g, '/');
    const root = normalized.endsWith('/' + ref.path)
      ? normalized.slice(0, -(ref.path.length + 1))
      : normalized.replace(/\/[^/]*$/, '');
    const copy = { ref, grammar, root };
    this.subject.next(copy);
    this.filesFrom({ store: ref.store, revision: ref.revision, root });
    return copy;
  }
}
