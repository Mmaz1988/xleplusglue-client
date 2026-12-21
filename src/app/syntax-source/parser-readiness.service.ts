import { Injectable } from '@angular/core';

import { describeGrammar } from '../liger-workspace/grammar-store-ref';
import { SyntaxSourceService } from './syntax-source.service';

/** Where LiGER's XLE grammar stands, as the grammar loaders last reported it. */
export type GrammarState = 'none' | 'loading' | 'loaded' | 'failed';

/**
 * Whether a parse can start: with XLE, once a grammar has loaded; with UD, while Stanza lists the
 * session's model. Every view's parse buttons ask `blockedReason` and are off, with that reason
 * shown, while it is set: a parse without a parser only came back empty ("Parsed 0 of 43
 * sentences"), which said nothing about why (user, 2026-12-21).
 *
 * LiGER has one grammar loaded at a time, so there is one state for the whole client, kept by
 * whichever grammar loader loads.
 */
@Injectable({ providedIn: 'root' })
export class ParserReadinessService {
  grammarState: GrammarState = 'none';
  /** The grammar of the last load, asked for or done. */
  grammarPath = '';

  constructor(private syntaxSource: SyntaxSourceService) {}

  grammarLoading(path: string): void {
    this.grammarState = 'loading';
    this.grammarPath = path;
  }

  grammarLoaded(path: string): void {
    this.grammarState = 'loaded';
    this.grammarPath = path;
  }

  grammarFailed(path: string): void {
    this.grammarState = 'failed';
    this.grammarPath = path;
  }

  /** Why no parse can start now, or null when one can. */
  get blockedReason(): string | null {
    const source = this.syntaxSource.source;
    if (source.kind === 'ud') {
      const stanza = this.syntaxSource.stanzaModel;
      if (this.syntaxSource.udModels.some(model => model.id === stanza)) return null;
      const why = this.syntaxSource.udModels.length
        ? `Stanza has no model ${stanza}`
        : 'Stanza is not running or not installed';
      const rules = source.model === stanza ? '' : `, rules ${source.model}`;
      return `This session parses with UD (Stanza model ${stanza}${rules}), and ${why}: install it on the `
        + 'Services page, then open the menu again.'
        + (this.syntaxSource.udError ? ` (${this.syntaxSource.udError})` : '');
    }
    switch (this.grammarState) {
      case 'loaded':
        return null;
      case 'loading':
        return 'The grammar is still loading.';
      case 'failed':
        return `The grammar could not be loaded (${describeGrammar(this.grammarPath)}): pick one under Select grammar.`;
      default:
        return 'No grammar is loaded: pick one under Select grammar.';
    }
  }
}
