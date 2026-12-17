import { NO_ERRORS_SCHEMA, NgZone } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { of } from 'rxjs';
import { GswbVisComponent } from './gswb-vis.component';
import { SemVisComponent } from '../sem-vis/sem-vis.component';
import { GswbSettingsComponent } from './gswb-settings/gswb-settings.component';
import { DerivationContainerComponent } from './derivation-container/derivation-container.component';
import { EditorComponent } from '../editor/editor.component';
import { SubGraphComponent } from '../sub-graph/sub-graph.component';
import { SubGraphDialogComponent } from '../sub-graph-dialog/sub-graph-dialog.component';
import { GswbGraphVisComponent } from './gswb-graph-vis/gswb-graph-vis.component';
import { DialogComponent } from '../utilities/dialog/dialog.component';
import { DataService } from '../data.service';

const wait = (ms = 150) => new Promise(r => setTimeout(r, ms));

/** The glue view with its real children: a run without explain, then with it, fills the
 *  derivation window on the first run (Hepple: the proof, Lev: the graph). */
describe('GswbVisComponent explain flow', () => {
  it('fills the derivation window on the first run with explain on', async () => {
    const output = (explain: boolean, prover: number) => ({
      solutions: [{ id: 's0', semanticAnalysis: { syntacticOrigin: 'S0', semId: 's0', semString: 'see(kim,lee)', semType: 'prolog-drt', prologRender: 'see(kim,lee)' }, synSemMapping: { S0: ['s0'] } }],
      synSemMapping: { S0: ['s0'] }, log: 'log', discriminants: [],
      derivations: explain ? [prover === 0
        ? { mcSetId: 'S0', solutionIds: ['s0'], proofs: { s0: 'PROOF-TEXT' } }
        : { mcSetId: 'S0', solutionIds: ['s0'], proofs: {}, graph: { graphElements: [{ data: { id: 'a', label: 'a' } }] } }]
        // Always sent by GSWB, not shown without Explanation.
        : [{ mcSetId: 'S0', solutionIds: ['s0'], proofs: {}, proofTrees: { s0: { rule: null, glue: 'g', meaning: 'm', shortMeaning: 'm', premises: [] } } }],
    });
    const deduce = jasmine.createSpy('gswbDeduce').and.callFake((req: any) =>
      of(output(req.gswbPreferences.explainFail, Number(req.gswbPreferences.prover))));
    TestBed.configureTestingModule({
      declarations: [GswbVisComponent, SemVisComponent, GswbSettingsComponent, DerivationContainerComponent,
        EditorComponent, GswbGraphVisComponent, DialogComponent, SubGraphDialogComponent, SubGraphComponent],
      imports: [FormsModule, ReactiveFormsModule],
      providers: [{ provide: DataService, useValue: { gswbDeduce: deduce } }],
      schemas: [NO_ERRORS_SCHEMA],
    });
    const fixture = TestBed.createComponent(GswbVisComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.autoDetectChanges(true);
    const zone = TestBed.inject(NgZone);
    const c = fixture.componentInstance;
    await wait();
    const container = () => c.derivationContainer;
    const text = () => fixture.nativeElement.querySelector('app-derivation-container .CodeMirror-code')?.textContent ?? '';
    const nodes = () => (container().graphVis as any)?.cy?.nodes().length ?? 0;
    const calc = async () => { zone.run(() => c.calculateSemantics()); await wait(); };
    for (const prover of [0, 1]) {
      zone.run(() => c.gswbPreferences.gswbPreferencesForm.patchValue({ prover, explain: false }));
      await calc();
      expect(container().entries.length).toBe(0);
      zone.run(() => c.gswbPreferences.gswbPreferencesForm.patchValue({ explain: true }));
      await calc();
      if (prover === 0) expect(text()).toContain('PROOF-TEXT');
      else expect(nodes()).toBe(1);
      expect(fixture.nativeElement.querySelectorAll('app-derivation-container .solution-nav button').length).toBe(0);
    }
    fixture.nativeElement.remove();
  });

  it('shows the first reading in the order the discriminants give', async () => {
    const solution = (id: string) => ({ id, semanticAnalysis: { syntacticOrigin: 'S0', semId: id, semString: id, semType: 'prolog-drt', prologRender: id }, synSemMapping: { S0: [id] } });
    const discriminants = [
      { id: 'sc0', type: 'scope', identifier: 'inverse', associatedSolutions: ['s0'], surfaceKey: [9, 1], surfaceAligned: false },
      { id: 'sc1', type: 'scope', identifier: 'surface', associatedSolutions: ['s1'], surfaceKey: [1, 9], surfaceAligned: true },
    ];
    TestBed.configureTestingModule({
      declarations: [GswbVisComponent, SemVisComponent, GswbSettingsComponent, DerivationContainerComponent,
        EditorComponent, GswbGraphVisComponent, DialogComponent, SubGraphDialogComponent, SubGraphComponent],
      imports: [FormsModule, ReactiveFormsModule],
      providers: [{ provide: DataService, useValue: { gswbDeduce: () => of({ solutions: [solution('s0'), solution('s1')], synSemMapping: { S0: ['s0', 's1'] }, log: '', discriminants, derivations: [] }) } }],
      schemas: [NO_ERRORS_SCHEMA],
    });
    const fixture = TestBed.createComponent(GswbVisComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.autoDetectChanges(true);
    await wait();
    TestBed.inject(NgZone).run(() => fixture.componentInstance.calculateSemantics());
    await wait();
    const view = fixture.componentInstance.semvis;
    expect(view.items.map(item => item.id)).toEqual(['s1', 's0']);
    expect(view.index).toBe(0);
    fixture.nativeElement.remove();
  });
});
