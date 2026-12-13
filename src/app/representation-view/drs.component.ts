import { AfterViewChecked, AfterViewInit, Component, ElementRef, EventEmitter, Input, OnChanges, Output, SimpleChanges, ViewChild } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { Linked, Pointer } from './links';
import { ZoomPaneComponent } from './zoom-pane/zoom-pane.component';

/** A (PC)DRS as GSWB drew it, or its text. LFGxDRT marks each referent and condition with the
 *  source index of the meaning constructor it came from (`data-src`): those link to the syntax. */
@Component({
  selector: 'app-drs',
  template: `
    <app-zoom-pane>
      @if (svg) {
      <div class="drawing" #drawing [innerHTML]="svg" (mouseover)="pointAt($event)" (mouseleave)="point.emit(null)"></div>
      } @else {
      <pre>{{ semantics }}</pre>
      }
    </app-zoom-pane>`,
  styles: [`
    :host { display: block; }
    .drawing, pre { margin: 0; padding: 12px; }
    .drawing ::ng-deep svg { display: block; }
    /* What the mouse is on elsewhere links to: a highlighter stroke behind the text. */
    .drawing ::ng-deep .linked > text, .drawing ::ng-deep tspan.linked {
      stroke: rgba(255, 176, 0, 0.55); stroke-width: 7px; stroke-linejoin: round; paint-order: stroke; }
    .drawing ::ng-deep [data-src] { cursor: default; }
  `],
  imports: [ZoomPaneComponent],
})
export class DrsComponent implements OnChanges, AfterViewInit, AfterViewChecked {
  @Input() semantics = '';
  @Input() linked: Linked | null = null;
  /** The referent or condition the mouse is on, by source index; null when it leaves. */
  @Output() point = new EventEmitter<Pointer | null>();
  @ViewChild(ZoomPaneComponent) pane?: ZoomPaneComponent;
  @ViewChild('drawing') private drawing?: ElementRef<HTMLElement>;

  svg: SafeHtml | null = null;
  /** What the drawing shows lit: set after each render, as the drawing is new HTML. */
  private marked: { linked: Linked | null; drawing: Element | null } = { linked: null, drawing: null };

  constructor(private sanitizer: DomSanitizer) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['semantics']) return;
    // Our own GSWB's drawing, as in the semantics view.
    this.svg = /^\s*(<\?xml[^>]*>\s*)?<svg\b/.test(this.semantics) ? this.sanitizer.bypassSecurityTrustHtml(this.semantics) : null;
    this.pane?.fitSoon();
  }

  ngAfterViewInit(): void {
    this.pane?.fitSoon();
  }

  ngAfterViewChecked(): void {
    const drawing = this.drawing?.nativeElement.firstElementChild ?? null;
    if (this.marked.linked === this.linked && this.marked.drawing === drawing) return;
    this.marked = { linked: this.linked, drawing };
    this.drawing?.nativeElement.querySelectorAll<SVGElement>('[data-src]').forEach(element =>
      element.classList.toggle('linked', !!this.linked?.sources.has(Number(element.dataset['src']))));
  }

  pointAt(event: Event): void {
    const source = (event.target as Element).closest?.('[data-src]')?.getAttribute('data-src');
    this.point.emit(source ? { kind: 'source', sources: [Number(source)] } : null);
  }
}
