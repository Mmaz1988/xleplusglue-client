import { NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, Input, OnChanges, ViewChild } from '@angular/core';
import { DrsComponent } from './drs.component';
import { setFullWindow } from './full-window';
import { gridRows } from './grid-rows';
import { Layers3dComponent } from './layers-3d/layers-3d.component';
import { Linked, Links, LinkSentence, Pointer } from './links';
import { NdStyle } from './nd-proof/nd-layout';
import { NdProofComponent } from './nd-proof/nd-proof.component';
import { NO_REPRESENTATIONS, Representations, SentenceSyntax } from './representations';
import { CStructureComponent } from './syntax/c-structure.component';
import { dependenciesOf, Dependencies } from './syntax/dependencies';
import { DependenciesComponent } from './syntax/dependencies.component';
import { FFeatures } from './syntax/f-structure';
import { FStructureComponent } from './syntax/f-structure.component';
import { readXleProlog, XleSyntax } from './syntax/xle-prolog';
import { XlePrologStore } from './xle-prolog-store.service';

type Kind = 'c' | 'f' | 'dependencies' | 'composition' | 'semantics';
interface Notation { features: FFeatures; ndStyle: NdStyle; }

const LABELS: Record<Kind, string> = {
  c: 'C-structure', f: 'F-structure', dependencies: 'Dependencies', composition: 'Composition', semantics: 'Semantics',
};

/** The representations behind a graph, each in its own notation. Only reads: it never changes
 *  the analysis. */
