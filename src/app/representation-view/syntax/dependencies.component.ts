import { AfterViewInit, Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, ViewChild } from '@angular/core';
import { Linked, linkKey, Pointer } from '../links';
import { textWidth } from '../text-width';
import { ZoomPaneComponent } from '../zoom-pane/zoom-pane.component';
import { ArcLayout, Dependencies, layoutArcs } from './dependencies';

const FONT = '14px Helvetica, Arial, sans-serif';

/** UD parses as arc diagrams, one sentence below the other. */
@Component({
  selector: 'app-dependencies',
  template: `
    <app-zoom-pane>
      @for (layout of layouts; track $index; let sentence = $index) {
      <svg [attr.width]="layout.width" [attr.height]="layout.height" [style.font]="font">
        @for (arc of layout.arcs; track arc.id) {
        <g class="arc"><title>{{ arc.title }}</title>
          <path [attr.d]="arc.path"></path>
          <path class="arrow" [attr.d]="arc.arrow"></path>
          <text text-anchor="middle" [attr.x]="arc.labelX" [attr.y]="arc.labelY">{{ arc.label }}</text>
        </g>
        }
        @for (word of layout.words; track word.id) {
        @if (linked?.words?.has(key(sentence, word.id))) {
        <rect class="link" [attr.x]="word.x - word.width / 2 - 3" [attr.y]="layout.wordY - 15" [attr.width]="word.width + 6" height="20" rx="3"></rect>
        }
        <text text-anchor="middle" class="word" [attr.x]="word.x" [attr.y]="layout.wordY" [attr.data-word]="key(sentence, word.id)"
              (mouseenter)="point.emit({ kind: 'word', sentence, id: word.id })" (mouseleave)="point.emit(null)">{{ word.text }}</text>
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
  @Input() linked: Linked | null = null;
  /** The word the mouse is on; null when it leaves. */
  @Output() point = new EventEmitter<Pointer | null>();
  @ViewChild(ZoomPaneComponent) pane?: ZoomPaneComponent;

  readonly font = FONT;
  readonly key = linkKey;
  layouts: ArcLayout[] = [];

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['sentences']) return;
    this.layouts = this.sentences.map(sentence => layoutArcs(sentence, text => textWidth(text, FONT)));
    this.pane?.fitSoon();
  }

  ngAfterViewInit(): void {
    this.pane?.fitSoon();
  }
}
