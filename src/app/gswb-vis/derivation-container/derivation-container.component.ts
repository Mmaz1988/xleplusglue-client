import { ChangeDetectorRef, Component, EventEmitter, Input, OnDestroy, Output, ViewChild } from '@angular/core';
import { EditorComponent } from "../../editor/editor.component";
import { GswbGraphVisComponent } from "../gswb-graph-vis/gswb-graph-vis.component";
import { GswbProofNode } from '../../models/models';
import { NdStyle } from '../../representation-view/nd-proof/nd-layout';
import { DerivationEntry } from './derivation-entries';

@Component({
    selector: 'app-derivation-container',
    templateUrl: './derivation-container.component.html',
    styleUrls: ['./derivation-container.component.css'],
    standalone: false
})


export class DerivationContainerComponent implements OnDestroy {

  @ViewChild('editorVis') editorVis: EditorComponent;
  @ViewChild('graphVis') graphVis: GswbGraphVisComponent;

  /** How much of the meanings the proofs show. */
  @Input() ndStyle: NdStyle = 'full';
  @Output() ndStyleChange = new EventEmitter<NdStyle>();
  /** What is shown, for the dialog: the text, the graph, or the proofs. */
  @Output() shown = new EventEmitter<string | { kind: 'graph', graph: any } | { kind: 'proof', proofs: GswbProofNode[] }>();

  // All hidden until an entry is shown. Set here, not in ngAfterViewInit: changing them
  // after the first check is an ExpressionChangedAfterItHasBeenChecked error in dev mode.
  showEditor = false; // Set to true to display the editor component
  showGraph = false; // Set to true to display the graph component
  proofs: GswbProofNode[] | null = null;

  entries: DerivationEntry[] = [];
  /** What is shown of an entry with both a graph and proofs; kept from entry to entry. */
  view: 'graph' | 'proof' = 'graph';
  index = 0;

  private pendingTimer?: ReturnType<typeof setTimeout>;
  private pendingFrame?: number;

  constructor(private changeDetector: ChangeDetectorRef) {}

  ngOnDestroy(): void {
    clearTimeout(this.pendingTimer);
    if (this.pendingFrame !== undefined) cancelAnimationFrame(this.pendingFrame);
  }

  /** Shows the first of `entries`, or the one on display if it is still among them; the
   *  others are a click away. Deferred: it is called from
   *  the sem view's reading changes, which can happen while the page is being checked. */
  show(entries: DerivationEntry[]): void {
    clearTimeout(this.pendingTimer);
    this.pendingTimer = setTimeout(() => {
      const label = this.entries[this.index]?.label;
      this.entries = entries;
      this.index = Math.max(0, entries.findIndex(entry => entry.label === label));
      this.render();
    }, 0);
  }

  get hasChoice(): boolean {
    const entry = this.entries[this.index];
    return !!entry?.graph && !!entry.proofs;
  }

  setView(view: 'graph' | 'proof'): void {
    if (view === this.view) return;
    this.view = view;
    this.render();
  }

  next(): void {
    if (this.entries.length < 2) return;
    this.index = (this.index + 1) % this.entries.length;
    this.render();
  }

  previous(): void {
    if (this.entries.length < 2) return;
    this.index = (this.index - 1 + this.entries.length) % this.entries.length;
    this.render();
  }

  private render(): void {
    const entry = this.entries[this.index];
    this.showGraph = !!entry?.graph && (this.view === 'graph' || !entry.proofs);
    this.proofs = this.showGraph ? null : entry?.proofs ?? null;
    this.showEditor = !!entry && !entry.graph && !entry.proofs;
    // Creates the view a flag just turned on now, rather than at a check that may come
    // after the content was handed to a view that did not exist yet.
    this.changeDetector.detectChanges();
    if (!entry) return;
    if (this.showGraph) {
      this.graphVis?.renderGraph(entry.graph.graphElements);
      this.shown.emit({ kind: 'graph', graph: entry.graph.graphElements });
    } else if (entry.proofs) {
      this.shown.emit({ kind: 'proof', proofs: entry.proofs });
    } else {
      this.editorVis?.updateContent(entry.text ?? '');
      this.shown.emit(entry.text ?? '');
    }
    // A view created in this task was measured before the browser laid it out: CodeMirror
    // then paints nothing until clicked, cytoscape draws into an empty box. Measure again.
    if (this.pendingFrame !== undefined) cancelAnimationFrame(this.pendingFrame);
    this.pendingFrame = requestAnimationFrame(() => {
      this.pendingFrame = undefined;
      this.editorVis?.refresh();
      this.graphVis?.refit();
    });
  }

}