@Component({
  selector: 'app-representation-view',
  template: `
    <div class="all" #all [class.enlarged]="enlarged" (keydown.escape)="enlarged && toggleEnlarged()">
    <div class="bar">
      <div class="panes" role="group" aria-label="Representations">
        @for (pane of panes; track pane.kind) {
        <div class="thumbnail" [class.active]="shown.includes(pane.kind)" [class.unavailable]="!pane.available">
          <!-- The pane itself, small; only the button around it can be used. -->
          <div class="miniature" inert>
            @if (pane.available) {
            <ng-container [ngTemplateOutlet]="drawing" [ngTemplateOutletContext]="{ $implicit: pane.kind }"></ng-container>
            }
          </div>
          <button type="button" [disabled]="!pane.available" [attr.aria-pressed]="shown.includes(pane.kind)"
                  (click)="choose(pane.kind)">{{ labels[pane.kind] }}</button>
        </div>
        }
      </div>
      <button type="button" class="grid-choice" [class.active]="grid" [attr.aria-pressed]="grid" (click)="setMode('grid')"
              title="Several representations side by side; a click above shows or hides one">Grid</button>
      <button type="button" class="layers-choice" [class.active]="layers" [attr.aria-pressed]="layers" (click)="setMode('layers')"
              title="Several representations as layers in space (experimental); a click above shows or hides one">3D</button>
      <button type="button" class="full-window" [attr.aria-pressed]="enlarged" (click)="toggleEnlarged()">{{ enlarged ? 'Close full window' : 'Full window' }}</button>
    </div>
    @for (problem of problems; track $index) {
    <p class="note">{{ problem }}</p>
    }
    @if (layers) {
    <app-layers-3d [kinds]="shown" [labels]="labels" [drawing]="drawing" [linked]="linked" [links]="links"></app-layers-3d>
    } @else {
    <div class="shown" [style.--rows]="rows.length">
      @for (pane of panes; track pane.kind) {
      @if (shown.includes(pane.kind)) {
      <section [attr.aria-label]="labels[pane.kind]" [style.grid-column]="'span ' + spanOf(pane.kind)">
        @if (grid) {
        <h4>{{ labels[pane.kind] }}</h4>
        }
        <ng-container [ngTemplateOutlet]="drawing" [ngTemplateOutletContext]="{ $implicit: pane.kind }"></ng-container>
      </section>
      }
      }
    </div>
    }
    </div>
    <ng-template #drawing let-kind>
      @switch (kind) {
      @case ('c') { <app-c-structure [syntax]="xle" [linked]="linked" (point)="point($event)"></app-c-structure> }
      @case ('f') { <app-f-structure [syntax]="xle" [features]="notation.features" (featuresChange)="notation.features = $event" [linked]="linked" (point)="point($event)"></app-f-structure> }
      @case ('dependencies') { <app-dependencies [sentences]="dependencies" [linked]="linked" (point)="point($event)"></app-dependencies> }
      @case ('composition') { <app-nd-proof [proofs]="representations.proofs!" [ndStyle]="notation.ndStyle" (ndStyleChange)="notation.ndStyle = $event" [linked]="linked" (point)="point($event)"></app-nd-proof> }
      @case ('semantics') { <app-drs [semantics]="representations.semantics!" [linked]="linked" (point)="point($event)"></app-drs> }
      }
    </ng-template>`,
  styles: [`
    :host { display: block; }
    .bar { display: flex; align-items: flex-end; gap: 8px; margin-bottom: 6px; }
    .panes { display: flex; gap: 6px; flex: 1; min-width: 0; }
    .thumbnail { position: relative; flex: 1 1 0; min-width: 0; max-width: 132px; border: 1px solid #cbd5e1; background: #fff; --zoom-pane-controls: none; --zoom-pane-border: 0; --zoom-pane-height: 74px; }
    .thumbnail:not(.unavailable):hover { border-color: var(--box-border-color, #00a9e0); }
    .thumbnail.active { border-color: var(--box-border-color, #00a9e0); box-shadow: 0 0 0 1px var(--box-border-color, #00a9e0); }
    .miniature { height: 74px; overflow: hidden; }
    .thumbnail button { display: block; box-sizing: border-box; width: 100%; margin: 0; border: 0; border-radius: 0; background: #f4f7fa; color: #243247; padding: 3px 4px; cursor: pointer; }
    /* The whole thumbnail is the button. */
    .thumbnail button::after { content: ''; position: absolute; inset: 0; }
    .thumbnail.active button, .grid-choice.active, .layers-choice.active { background: var(--box-border-color, #00a9e0); color: #fff; }
    .thumbnail.unavailable { border-color: #e3e8ef; }
    .thumbnail.unavailable .miniature { background: #f4f6f9; }
    .thumbnail button:disabled { color: #a5afbd; cursor: default; }
    .grid-choice, .layers-choice, .full-window { margin: 0; border-radius: 0; border: 1px solid var(--box-border-color, #00a9e0); background: #fff; color: #243247; padding: 3px 12px; cursor: pointer; }
    /* Six columns: a row has one, two or three panes. */
    .shown { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; --zoom-pane-height: 450px; }
    .shown:has(section + section) { --zoom-pane-height: 340px; }
    .all.enlarged { box-sizing: border-box; position: fixed; inset: 0; width: auto; height: auto; max-width: none; max-height: none; margin: 0; border: 0; padding: 10px 14px; background: #fff; overflow: auto; }
    /* What the thumbnails leave of the window, less the titles and gaps. */
    .all.enlarged app-layers-3d { --layers-height: calc(100vh - 150px); }
    .all.enlarged .shown { --zoom-pane-height: max(220px, calc((100vh - 135px) / var(--rows) - 32px)); }
    .shown section { min-width: 0; }
    h4 { margin: 0 0 2px; color: #243247; font-size: 0.9rem; }
    .note { margin: 4px 0 8px; color: #68758a; font-size: 0.85rem; }
  `],
  imports: [NgTemplateOutlet, Layers3dComponent, CStructureComponent, FStructureComponent, DependenciesComponent, NdProofComponent, DrsComponent],
})
export class RepresentationViewComponent implements OnChanges {
  @Input() representations: Representations = NO_REPRESENTATIONS;

  readonly labels = LABELS;
  panes: { kind: Kind; available: boolean }[] = [];
  /** What the user chose; kept while it is not there, and shown again once it is. */
  selected: Kind = 'c';
  @ViewChild('all') private all!: ElementRef<HTMLElement>;

