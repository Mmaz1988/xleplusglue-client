import { Component, ViewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ZoomPaneComponent } from './zoom-pane.component';

@Component({
  template: '<div style="width: 200px; --zoom-pane-height: 100px"><app-zoom-pane><div class="large" style="width: 380px; height: 100px"><i role="button">fold</i></div></app-zoom-pane></div>',
  imports: [ZoomPaneComponent],
})
class HostComponent { @ViewChild(ZoomPaneComponent) pane!: ZoomPaneComponent; }

describe('ZoomPaneComponent', () => {
  it('zooms with the wheel and shows everything again on a double click, but not on one that folds', () => {
    const fixture = TestBed.createComponent(HostComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const find = (selector: string) => fixture.nativeElement.querySelector(selector) as HTMLElement;
    fixture.componentInstance.pane.fit();
    const fitted = find('.content').style.transform;
    expect(fitted).toContain('scale(0.4');

    find('.viewport').dispatchEvent(new WheelEvent('wheel', { deltaY: -300, cancelable: true }));
    const zoomed = find('.content').style.transform;
    expect(zoomed).not.toBe(fitted);
    find('[role=button]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(find('.content').style.transform).toBe(zoomed);
    find('.large').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(find('.content').style.transform).toBe(fitted);
  });
});
