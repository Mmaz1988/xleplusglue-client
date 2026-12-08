import { Component, EventEmitter, Output, ViewChild } from '@angular/core';
import { EditorComponent } from "../../editor/editor.component";
import { GswbGraphVisComponent } from "../gswb-graph-vis/gswb-graph-vis.component";
import { DerivationEntry } from './derivation-entries';

@Component({
  selector: 'app-derivation-container',
  templateUrl: './derivation-container.component.html',
  styleUrls: ['./derivation-container.component.css']
})


export class DerivationContainerComponent {

  @ViewChild('editorVis') editorVis: EditorComponent;
  @ViewChild('graphVis') graphVis: GswbGraphVisComponent;

  /** What is shown, for the dialog: the text, or the graph. */
  @Output() shown = new EventEmitter<string | { kind: 'graph', graph: any }>();

  // Both hidden until an entry is shown. Set here, not in ngAfterViewInit: changing them
  // after the first check is an ExpressionChangedAfterItHasBeenChecked error in dev mode.
  showEditor = false; // Set to true to display the editor component
  showGraph = false; // Set to true to display the graph component

  entries: DerivationEntry[] = [];
  index = 0;

  /** Shows the first of `entries`; the others are a click away. Deferred: it is called from
   *  the sem view's reading changes, which can happen while the page is being checked. */
  show(entries: DerivationEntry[]): void {
    setTimeout(() => {
      this.entries = entries;
      this.index = 0;
      this.render();
    }, 0);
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
    this.showGraph = !!entry?.graph;
    this.showEditor = !!entry && !entry.graph;
    if (!entry) return;
    // The view the flags just turned on exists after the next check.
    setTimeout(() => {
      if (entry.graph) {
        this.graphVis?.renderGraph(entry.graph.graphElements);
        this.shown.emit({ kind: 'graph', graph: entry.graph.graphElements });
      } else {
        this.editorVis?.updateContent(entry.text ?? '');
        this.shown.emit(entry.text ?? '');
      }
    }, 0);
  }

}