  enlarged = false;
  grid = false;
  /** The panes as layers in space (experimental, layers-3d/). */
  layers = false;
  /** What the grid leaves out: whatever else there is, or comes, is in it. */
  private readonly leftOut = new Set<Kind>();
  /** How f-structures and proofs are written, one choice for a single pane and one for the grid:
   *  the grid starts with the compact notations. */
  private readonly notations: Record<'single' | 'grid', Notation> = {
    single: { features: 'default', ndStyle: 'full' },
    grid: { features: 'preds', ndStyle: 'none' },
  };
  xle: XleSyntax[] = [];
  dependencies: Dependencies[] = [];
  problems: string[] = [];
  private read: SentenceSyntax[] | null = null;
  /** What the mouse is on in one pane lights up in the others. */
  links = Links.of([]);
  private pointer: Pointer | null = null;
  linked: Linked | null = null;

  constructor(private prolog: XlePrologStore) {}

  get notation(): Notation {
    return this.notations[this.several ? 'grid' : 'single'];
  }

  /** The pane chosen, or the first there is; in the grid all that are not left out. */
  get shown(): Kind[] {
    const available = this.panes.filter(pane => pane.available).map(pane => pane.kind);
    const inGrid = available.filter(kind => !this.leftOut.has(kind));
    if (this.several && inGrid.length) return inGrid;
    return available.includes(this.selected) ? [this.selected] : available.slice(0, 1);
  }

  get rows(): number[] {
    return gridRows(this.shown.length);
  }

  /** How many of the grid's six columns a pane takes. */
  spanOf(kind: Kind): number {
    let left = this.shown.indexOf(kind);
    for (const panes of this.rows) {
      if (left < panes) return 6 / panes;
      left -= panes;
    }
    return 6;
  }

  toggleEnlarged(): void {
    this.enlarged = !this.enlarged;
    setFullWindow(this.all.nativeElement, this.enlarged);
  }

  /** The grid or the layers: several panes at once, the same ones. */
  get several(): boolean {
    return this.grid || this.layers;
  }

  setMode(mode: 'grid' | 'layers'): void {
    this.grid = mode === 'grid' && !this.grid;
    this.layers = mode === 'layers' && !this.layers;
  }

  choose(kind: Kind): void {
    if (!this.several) {
      this.selected = kind;
    } else if (!this.shown.includes(kind)) {
      this.leftOut.delete(kind);
    } else if (this.shown.length > 1) {
      this.leftOut.add(kind);
    }
  }

  point(pointer: Pointer | null): void {
    if (JSON.stringify(pointer) === JSON.stringify(this.pointer)) return;
    this.pointer = pointer;
    this.linked = this.links.resolve(pointer);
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
    this.point(null);
    const linking: LinkSentence[] = [];
    for (const [index, { sentenceId, synId, structure }] of sentences.entries()) {
      const which = sentences.length > 1 ? `Sentence ${index + 1}` : 'This sentence';
      const dependencies = dependenciesOf(structure);
      const prolog = this.prolog.get(sentenceId, synId);
      if (dependencies) {
        linking.push({ structure, xle: null, pane: this.dependencies.length });
        this.dependencies.push(dependencies);
      } else if (prolog === undefined) {
        linking.push({ structure, xle: null, pane: null });
        this.problems.push(`${which} has to be parsed again to see its c- and f-structure: XLE's output is not saved.`);
      } else {
        try {
          const xle = readXleProlog(prolog);
          linking.push({ structure, xle, pane: this.xle.length });
          this.xle.push(xle);
        } catch (error) {
          linking.push({ structure, xle: null, pane: null });
          console.error('[RepresentationView] XLE output not read', { sentenceId, synId, error });
          this.problems.push(`${which}: XLE's output could not be read (${(error as Error).message}).`);
        }
      }
    }
    this.links = Links.of(linking);
  }
}
