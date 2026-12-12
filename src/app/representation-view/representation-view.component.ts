import { Component, Input, OnChanges } from '@angular/core';
import { DrsComponent } from './drs.component';
import { NdStyle } from './nd-proof/nd-layout';
import { NdProofComponent } from './nd-proof/nd-proof.component';
import { NO_REPRESENTATIONS, Representations, SentenceSyntax } from './representations';
import { CStructureComponent } from './syntax/c-structure.component';
import { dependenciesOf, Dependencies } from './syntax/dependencies';
import { DependenciesComponent } from './syntax/dependencies.component';
import { FStructureComponent } from './syntax/f-structure.component';
import { readXleProlog, XleSyntax } from './syntax/xle-prolog';
import { XlePrologStore } from './xle-prolog-store.service';

type Kind = 'c' | 'f' | 'dependencies' | 'composition' | 'semantics';
const LABELS: Record<Kind, string> = {
  c: 'C-structure', f: 'F-structure', dependencies: 'Dependencies', composition: 'Composition', semantics: 'Semantics',
};

/** The representations behind a graph, each in its own notation. Only reads: it never changes
 *  the analysis. */
@Component({
  selector: 'app-representation-view',
  template: `
    <div class="panes" role="group" aria-label="Representation">
      @for (pane of panes; track pane.kind) {
      <button type="button" [disabled]="!pane.available" [class.active]="pane.kind === shown"
              [attr.aria-pressed]="pane.kind === shown" (click)="selected = pane.kind">{{ labels[pane.kind] }}</button>
      }
    </div>
    @for (problem of problems; track $index) {
    <p class="note">{{ problem }}</p>
    }
    @switch (shown) {
    @case ('c') { <app-c-structure [syntax]="xle"></app-c-structure> }
    @case ('f') { <app-f-structure [syntax]="xle"></app-f-structure> }
    @case ('dependencies') { <app-dependencies [sentences]="dependencies"></app-dependencies> }
    @case ('composition') { <app-nd-proof [proofs]="representations.proofs!" [(ndStyle)]="ndStyle"></app-nd-proof> }
    @case ('semantics') { <app-drs [semantics]="representations.semantics!"></app-drs> }
    }`,
  styles: [`
    :host { display: block; }
    .panes { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; }
    .panes button { border: 1px solid var(--box-border-color, #00a9e0); background: #fff; color: #243247; padding: 3px 12px; cursor: pointer; }
    .panes button.active { background: var(--box-border-color, #00a9e0); color: #fff; }
    .panes button:disabled { border-color: #d8dee8; color: #a5afbd; cursor: default; }
    .note { margin: 4px 0 8px; color: #68758a; font-size: 0.85rem; }
  `],
  imports: [CStructureComponent, FStructureComponent, DependenciesComponent, NdProofComponent, DrsComponent],
})
export class RepresentationViewComponent implements OnChanges {
  @Input() representations: Representations = NO_REPRESENTATIONS;

  readonly labels = LABELS;
  panes: { kind: Kind; available: boolean }[] = [];
  /** What the user chose; kept while it is not there, and shown again once it is. */
  selected: Kind = 'c';
  ndStyle: NdStyle = 'full';
  xle: XleSyntax[] = [];
  dependencies: Dependencies[] = [];
  problems: string[] = [];
  private read: SentenceSyntax[] | null = null;

  constructor(private prolog: XlePrologStore) {}

  /** The pane chosen, or the first there is. */
  get shown(): Kind | null {
    const available = this.panes.filter(pane => pane.available).map(pane => pane.kind);
    return available.includes(this.selected) ? this.selected : available[0] ?? null;
  }

  ngOnChanges(): void {
    const { sentences, proofs, semantics } = this.representations;
    if (sentences !== this.read) this.readSyntax(sentences);
    this.panes = [
      ...(this.dependencies.length
        ? [{ kind: 'dependencies' as const, available: true }]
        : [{ kind: 'c' as const, available: this.xle.length > 0 }, { kind: 'f' as const, available: this.xle.length > 0 }]),
      { kind: 'composition', available: !!proofs?.length },
      { kind: 'semantics', available: !!semantics },
    ];
  }

  private readSyntax(sentences: SentenceSyntax[]): void {
    this.read = sentences;
    this.xle = [];
    this.dependencies = [];
    this.problems = [];
    for (const [index, { sentenceId, synId, structure }] of sentences.entries()) {
      const which = sentences.length > 1 ? `Sentence ${index + 1}` : 'This sentence';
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
  }
}
