import { AfterViewInit, Component, Input, OnChanges, ViewChild } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { ZoomPaneComponent } from './zoom-pane/zoom-pane.component';

/** A (PC)DRS as GSWB drew it, or its text. */
@Component({
  selector: 'app-drs',
  template: `
    <app-zoom-pane>
      @if (svg) {
      <div class="drawing" [innerHTML]="svg"></div>
      } @else {
      <pre>{{ semantics }}</pre>
      }
    </app-zoom-pane>`,
  styles: [`
    :host { display: block; }
    .drawing, pre { margin: 0; padding: 12px; }
    .drawing ::ng-deep svg { display: block; }
  `],
  imports: [ZoomPaneComponent],
})
export class DrsComponent implements OnChanges, AfterViewInit {
  @Input() semantics = '';
  @ViewChild(ZoomPaneComponent) pane?: ZoomPaneComponent;

  svg: SafeHtml | null = null;

  constructor(private sanitizer: DomSanitizer) {}

  ngOnChanges(): void {
    // Our own GSWB's drawing, as in the semantics view.
    this.svg = /^\s*(<\?xml[^>]*>\s*)?<svg\b/.test(this.semantics) ? this.sanitizer.bypassSecurityTrustHtml(this.semantics) : null;
    this.pane?.fitSoon();
  }

  ngAfterViewInit(): void {
    this.pane?.fitSoon();
  }
}
