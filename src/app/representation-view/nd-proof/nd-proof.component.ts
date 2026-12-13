import { AfterViewInit, ChangeDetectorRef, Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, ViewChild } from '@angular/core';
import { GswbProofNode } from '../../models/models';
import { Linked, Pointer } from '../links';
import { textWidth } from '../text-width';
import { ZoomPaneComponent } from '../zoom-pane/zoom-pane.component';
import { layoutProof, ND_STYLES, NdLayout, NdLine, NdStyle, NdText } from './nd-layout';

const FONT = '13px Menlo, Consolas, "DejaVu Sans Mono", monospace';

/** Natural-deduction proofs, zoomable; a click on an inference line folds what is above it. */
@Component({
  selector: 'app-nd-proof',
  templateUrl: './nd-proof.component.html',
  styleUrls: ['./nd-proof.component.css'],
  imports: [ZoomPaneComponent],
})
export class NdProofComponent implements OnChanges, AfterViewInit {
  /** One proof, or the partial proofs of a set without a reading, drawn below each other. */
  @Input() proofs: GswbProofNode[] = [];
  @Input() ndStyle: NdStyle = 'full';
  @Output() ndStyleChange = new EventEmitter<NdStyle>();
  /** What lights up: leaves by source index. */
  @Input() linked: Linked | null = null;
  /** The step the mouse is on, by the source indices it uses; null when it leaves. */
  @Output() point = new EventEmitter<Pointer | null>();

  @ViewChild(ZoomPaneComponent) pane?: ZoomPaneComponent;

  readonly font = FONT;
  readonly styles = ND_STYLES;
  layouts: NdLayout[] = [];
  private folded: Set<string>[] = [];

  constructor(private changeDetector: ChangeDetectorRef) {}

  get anyFolded(): boolean {
    return this.folded.some(paths => paths.size > 0);
  }

  ngOnChanges(changes: SimpleChanges): void {
    // Only new content is laid out and fitted again: what lights up changes with every move of
    // the mouse, and refitting then would undo the user's panning and zooming.
    if (!changes['proofs'] && !changes['ndStyle']) return;
    if (changes['proofs']) this.folded = this.proofs.map(() => new Set<string>());
    this.layout();
    this.pane?.fitSoon();
  }

  ngAfterViewInit(): void {
    this.pane?.fitSoon();
  }

  isLinked(text: NdText): boolean {
    return text.source !== null && !!this.linked?.sources.has(text.source);
  }

  toggle(proof: number, line: NdLine): void {
    const paths = this.folded[proof];
    if (!paths.delete(line.path)) paths.add(line.path);
    const before = this.anchor(proof, line.path);
    this.layout();
    const after = this.anchor(proof, line.path);
    this.changeDetector.detectChanges();
    // The step clicked stays where it was on screen.
    this.pane?.moveBy(before.x - after.x, before.y - after.y);
  }

  chooseStyle(style: NdStyle): void {
    this.ndStyle = style;
    this.layout();
    this.pane?.fitSoon();
    this.ndStyleChange.emit(style);
  }

  unfoldAll(): void {
    this.folded.forEach(paths => paths.clear());
    this.layout();
    this.pane?.fitSoon();
  }

  private layout(): void {
    this.layouts = this.proofs.map((proof, i) => layoutProof(proof, this.ndStyle, this.folded[i], text => textWidth(text, FONT)));
  }

  /** Where a step's conclusion is in the content: below the proofs before it. */
  private anchor(proof: number, path: string): { x: number; y: number } {
    const text = this.layouts[proof].texts.find(item => item.path === path)!;
    const above = this.layouts.slice(0, proof).reduce((sum, layout) => sum + layout.height, 0);
    return { x: text.x + text.width / 2, y: above + text.y };
  }
}
