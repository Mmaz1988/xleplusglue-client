import { AfterViewInit, ChangeDetectorRef, Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, ViewChild } from '@angular/core';
import { Linked, linkKey, Pointer } from '../links';
import { textWidth } from '../text-width';
import { ZoomPaneComponent } from '../zoom-pane/zoom-pane.component';
import { CLayout, CText, layoutTree } from './c-layout';
import { XleSyntax } from './xle-prolog';

const FONT = '14px Helvetica, Arial, sans-serif';

/** XLE's c-structures, one per sentence, side by side. A click on a category folds it. */
@Component({
  selector: 'app-c-structure',
  template: `
    <app-zoom-pane>
      @if (toggled.size) {
      <button pane-actions type="button" (click)="reset()" title="Morphemes hidden, everything else shown">Reset folds</button>
      }
      <div class="side-by-side">
        @for (layout of layouts; track $index; let sentence = $index) {
        @if (layout) {
        <svg [attr.width]="layout.width" [attr.height]="layout.height" [style.font]="font">
          @for (edge of layout.edges; track edge.id) {
          <line [attr.x1]="edge.x1" [attr.y1]="edge.y1" [attr.x2]="edge.x2" [attr.y2]="edge.y2"></line>
          }
          @for (triangle of layout.triangles; track triangle.id) {
          <polygon [attr.points]="triangle.points"></polygon>
          }
          @for (text of layout.texts; track text.id) {
          @if (isLinked(sentence, text)) {
          <rect class="link" [attr.x]="text.x - text.width / 2 - 3" [attr.y]="text.y - 14" [attr.width]="text.width + 6" height="19" rx="3"></rect>
          }
          }
          @for (text of layout.texts; track text.id) {
          <text (mouseenter)="point.emit({ kind: 'c', sentence, own: text.own, below: text.below })" (mouseleave)="point.emit(null)"
                [attr.data-own]="ownKeys(sentence, text)"
                text-anchor="middle" [class.word]="text.word" [class.folds]="text.folds" [class.folded]="text.folded"
                [attr.x]="text.x" [attr.y]="text.y" [attr.role]="text.folds ? 'button' : null"
                [attr.tabindex]="text.folds ? 0 : null" [attr.aria-expanded]="text.folds ? !text.folded : null"
                (click)="toggle(sentence, text)" (keydown.enter)="toggle(sentence, text)">@if (text.title) {<title>{{ text.title }}</title>}{{ text.text }}</text>
          }
        </svg>
        }
        }
      </div>
    </app-zoom-pane>`,
  styleUrls: ['./syntax.css'],
  imports: [ZoomPaneComponent],
})
export class CStructureComponent implements OnChanges, AfterViewInit {
  @Input() syntax: XleSyntax[] = [];
  @Input() linked: Linked | null = null;
  /** The node the mouse is on; null when it leaves. */
  @Output() point = new EventEmitter<Pointer | null>();
  @ViewChild(ZoomPaneComponent) pane?: ZoomPaneComponent;

  readonly font = FONT;
  layouts: (CLayout | null)[] = [];
  /** The nodes clicked, as "<sentence>:<node>". */
  toggled = new Set<string>();

  constructor(private changeDetector: ChangeDetectorRef) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['syntax']) this.reset();
  }

  /** The nodes a text stands for, as link keys: where lines between panes start or end. */
  ownKeys(sentence: number, text: CText): string {
    return text.own.map(id => linkKey(sentence, id)).join(' ');
  }

  isLinked(sentence: number, text: CText): boolean {
    return !!this.linked && text.own.some(id => this.linked!.c.has(linkKey(sentence, id)));
  }

  ngAfterViewInit(): void {
    this.pane?.fitSoon();
  }

  toggle(sentence: number, text: CText): void {
    if (!text.folds) return;
    const key = `${sentence}:${text.id}`;
    const before = this.position(sentence, text.id);
    if (!this.toggled.delete(key)) this.toggled.add(key);
    this.layout();
    const after = this.position(sentence, text.id);
    this.changeDetector.detectChanges();
    // The category clicked stays where it was on screen.
    this.pane?.moveBy(before.x - after.x, before.y - after.y);
  }

  reset(): void {
    this.toggled.clear();
    this.layout();
    this.pane?.fitSoon();
  }

  private layout(): void {
    this.layouts = this.syntax.map(({ root }, sentence) => {
      const own = new Set([...this.toggled].filter(key => key.startsWith(`${sentence}:`)).map(key => key.slice(`${sentence}:`.length)));
      return root && layoutTree(root, own, text => textWidth(text, FONT));
    });
  }

  private position(sentence: number, id: string): { x: number; y: number } {
    const text = this.layouts[sentence]!.texts.find(item => item.id === id)!;
    return { x: text.x + this.layouts.slice(0, sentence).reduce((sum, layout) => sum + (layout?.width ?? 0), 0), y: text.y };
  }
}
