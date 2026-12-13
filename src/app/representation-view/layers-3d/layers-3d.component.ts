import { NgTemplateOutlet } from '@angular/common';
import {
  AfterViewInit, Component, ElementRef, Input, NgZone, OnChanges, OnDestroy, SimpleChanges, TemplateRef, ViewChild,
} from '@angular/core';
import { Linked, Links } from '../links';

/** Which lines join the layers: none, from what the mouse is on to what it links to, or a whole
 *  projection: every node's φ, every word's meanings. */
export type Lines = 'none' | 'pointing' | 'phi' | 'words';

const LINES: ReadonlyArray<{ value: Lines; label: string }> = [
  { value: 'pointing', label: 'Lines: when pointing' },
  { value: 'phi', label: 'Lines: φ (c → f)' },
  { value: 'words', label: 'Lines: words → meanings' },
  { value: 'none', label: 'No lines' },
];

/** What a line can start or end at; see the panes' data attributes. */
const LINKABLE = '[data-own], [data-f], [data-word], [data-source], [data-src]';

/** Rotation in degrees; spread: how far apart the layers are, in layer widths. */
const VIEW = { rotateX: -12, rotateY: -24, zoom: 1, spread: 70, panX: 0, panY: 0 };
const LAYER_WIDTH = 480;

/**
 * The panes as layers in space (experimental): CSS 3D transforms, so each layer stays the live
 * drawing it is in the grid. Drag rotates, the wheel zooms, double click resets, a click on a
 * layer's title brings it to the front. Lines between the layers are an SVG drawn over the
 * scene from where the browser shows each element. Everything 3D is in this folder: without it
 * the view has its single pane and its grid.
 */
@Component({
  selector: 'app-layers-3d',
  template: `
    <div class="controls">
      <label>Spread <input type="range" min="10" max="120" [value]="spread" (input)="setSpread($any($event.target).value)"></label>
      <select aria-label="Lines between the layers" (change)="setLines($any($event.target).value)">
        @for (option of lineOptions; track option.value) {
        <option [value]="option.value" [selected]="option.value === lines">{{ option.label }}</option>
        }
      </select>
      <button type="button" (click)="reset()" title="Also: double click">Reset view</button>
    </div>
    <div class="stage" #stage title="Drag to rotate, wheel to zoom, double click to reset; a click on a title brings its layer to the front">
      <div class="scene" #scene>
        @for (kind of order; track kind) {
        <section class="layer" [attr.aria-label]="labels[kind]">
          <h4 (click)="toFront(kind)" title="Bring to the front">{{ labels[kind] }}</h4>
          <ng-container [ngTemplateOutlet]="drawing" [ngTemplateOutletContext]="{ $implicit: kind }"></ng-container>
        </section>
        }
      </div>
      <svg class="lines" #lineLayer></svg>
    </div>`,
  styles: [`
    :host { display: block; }
    .controls { display: flex; align-items: center; gap: 12px; margin-bottom: 6px; font-size: 0.85rem; color: #243247; }
    .controls input { vertical-align: middle; }
    .controls button { margin: 0; border-radius: 0; border: 1px solid var(--box-border-color, #00a9e0); background: #fff; color: #243247; padding: 2px 10px; cursor: pointer; }
    .stage { position: relative; height: var(--layers-height, 560px); overflow: hidden; perspective: 1800px; background: #f6f8fb; border: 1px dashed #8ccfe6; cursor: grab; user-select: none; }
    .stage.dragging { cursor: grabbing; }
    .scene { position: absolute; left: 50%; top: 50%; width: 0; height: 0; transform-style: preserve-3d; }
    .layer { position: absolute; left: -240px; top: -190px; width: 480px; /* LAYER_WIDTH */ box-sizing: border-box; padding: 4px 6px 6px;
      background: rgba(255, 255, 255, 0.62); border: 1px solid #9fb3c8; box-shadow: 0 2px 12px rgba(36, 50, 71, 0.12);
      --zoom-pane-controls: none; --zoom-pane-border: 0; --zoom-pane-height: 340px; --zoom-pane-background: transparent; }
    /* See through to the layers behind: GSWB's drawing brings its own white page. */
    .layer ::ng-deep app-drs svg > rect:first-child { fill: transparent; }
    h4 { margin: 0 0 2px; color: #243247; font-size: 0.9rem; cursor: pointer; }
    h4:hover { text-decoration: underline; }
    .lines { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; }
    .lines ::ng-deep line { stroke-linecap: round; }
    .lines ::ng-deep .pointing { stroke: #e08a00; stroke-width: 1.6; opacity: 0.9; }
    .lines ::ng-deep .phi { stroke: #0077a3; stroke-width: 1; opacity: 0.45; }
    .lines ::ng-deep .words { stroke: #e08a00; stroke-width: 1; opacity: 0.45; }
    .lines ::ng-deep circle { fill: #e08a00; opacity: 0.9; }
  `],
  imports: [NgTemplateOutlet],
})
export class Layers3dComponent<Kind extends string> implements OnChanges, AfterViewInit, OnDestroy {
  /** The panes, back to front as the user left them. */
  @Input() kinds: Kind[] = [];
  @Input() labels: Record<string, string> = {};
  /** Draws a pane; the representation view's own template, so the panes link as in the grid. */
  @Input() drawing!: TemplateRef<{ $implicit: Kind }>;
  @Input() linked: Linked | null = null;
  @Input() links: Links | null = null;

