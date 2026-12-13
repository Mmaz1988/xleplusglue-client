import { NgTemplateOutlet } from '@angular/common';
import { AfterViewInit, Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, ViewChild } from '@angular/core';
import { Linked, linkKey, Pointer } from '../links';
import { ZoomPaneComponent } from '../zoom-pane/zoom-pane.component';
import { F_FEATURES, FFeatures, FStructure, fStructureOf } from './f-structure';
import { XleSyntax } from './xle-prolog';

/** XLE's f-structures as attribute-value matrices, one per sentence, side by side. Pointing at an
 *  index lights up its structure. */
@Component({
  selector: 'app-f-structure',
  templateUrl: './f-structure.component.html',
  styleUrls: ['./f-structure.component.css'],
  imports: [NgTemplateOutlet, ZoomPaneComponent],
})
export class FStructureComponent implements OnChanges, AfterViewInit {
  @Input() syntax: XleSyntax[] = [];
  @Input() features: FFeatures = 'default';
  @Output() featuresChange = new EventEmitter<FFeatures>();
  @Input() linked: Linked | null = null;
  /** The innermost structure the mouse is on; null when it leaves. */
  @Output() point = new EventEmitter<Pointer | null>();
  @ViewChild(ZoomPaneComponent) pane?: ZoomPaneComponent;

  readonly options = F_FEATURES;
  structures: (FStructure | null)[] = [];
  /** The structure pointed at, as "<sentence>:<index>". */
  lit = '';

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['syntax'] || changes['features']) this.build();
  }

  isLinked(sentence: number, id: string): boolean {
    return !!this.linked?.f.has(linkKey(sentence, id));
  }

  pointAt(event: Event, sentence: number, id: string): void {
    event.stopPropagation();
    this.point.emit({ kind: 'f', sentence, id });
  }

  ngAfterViewInit(): void {
    this.pane?.fitSoon();
  }

  choose(features: FFeatures): void {
    this.features = features;
    this.build();
    this.featuresChange.emit(features);
  }

  private build(): void {
    this.lit = '';
    this.structures = this.syntax.map(syntax => fStructureOf(syntax, this.features));
    this.pane?.fitSoon();
  }
}
