import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';

import { DerivationContainerComponent } from './derivation-container.component';

describe('DerivationContainerComponent', () => {
  let component: DerivationContainerComponent;
  let fixture: ComponentFixture<DerivationContainerComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [DerivationContainerComponent],
      // Shallow: the child components are not under test here.
      schemas: [NO_ERRORS_SCHEMA],
    });
    fixture = TestBed.createComponent(DerivationContainerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows the first entry, steps through the others and tells the dialog', fakeAsync(() => {
    const shown: any[] = [];
    component.shown.subscribe(value => shown.push(value));
    component.editorVis = { updateContent: () => {} } as any;
    component.show([
      { label: 'S0 · S0-s0', text: 'proof 0' },
      { label: 'S1 · no reading', graph: { graphElements: ['g1'] } },
    ]);
    tick();
    fixture.detectChanges();
    tick();
    const nav = () => fixture.nativeElement.querySelector('.solution-nav span').textContent.trim();
    expect(nav()).toBe('S0 · S0-s0 (1 / 2)');
    expect(component.showEditor).toBeTrue();
    expect(component.showGraph).toBeFalse();

    const renderGraph = jasmine.createSpy('renderGraph');
    component.next();
    fixture.detectChanges();
    // The graph view is a child component, not under test here.
    component.graphVis = { renderGraph } as any;
    tick();
    expect(renderGraph).toHaveBeenCalledWith(['g1']);
    expect(nav()).toBe('S1 · no reading (2 / 2)');
    expect(component.showGraph).toBeTrue();
    expect(shown).toEqual(['proof 0', { kind: 'graph', graph: ['g1'] }]);

    component.show([]);
    tick();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.solution-nav')).toBeNull();
    expect(component.showEditor || component.showGraph).toBeFalse();
  }));
});
