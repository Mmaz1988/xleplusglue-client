import { Component, EventEmitter, Output } from '@angular/core';
import { SyntaxSourceService } from '../../syntax-source/syntax-source.service';

/**
 * The XLE analysis limit, next to a parse button: how many analyses of a sentence LiGER keeps
 * at most. One value for every view (SyntaxSourceService), sent with every XLE parse. Hidden
 * while the session parses with UD. A value LiGER would refuse is not taken: the field shows
 * the last valid one again when it loses focus.
 */
@Component({
    selector: 'app-analysis-limit',
    template: `
    @if (!syntaxSource.isUd) {
<label class="analysis-limit"
           title="XLE: at most this many analyses of a sentence are kept (the first ones XLE prints). A parse with more says so.">
      max. analyses
      <input #limitInput type="number" min="1" step="1"
             [value]="syntaxSource.maxAnalyses"
             (change)="set(limitInput)"
             (blur)="limitInput.value = '' + syntaxSource.maxAnalyses">
    </label>
}
  `,
    styles: [`
    .analysis-limit { display: inline-flex; align-items: center; gap: 4px; margin-left: 8px; font-size: 0.9em; }
    .analysis-limit input { width: 5.5em; }
  `],
    standalone: false
})
export class AnalysisLimitComponent {
  /** The new limit, after it was taken. */
  @Output() changed = new EventEmitter<number>();

  constructor(public syntaxSource: SyntaxSourceService) {}

  set(input: HTMLInputElement): void {
    if (this.syntaxSource.setMaxAnalyses(input.valueAsNumber)) {
      this.changed.emit(this.syntaxSource.maxAnalyses);
    } else {
      input.value = String(this.syntaxSource.maxAnalyses);
    }
  }
}
