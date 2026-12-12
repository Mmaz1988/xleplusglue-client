import { AfterViewInit, Component, Input, OnChanges, ViewChild } from '@angular/core';
import { textWidth } from '../text-width';
import { ZoomPaneComponent } from '../zoom-pane/zoom-pane.component';
import { ArcLayout, Dependencies, layoutArcs } from './dependencies';

const FONT = '14px Helvetica, Arial, sans-serif';

/** UD parses as arc diagrams, one sentence below the other. */
@Component({
  selector: 'app-dependencies',
  template: `
    <app-zoom-pane>
      @for (layout of layouts; track $index) {
      <svg [attr.width]="layout.width" [attr.height]="layout.height" [style.font]="font">
        @for (arc of layout.arcs; track arc.id) {
        <g class="arc"><title>{{ arc.title }}</title>
          <path [attr.d]="arc.path"></path>
          <path class="arrow" [attr.d]="arc.arrow"></path>
          <text text-anchor="middle" [attr.x]="arc.labelX" [attr.y]="arc.labelY">{{ arc.label }}</text>
        </g>
        }
        @for (word of layout.words; track word.id) {
        <text text-anchor="middle" class="word" [attr.x]="word.x" [attr.y]="layout.wordY">{{ word.text }}</text>
        <text text-anchor="middle" class="pos" [attr.x]="word.x" [attr.y]="layout.wordY + 18">{{ word.pos }}</text>
        }
      </svg>
      }
    </app-zoom-pane>`,
  styleUrls: ['./syntax.css'],
  imports: [ZoomPaneComponent],
})
export class DependenciesComponent implements OnChanges, AfterViewInit {
  @Input() sentences: Dependencies[] = [];
  @ViewChild(ZoomPaneComponent) pane?: ZoomPaneComponent;

  readonly font = FONT;
  layouts: ArcLayout[] = [];

  ngOnChanges(): void {
    this.layouts = this.sentences.map(sentence => layoutArcs(sentence, text => textWidth(text, FONT)));
    this.pane?.fitSoon();
  }

  ngAfterViewInit(): void {
    this.pane?.fitSoon();
  }
}
