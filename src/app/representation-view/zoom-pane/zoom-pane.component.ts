import { AfterViewInit, Component, ElementRef, NgZone, OnDestroy, ViewChild } from '@angular/core';

const MIN_SCALE = 0.02;
const MAX_SCALE = 8;
/** A press that moves less than this is a click. */
const DRAG_THRESHOLD = 4;

/** A window onto larger content (HTML or SVG): the wheel zooms at the pointer, dragging pans.
 *  Buttons of the content go into the toolbar with the attribute `pane-actions`. */
@Component({
  selector: 'app-zoom-pane',
  templateUrl: './zoom-pane.component.html',
  styleUrls: ['./zoom-pane.component.css'],
})
export class ZoomPaneComponent implements AfterViewInit, OnDestroy {
  @ViewChild('frame') private frame!: ElementRef<HTMLElement>;
  @ViewChild('viewport') private viewport!: ElementRef<HTMLElement>;
  @ViewChild('content') private content!: ElementRef<HTMLElement>;

  enlarged = false;

  private scale = 1;
  private x = 0;
  private y = 0;
  /** Set once the user zooms or pans: a resize then leaves the view alone. */
  private moved = false;
  private drag: { x: number; y: number; startX: number; startY: number; active: boolean } | null = null;
  private resizes?: ResizeObserver;
  private pendingFit?: number;
  private readonly listening = new AbortController();

  constructor(private zone: NgZone) {}

  ngAfterViewInit(): void {
    const viewport = this.viewport.nativeElement;
    const signal = this.listening.signal;
    // Outside Angular: moving the view changes nothing Angular draws.
    this.zone.runOutsideAngular(() => {
      viewport.addEventListener('wheel', event => this.onWheel(event), { passive: false, signal });
      viewport.addEventListener('pointerdown', event => this.onDown(event), { signal });
      viewport.addEventListener('pointermove', event => this.onMove(event), { signal });
      viewport.addEventListener('pointerup', () => this.endDrag(), { signal });
      viewport.addEventListener('pointercancel', () => this.endDrag(), { signal });
      if (typeof ResizeObserver !== 'undefined') {
        this.resizes = new ResizeObserver(() => { if (!this.moved) this.fit(); });
        this.resizes.observe(viewport);
      }
    });
  }

  ngOnDestroy(): void {
    this.listening.abort();
    this.resizes?.disconnect();
    if (this.pendingFit !== undefined) cancelAnimationFrame(this.pendingFit);
  }

  /** Fits once the content just changed is laid out. */
  fitSoon(): void {
    if (this.pendingFit !== undefined) cancelAnimationFrame(this.pendingFit);
    this.zone.runOutsideAngular(() => {
      this.pendingFit = requestAnimationFrame(() => {
        this.pendingFit = undefined;
        this.fit();
      });
    });
  }

  /** The whole content, centred; never larger than 100 %. */
  fit(): void {
    const { width, height } = this.size();
    const view = this.viewport?.nativeElement;
    if (!view?.clientWidth || !width || !height) return;
    this.center(Math.min(view.clientWidth / (width + 20), view.clientHeight / (height + 20), 1));
    this.moved = false;
  }

  /** 100 %, keeping the middle of the view in place. */
  actualSize(): void {
    this.zoomAt(1 / this.scale, this.viewport.nativeElement.clientWidth / 2, this.viewport.nativeElement.clientHeight / 2);
  }

  zoomBy(factor: number): void {
    this.zoomAt(factor, this.viewport.nativeElement.clientWidth / 2, this.viewport.nativeElement.clientHeight / 2);
  }

  /** Moves the content by a distance measured in its own units. */
  moveBy(dx: number, dy: number): void {
    this.x += dx * this.scale;
    this.y += dy * this.scale;
    this.moved = true;
    this.apply();
  }

  /** Fills the window, or goes back. As a popover it lies above dialogs and their transforms. */
  toggleEnlarged(): void {
    const frame = this.frame.nativeElement;
    this.enlarged = !this.enlarged;
    if (this.enlarged) {
      frame.setAttribute('popover', 'manual');
      frame.showPopover?.();
    } else {
      frame.hidePopover?.();
      frame.removeAttribute('popover');
    }
    this.fitSoon();
  }

  private center(scale: number): void {
    const { width, height } = this.size();
    const view = this.viewport.nativeElement;
    this.scale = this.clamp(scale);
    this.x = (view.clientWidth - width * this.scale) / 2;
    this.y = (view.clientHeight - height * this.scale) / 2;
    this.apply();
  }

  private zoomAt(factor: number, atX: number, atY: number): void {
    const scale = this.clamp(this.scale * factor);
    const applied = scale / this.scale;
    this.x = atX - (atX - this.x) * applied;
    this.y = atY - (atY - this.y) * applied;
    this.scale = scale;
    this.moved = true;
    this.apply();
  }

  private clamp(scale: number): number {
    return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
  }

  private size(): { width: number; height: number } {
    const content = this.content?.nativeElement;
    return { width: content?.offsetWidth ?? 0, height: content?.offsetHeight ?? 0 };
  }

  private apply(): void {
    this.content.nativeElement.style.transform = `translate(${this.x}px, ${this.y}px) scale(${this.scale})`;
  }

  private onWheel(event: WheelEvent): void {
    event.preventDefault();
    const box = this.viewport.nativeElement.getBoundingClientRect();
    const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 16 : event.deltaY;
    this.zoomAt(Math.exp(-pixels * 0.002), event.clientX - box.left, event.clientY - box.top);
  }

  private onDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    this.drag = { x: event.clientX, y: event.clientY, startX: this.x, startY: this.y, active: false };
  }

  private onMove(event: PointerEvent): void {
    if (!this.drag) return;
    const dx = event.clientX - this.drag.x;
    const dy = event.clientY - this.drag.y;
    if (!this.drag.active) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      this.drag.active = true;
      // From here on the pane gets the events, so the click that ends the drag hits nothing in it.
      this.viewport.nativeElement.setPointerCapture?.(event.pointerId);
    }
    this.x = this.drag.startX + dx;
    this.y = this.drag.startY + dy;
    this.moved = true;
    this.apply();
  }

  private endDrag(): void {
    this.drag = null;
  }
}
