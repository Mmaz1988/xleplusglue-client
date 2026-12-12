import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DerivationContainerComponent } from './derivation-container.component';
import { EditorComponent } from '../../editor/editor.component';
import { SubGraphComponent } from '../../sub-graph/sub-graph.component';
import { SubGraphDialogComponent } from '../../sub-graph-dialog/sub-graph-dialog.component';
import { NdProofComponent } from '../../representation-view/nd-proof/nd-proof.component';
import { GswbGraphVisComponent } from '../gswb-graph-vis/gswb-graph-vis.component';

const settle = () => new Promise(resolve => setTimeout(resolve, 50));

/** With the real editor and graph views: whether the content reaches them is the point. */
describe('DerivationContainerComponent', () => {
  let component: DerivationContainerComponent;
  let fixture: ComponentFixture<DerivationContainerComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [DerivationContainerComponent, EditorComponent, GswbGraphVisComponent, SubGraphDialogComponent, SubGraphComponent],
      imports: [NdProofComponent],
      schemas: [NO_ERRORS_SCHEMA],
    });
    fixture = TestBed.createComponent(DerivationContainerComponent);
    document.body.appendChild(fixture.nativeElement);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => fixture.nativeElement.remove());

  const nav = () => fixture.nativeElement.querySelector('.solution-nav');
  const editorText = () => fixture.nativeElement.querySelector('.CodeMirror-code')?.textContent ?? '';
  const graphNodes = () => (component.graphVis as any)?.cy?.nodes().length ?? 0;

  // Called here outside Angular's zone, so no change detection follows on its own: the
  // views used to be created only at the next check, after the content had been handed to
  // views that did not exist yet (an empty window on the first run with explain on).
  it('puts the first entry into a view created for it, then steps to a graph', async () => {
    const shown: any[] = [];
    component.shown.subscribe(value => shown.push(value));
    component.show([
      { label: 'S0 · S0-s0', text: 'PROOF-TEXT' },
      { label: 'S1 · no reading', graph: { graphElements: [{ data: { id: 'a', label: 'a' } }] } },
    ]);
    await settle();
    expect(editorText()).toContain('PROOF-TEXT');
    expect(nav().textContent).toContain('S0 · S0-s0 (1 / 2)');
    expect(nav().querySelectorAll('button').length).toBe(2);

    component.next();
    await settle();
    expect(graphNodes()).toBe(1);
    expect(nav().textContent).toContain('S1 · no reading (2 / 2)');
    expect(shown).toEqual(['PROOF-TEXT', { kind: 'graph', graph: [{ data: { id: 'a', label: 'a' } }] }]);
  });

  it('offers graph or proof where an entry has both, shows one, and keeps the choice', async () => {
    const choice = () => Array.from(fixture.nativeElement.querySelectorAll('.view-choice button')) as HTMLButtonElement[];
    const graph = { graphElements: [{ data: { id: 'a', label: 'a' } }] };
    const proof = { rule: null, glue: 'f', meaning: 'dog', shortMeaning: 'dog', premises: [] };
    const shown: any[] = [];
    component.shown.subscribe(value => shown.push(value));
    component.show([{ label: 'S0', graph, proofs: [proof] }, { label: 'S1', graph, proofs: [proof] }, { label: 'S2', proofs: [proof] }]);
    await settle();
    expect(graphNodes()).toBe(1);
    expect(component.proofs).toBeNull();

    choice()[1].click();
    fixture.detectChanges();
    expect(component.showGraph).toBeFalse();
    expect(fixture.nativeElement.querySelector('app-nd-proof').textContent).toContain('dog : f');
    expect(shown[shown.length - 1]).toEqual({ kind: 'proof', proofs: [proof] });

    component.next();
    await settle();
    expect(component.showGraph).toBeFalse();
    expect(choice()[1].getAttribute('aria-pressed')).toBe('true');

    component.next();
    await settle();
    expect(choice().length).toBe(0);
  });

  it('a single entry is shown without buttons', async () => {
    component.show([{ label: 'S0 · S0-s0', graph: { graphElements: [{ data: { id: 'a', label: 'a' } }] } }]);
    await settle();
    expect(graphNodes()).toBe(1);
    expect(nav().querySelectorAll('button').length).toBe(0);
    expect(nav().textContent.trim()).toBe('S0 · S0-s0');
  });

  it('no entries, nothing shown', async () => {
    component.show([{ label: 'x', text: 'x' }]);
    await settle();
    component.show([]);
    await settle();
    expect(nav()).toBeNull();
    expect(component.showEditor || component.showGraph).toBeFalse();
  });
});
