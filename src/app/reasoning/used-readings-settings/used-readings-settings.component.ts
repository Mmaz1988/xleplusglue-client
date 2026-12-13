import { Component, EventEmitter, Input, Output } from '@angular/core';
import { AnaphoraRankerSelection } from '../../models/models';
import {
  CRITERION_HINTS,
  CRITERION_LABELS,
  FILTER_HINTS,
  FILTER_LABELS,
  HIDE_FILTERS,
  ORDER_HINT,
  READING_CRITERIA,
  ReadingCriterion,
  ReadingFilter,
  ReadingSelection,
  normalizedReadingSelection,
} from '../../reading-order';

/**
 * "Used readings": which readings of a discourse a view uses and in what order -- what it shows
 * and, in chat and regression, what goes to Vampire -- unless the discourse has its own
 * selection in its sem view. The anaphora rankers show only with the LM criterion: without it,
 * nothing is ranked. Analysis, chat and regression share it.
 */
@Component({
    selector: 'app-used-readings-settings',
    templateUrl: './used-readings-settings.component.html',
    styleUrls: ['./used-readings-settings.component.css'],
    standalone: false
})
export class UsedReadingsSettingsComponent {
  @Input() selection: ReadingSelection = { criteria: [], filters: [], k: null };
  @Input() rankers: string[] | undefined;
  @Input() averager: string | undefined;
  @Output() selectionChange = new EventEmitter<ReadingSelection>();
  @Output() rankersChange = new EventEmitter<AnaphoraRankerSelection>();

  readonly criteria = READING_CRITERIA;
  readonly hideFilters = HIDE_FILTERS;
  readonly criterionLabels = CRITERION_LABELS;
  readonly criterionHints = CRITERION_HINTS;
  readonly filterLabels = FILTER_LABELS;
  readonly filterHints = FILTER_HINTS;
  readonly orderHint = ORDER_HINT;

  get usesLm(): boolean {
    return this.selection.criteria.includes('lm');
  }

  toggleCriterion(criterion: ReadingCriterion): void {
    this.emit({
      ...this.selection,
      criteria: this.selection.criteria.includes(criterion)
        ? this.selection.criteria.filter(checked => checked !== criterion)
        : [...this.selection.criteria, criterion],
    });
  }

  toggleFilter(filter: ReadingFilter): void {
    this.emit({
      ...this.selection,
      filters: this.selection.filters.includes(filter)
        ? this.selection.filters.filter(checked => checked !== filter)
        : [...this.selection.filters, filter],
    });
  }

  /** "all" or a number of places. */
  setTopK(value: string): void {
    const k = value === 'all' ? null : Number(value);
    this.emit({ ...this.selection, k: k === null || k >= 1 ? k : 1 });
  }

  private emit(selection: ReadingSelection): void {
    this.selectionChange.emit(normalizedReadingSelection(selection));
  }
}
