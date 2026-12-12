import { Component, Input, OnChanges } from '@angular/core';
import { SentenceSyntax } from './sentence-syntax';
import { CStructureComponent } from './syntax/c-structure.component';
import { dependenciesOf, Dependencies } from './syntax/dependencies';
import { DependenciesComponent } from './syntax/dependencies.component';
import { FStructureComponent } from './syntax/f-structure.component';
import { readXleProlog, XleSyntax } from './syntax/xle-prolog';
import { XlePrologStore } from './xle-prolog-store.service';

type Pane = 'c' | 'f' | 'dependencies';
const LABELS: Record<Pane, string> = { c: 'C-structure', f: 'F-structure', dependencies: 'Dependencies' };

/** The representations behind a graph, each in its own notation. Only reads: it never changes
 *  the analysis. */
@Component({
  selector: 'app-representation-view',
  template: `
    @if (panes.length) {
    <div class="panes" role="group" aria-label="Representation">
      @for (pane of panes; track pane) {
      <button type="button" [class.active]="pane === selected" [attr.aria-pressed]="pane === selected" (click)="selected = pane">{{ labels[pane] }}</button>
      }
    </div>
    }
    @for (problem of problems; track $index) {
    <p class="note">{{ problem }}</p>
    }
    @if (panes.length) {
    @switch (selected) {
    @case ('c') { <app-c-structure [syntax]="xle"></app-c-structure> }
    @case ('f') { <app-f-structure [syntax]="xle"></app-f-structure> }
    @case ('dependencies') { <app-dependencies [sentences]="dependencies"></app-dependencies> }
    }
    }`,
  styles: [`
    :host { display: block; }
    .panes { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; }
    .panes button { border: 1px solid var(--box-border-color, #00a9e0); background: #fff; color: #243247; padding: 3px 12px; cursor: pointer; }
    .panes button.active { background: var(--box-border-color, #00a9e0); color: #fff; }
    .note { margin: 4px 0 8px; color: #68758a; font-size: 0.85rem; }
  `],
  imports: [CStructureComponent, FStructureComponent, DependenciesComponent],
})
export class RepresentationViewComponent implements OnChanges {
  /** The sentences of the graph shown: one, or those of a merged sequence. */
  @Input() sentences: SentenceSyntax[] = [];

  readonly labels = LABELS;
  panes: Pane[] = [];
  /** Kept from sentence to sentence where it exists there too. */
  selected: Pane = 'c';
  xle: XleSyntax[] = [];
  dependencies: Dependencies[] = [];
  problems: string[] = [];

  constructor(private prolog: XlePrologStore) {}

  ngOnChanges(): void {
    this.xle = [];
    this.dependencies = [];
    this.problems = [];
    if (!this.sentences.length) this.problems.push('Nothing to show yet: parse a sentence first.');
    for (const [index, { sentenceId, synId, structure }] of this.sentences.entries()) {
      const which = this.sentences.length > 1 ? `Sentence ${index + 1}` : 'This sentence';
      const dependencies = dependenciesOf(structure);
      const prolog = this.prolog.get(sentenceId, synId);
      if (dependencies) {
        this.dependencies.push(dependencies);
      } else if (prolog === undefined) {
        this.problems.push(`${which} has to be parsed again to see its c- and f-structure: XLE's output is not saved.`);
      } else {
        try {
          this.xle.push(readXleProlog(prolog));
        } catch (error) {
          console.error('[RepresentationView] XLE output not read', { sentenceId, synId, error });
          this.problems.push(`${which}: XLE's output could not be read (${(error as Error).message}).`);
        }
      }
    }
    this.panes = [...(this.xle.length ? ['c', 'f'] as const : []), ...(this.dependencies.length ? ['dependencies'] as const : [])];
    if (!this.panes.includes(this.selected) && this.panes.length) this.selected = this.panes[0];
  }
}
