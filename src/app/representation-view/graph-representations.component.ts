import { Component, Input } from '@angular/core';
import { APP_DEFAULTS } from '../app-defaults';
import { Representations } from './representations';
import { RepresentationViewComponent } from './representation-view.component';

/** Put around a graph: a switch between it and the representations behind it. */
@Component({
  selector: 'app-graph-representations',
  template: `
    @if (representations && enabled) {
    <div class="view-choice" role="group" aria-label="Show the analysis as">
      <button type="button" [class.active]="view === 'graph'" [attr.aria-pressed]="view === 'graph'" (click)="view = 'graph'">Graph</button>
      <button type="button" [class.active]="view !== 'graph'" [attr.aria-pressed]="view !== 'graph'" (click)="view = 'representations'">Representations</button>
    </div>
    @if (view === 'representations') {
    <!-- Loaded when first opened. -->
    @defer (on immediate) {
    <app-representation-view [representations]="representations"></app-representation-view>
    }
    }
    }
    <!-- Out of sight, not out of the page: a graph drawn into a box without a size stays empty. -->
    <div class="graph-layer" [class.behind]="representations && enabled && view !== 'graph'"><ng-content></ng-content></div>`,
  styles: [`
    :host { display: block; position: relative; min-width: 0; }
    .graph-layer.behind { position: absolute; inset: 0 0 auto; visibility: hidden; height: 0; overflow: hidden; }
    .view-choice { display: flex; justify-content: flex-end; margin-bottom: 6px; }
    .view-choice button { border: 1px solid var(--box-border-color, #00a9e0); background: #fff; color: #243247; padding: 2px 12px; cursor: pointer; }
    .view-choice button + button { border-left: 0; }
    .view-choice button.active { background: var(--box-border-color, #00a9e0); color: #fff; }
  `],
  imports: [RepresentationViewComponent],
})
export class GraphRepresentationsComponent {
  /** Null: only the graph, without a switch. */
  @Input() representations: Representations | null = null;

  readonly enabled = APP_DEFAULTS.representationView;
  view: 'graph' | 'representations' = 'graph';
}
