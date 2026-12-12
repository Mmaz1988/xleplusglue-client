import { AfterViewInit, ChangeDetectorRef, Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, ViewChild } from '@angular/core';
import { GswbProofNode } from '../../models/models';
import { ZoomPaneComponent } from '../zoom-pane/zoom-pane.component';
import { layoutProof, ND_STYLES, NdLayout, NdLine, NdStyle } from './nd-layout';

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

  @ViewChild(ZoomPaneComponent) pane?: ZoomPaneComponent;

  readonly font = FONT;
  readonly styles = ND_STYLES;
  layouts: NdLayout[] = [];
  private folded: Set<string>[] = [];
  private static context: CanvasRenderingContext2D | null = null;

  constructor(private changeDetector: ChangeDetectorRef) {}

  get anyFolded(): boolean {
    return this.folded.some(paths => paths.size > 0);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['proofs']) this.folded = this.proofs.map(() => new Set<string>());
    this.layout();
    this.pane?.fitSoon();
  }

  ngAfterViewInit(): void {
    this.pane?.fitSoon();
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
    this.layouts = this.proofs.map((proof, i) => layoutProof(proof, this.ndStyle, this.folded[i], text => NdProofComponent.width(text)));
  }

  /** Where a step's conclusion is in the content: below the proofs before it. */
  private anchor(proof: number, path: string): { x: number; y: number } {
    const text = this.layouts[proof].texts.find(item => item.path === path)!;
    const above = this.layouts.slice(0, proof).reduce((sum, layout) => sum + layout.height, 0);
    return { x: text.x + text.width / 2, y: above + text.y };
  }

  private static width(text: string): number {
    this.context ??= document.createElement('canvas').getContext('2d');
    if (!this.context) return text.length * 8;
    this.context.font = FONT;
    return this.context.measureText(text).width;
  }
}