  @ViewChild('stage') private stage!: ElementRef<HTMLElement>;
  @ViewChild('scene') private scene!: ElementRef<HTMLElement>;
  @ViewChild('lineLayer') private lineLayer!: ElementRef<SVGSVGElement>;

  readonly lineOptions = LINES;
  lines: Lines = 'pointing';
  spread = VIEW.spread;
  order: Kind[] = [];
  private view = { ...VIEW };
  /** Layers brought to the front, the last frontmost. */
  private raised: Kind[] = [];
  /** The element the mouse is on, if lines can start there. */
  private pointed: Element | null = null;
  private frame = 0;
  private observer?: MutationObserver;
  private readonly unlisten: (() => void)[] = [];

  constructor(private zone: NgZone) {}

  ngOnChanges(changes: SimpleChanges = {}): void {
    const before = this.order.join();
    this.order = [
      ...this.kinds.filter(kind => !this.raised.includes(kind)),
      ...this.raised.filter(kind => this.kinds.includes(kind)),
    ];
    // Other layers: placed and fitted once they are drawn.
    if (changes['kinds'] && this.scene && [...this.order].sort().join() !== before.split(',').sort().join()) {
      setTimeout(() => this.fit());
    }
    this.redraw();
  }

  ngAfterViewInit(): void {
    // Rotating and zooming touch nothing Angular draws: outside the zone, no change detection.
    this.zone.runOutsideAngular(() => {
      const stage = this.stage.nativeElement;
      // Fits again when the stage changes size (full window).
      const resized = new ResizeObserver(() => this.fit());
      resized.observe(stage);
      this.unlisten.push(() => resized.disconnect());
      const on = <K extends keyof HTMLElementEventMap>(target: HTMLElement | Window, type: K,
        handler: (event: HTMLElementEventMap[K]) => void, options: AddEventListenerOptions = {}) => {
        target.addEventListener(type, handler as EventListener, options);
        this.unlisten.push(() => target.removeEventListener(type, handler as EventListener, options));
      };
      let drag: { x: number; y: number; rotateX: number; rotateY: number; moved: boolean } | null = null;
      let swallowClick = false;
      // Capture: the panes' own zooming and panning do not apply in space.
      on(stage, 'pointerdown', event => {
        if (event.button !== 0 || (event.target as Element).closest('h4')) return;
        event.stopPropagation();
        drag = { x: event.clientX, y: event.clientY, rotateX: this.view.rotateX, rotateY: this.view.rotateY, moved: false };
      }, { capture: true });
      on(window, 'pointermove', event => {
        if (!drag) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 4) return;
        drag.moved = true;
        stage.classList.add('dragging');
        this.view.rotateY = drag.rotateY + dx * 0.3;
        this.view.rotateX = Math.max(-80, Math.min(80, drag.rotateX - dy * 0.3));
        this.apply();
      });
      on(window, 'pointerup', () => {
        swallowClick = !!drag?.moved;
        drag = null;
        stage.classList.remove('dragging');
      });
      // A drag that ends on a category must not fold it.
      on(stage, 'click', event => {
        if (swallowClick) {
          event.stopPropagation();
          event.preventDefault();
        }
        swallowClick = false;
      }, { capture: true });
      on(stage, 'wheel', event => {
        event.preventDefault();
        event.stopPropagation();
        this.view.zoom = Math.max(0.25, Math.min(3, this.view.zoom * Math.exp(-event.deltaY * 0.0015)));
        this.apply();
      }, { capture: true, passive: false });
      on(stage, 'dblclick', event => {
        event.stopPropagation();
        this.reset();
      }, { capture: true });
      on(stage, 'mouseover', event => {
        this.pointed = (event.target as Element).closest?.(LINKABLE) ?? null;
      });
      on(stage, 'mouseleave', () => {
        this.pointed = null;
        this.redraw();
      });
      // Panes fit and fold on their own: lines follow whatever moves.
      this.observer = new MutationObserver(() => this.redraw());
      this.observer.observe(this.scene.nativeElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'transform', 'class'] });
      on(window, 'resize', () => this.redraw());
    });
    this.fit();
  }

  ngOnDestroy(): void {
    this.unlisten.forEach(stop => stop());
    this.observer?.disconnect();
    cancelAnimationFrame(this.frame);
  }

  toFront(kind: Kind): void {
    this.raised = [...this.raised.filter(other => other !== kind), kind];
    this.ngOnChanges();
    // The new order is drawn first.
    setTimeout(() => this.apply());
  }

  setSpread(value: string): void {
    this.spread = this.view.spread = Number(value);
    this.apply();
  }

  setLines(lines: Lines): void {
    this.lines = lines;
    this.redraw();
  }

  reset(): void {
    this.view = { ...VIEW };
    this.spread = VIEW.spread;
    this.fit();
  }

  /** Zoom and pan so that all layers show, as large as the stage allows. */
  private fit(): void {
    if (!this.scene) return;
    Object.assign(this.view, { zoom: 1, panX: 0, panY: 0 });
    this.apply();
    const stage = this.stage.nativeElement.getBoundingClientRect();
    const boxes = (Array.from(this.scene.nativeElement.children) as HTMLElement[]).map(layer => layer.getBoundingClientRect());
    if (!boxes.length || !stage.width) return;
    const left = Math.min(...boxes.map(box => box.left));
    const right = Math.max(...boxes.map(box => box.right));
    const top = Math.min(...boxes.map(box => box.top));
    const bottom = Math.max(...boxes.map(box => box.bottom));
    const zoom = Math.min(1.4, 0.94 * Math.min(stage.width / (right - left), stage.height / (bottom - top)));
    Object.assign(this.view, {
      zoom,
      panX: (stage.left + stage.width / 2 - (left + right) / 2) * zoom,
      panY: (stage.top + stage.height / 2 - (top + bottom) / 2) * zoom,
    });
    this.apply();
  }

  /** Places the scene and its layers: back to front along the depth, each to the right of and
   *  a little below the one behind, so every layer shows. */
  private apply(): void {
    if (!this.scene) return;
    const { rotateX, rotateY, zoom, spread, panX, panY } = this.view;
    this.scene.nativeElement.style.transform =
      `translate(${panX}px, ${panY}px) scale(${zoom}) rotateX(${rotateX}deg) rotateY(${rotateY}deg)`;
    const layers = Array.from(this.scene.nativeElement.children) as HTMLElement[];
    const middle = (layers.length - 1) / 2;
    const step = LAYER_WIDTH * spread / 100;
    layers.forEach((layer, index) => {
      layer.style.transform = `translate3d(${(index - middle) * step}px, ${(index - middle) * step * 0.12}px, ${(index - middle) * step * 0.7}px)`;
    });
    this.redraw();
  }

  /** Lines on the next frame, once the browser has placed everything. */
  private redraw(): void {
    if (this.frame) return;
    this.zone.runOutsideAngular(() => {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.drawLines();
      });
    });
  }

  private drawLines(): void {
    if (!this.lineLayer) return;
    const stage = this.stage.nativeElement.getBoundingClientRect();
    // An f-structure at its opening bracket, as φ arrows are drawn: nested ones share a middle.
    const at = (element: Element) => {
      const box = element.getBoundingClientRect();
      return element.hasAttribute('data-f')
        ? { x: box.x + 2 - stage.x, y: box.y + Math.min(10, box.height / 2) - stage.y }
        : { x: box.x + box.width / 2 - stage.x, y: box.y + box.height / 2 - stage.y };
    };
    const pairs = new Map<string, { from: Element; to: Element; kind: string }>();
    const ids = new Map<Element, number>();
    const idOf = (element: Element): number => {
      if (!ids.has(element)) ids.set(element, ids.size);
      return ids.get(element)!;
    };
    // One line per pair of elements, none within a layer.
    const join = (from: Element, to: Element, kind: string) => {
      if (from.closest('.layer') === to.closest('.layer')) return;
      const key = `${idOf(from)}-${idOf(to)}`;
      if (!pairs.has(key)) pairs.set(key, { from, to, kind });
    };

    const scene = this.scene.nativeElement;
    if (this.lines === 'pointing' && this.pointed && this.linked && scene.contains(this.pointed)) {
      for (const target of linkedElements(scene, this.linked)) join(this.pointed, target, 'pointing');
    } else if ((this.lines === 'phi' || this.lines === 'words') && this.links) {
      for (const projection of this.links.projections()) {
        if (projection.kind === 'phi' && this.lines === 'phi') {
          const targets = scene.querySelectorAll(`[data-f="${projection.to}"]`);
          for (const from of withKeys(scene, projection.from)) targets.forEach(to => join(from, to, 'phi'));
        } else if (projection.kind === 'source' && this.lines === 'words') {
          const targets = scene.querySelectorAll(`[data-source="${projection.to}"], [data-src="${projection.to}"]`);
          for (const from of withKeys(scene, projection.from)) targets.forEach(to => join(from, to, 'words'));
        }
      }
    }

    const svg: string[] = [];
    for (const { from, to, kind } of pairs.values()) {
      const a = at(from);
      const b = at(to);
      svg.push(`<line class="${kind}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`);
      if (kind === 'pointing') svg.push(`<circle cx="${a.x}" cy="${a.y}" r="2.5"/><circle cx="${b.x}" cy="${b.y}" r="2.5"/>`);
    }
    this.lineLayer.nativeElement.innerHTML = svg.join('');
  }
}

/** The elements of the panes that `linked` lights up. */
function linkedElements(root: Element, linked: Linked): Element[] {
  const has = (element: Element, attribute: string, keys: ReadonlySet<string>) =>
    (element.getAttribute(attribute) ?? '').split(' ').some(key => keys.has(key));
  return [
    ...Array.from(root.querySelectorAll('[data-own]')).filter(element => has(element, 'data-own', linked.c)),
    ...Array.from(root.querySelectorAll('[data-f]')).filter(element => has(element, 'data-f', linked.f)),
    ...Array.from(root.querySelectorAll('[data-word]')).filter(element => has(element, 'data-word', linked.words)),
    ...Array.from(root.querySelectorAll('[data-source], [data-src]')).filter(element =>
      linked.sources.has(Number(element.getAttribute('data-source') ?? element.getAttribute('data-src')))),
  ];
}

/** The c-structure texts and words standing for any of these link keys. */
function withKeys(root: Element, keys: string[]): Element[] {
  const wanted = new Set(keys);
  return Array.from(root.querySelectorAll('[data-own], [data-word]')).filter(element =>
    (element.getAttribute('data-own') ?? element.getAttribute('data-word') ?? '').split(' ').some(key => wanted.has(key)));
}
