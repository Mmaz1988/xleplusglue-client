import { Injectable } from '@angular/core';
import { StoreGrammarRef } from '../liger-workspace/grammar-store-ref';

/** The XLE grammar the current view shows as loaded, set by its grammar loader. LiGER has one
 *  loaded grammar for every browser tab and script, so before a parse DataService checks that it
 *  still is this one. Null while a load is running or after one failed: nothing to check. */
@Injectable({ providedIn: 'root' })
export class ShownGrammarService {
  current: (StoreGrammarRef & { revision: number }) | null = null;
}
