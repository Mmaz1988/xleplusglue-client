import { Component, Input, OnInit, ViewChild, AfterViewInit, Output, EventEmitter } from '@angular/core';
import { ReportHighlightService } from '../report-highlight.service';



type GswbSolution = { id: string; solution: string };
type GswbDiscriminant = any;

@Component({
    selector: 'app-test-result',
    templateUrl: './test-result.component.html',
    styleUrls: ['./test-result.component.css'],
    standalone: false
})
export class TestResultComponent  {

  constructor(private highlightSettings: ReportHighlightService) {}

  /** The tints drawn, after the sidebar's highlight switches. */
  get tints(): Record<string, boolean> {
    const on = this.highlightSettings.highlights;
    return {
      'highlight-block': on.unsuccessful && this.noOfSolutions === 0,
      'multi-selected': on.ambiguous && this.selectedSolutionIds.length > 1,
    };
  }

  @Input() displayIndex: number | null = null;
  @Input() selectedSolutionIds: string[] = [];

  @Output() openSemVis = new EventEmitter<{
    sentenceId: string;
    items: any[];
    discriminants?: any[];
    startIndex?: number;
    meaningConstructors?: any;
  }>();

  sentence_id: string = '';
  sentence: string = '';
  numberOfAppliedRules: number = 0;
  numberOfMCsets: number = 0;
  noOfSolutions: number = 0;

  noOfSelectedSolutions: number = 0;
  selectedSolutions: string[] = []; // solution IDs

  ligerGraph: any;
  ligerMCsets: string = '';
  allMCs: string[] = [];
  gswbDerivation: any;

  private semvisItems: GswbSolution[] = [];
  private discriminants: GswbDiscriminant[] = [];

  // test-result.component.ts
  private _data: any;

  @Input()
  set data(v: any) {
    this._data = v;
    this.hydrateFromData();
  }
  get data(): any { return this._data; }

  private hydrateFromData(): void {
    if (!this._data) return;

    this.sentence_id = this._data.sentence_id;
    this.sentence = this._data.sentence;
    this.numberOfAppliedRules = this._data.noOfAppliedRules;
    this.numberOfMCsets = this._data.noOfMCsets;
    this.noOfSolutions = this._data.noOfSolutions;

    this.gswbDerivation = this._data.gswbDerivation;
    this.ligerGraph = this._data.ligerGraph;
    this.ligerMCsets = this._data.ligerMCsets;
    this.allMCs = this._data.allMCs;

    this.semvisItems = (this._data.gswbSolutions ?? []) as GswbSolution[];
    this.discriminants = Array.isArray(this._data.discriminants) ? this._data.discriminants : [];

    const selectedIds = Array.isArray(this.selectedSolutionIds) ? this.selectedSolutionIds : [];
    this.selectedSolutions = selectedIds.length > 0 ? [...selectedIds] : this.semvisItems.map(s => s.id);
    this.noOfSelectedSolutions = this.selectedSolutions.length;
  }


  openSolutionsDialog(startIndex = 0): void {
    this.openSemVis.emit({
      sentenceId: this.sentence_id,
      items: this.semvisItems,
      discriminants: this.discriminants,
      startIndex,
      meaningConstructors: this.allMCs,
    });
  }




}
