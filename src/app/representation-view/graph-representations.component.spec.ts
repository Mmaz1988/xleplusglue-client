import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { GraphRepresentationsComponent } from './graph-representations.component';
import { NO_REPRESENTATIONS, Representations } from './representations';

@Component({
  template: '<app-graph-representations [representations]="representations"><p class="graph">graph</p></app-graph-representations>',
  imports: [GraphRepresentationsComponent],
})
class HostComponent { representations: Representations | null = null; }

describe('GraphRepresentationsComponent', () => {
  it('switches from the graph without removing it, and has no switch without representations', async () => {
    const fixture = TestBed.createComponent(HostComponent);
    const find = (selector: string) => fixture.nativeElement.querySelector(selector) as HTMLElement | null;
    fixture.detectChanges();
    expect(find('.view-choice')).toBeNull();
    expect(find('.graph')).not.toBeNull();

    fixture.componentInstance.representations = NO_REPRESENTATIONS;
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    (find('.view-choice button:last-child') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(find('app-representation-view')).not.toBeNull();
    expect(find('.graph-layer.behind .graph')).not.toBeNull();
  });
});
