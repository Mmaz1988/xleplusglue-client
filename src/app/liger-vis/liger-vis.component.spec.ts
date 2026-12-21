import { ParserReadinessService } from '../syntax-source/parser-readiness.service';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { BehaviorSubject, of } from 'rxjs';

import { LigerVisComponent } from './liger-vis.component';
import { XlePrologStore } from '../representation-view/xle-prolog-store.service';
import { DataService } from '../data.service';
import { AnalysisWorkspaceStateService } from '../analysis-workspace-state.service';
import { LigerWorkspaceService } from '../liger-workspace/liger-workspace.service';

describe('LigerVisComponent', () => {
  let component: LigerVisComponent;
  let fixture: ComponentFixture<LigerVisComponent>;

  /** Stands in for LigerWorkspaceService: the rules a parse sends are its semantics. */
  let workspace: { semantics: string | null };

  beforeEach(() => {
    workspace = { semantics: null };
    TestBed.configureTestingModule({
      declarations: [LigerVisComponent],
      providers: [
        { provide: DataService, useValue: {} },
        { provide: AnalysisWorkspaceStateService, useValue: { getState: () => ({ liger: null }) } },
        { provide: LigerWorkspaceService, useValue: workspace },
      ],
      schemas: [NO_ERRORS_SCHEMA]
    });
    // A grammar is loaded: the parse buttons are on (ParserReadinessService).
    TestBed.inject(ParserReadinessService).grammarLoaded('store:grammars/dev/g.lfg.glue@r1');
    fixture = TestBed.createComponent(LigerVisComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('parses with the rule set\'s semantics rules, edits included, from the parse buttons', () => {
    const analyze = spyOn(component, 'analyzeSentence');
    workspace.semantics = 'EDITED SEMANTICS';
    const parse = Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button'))
      .find(button => button.textContent!.includes('Parse and rewrite'))!;

    parse.click();

    expect(analyze).toHaveBeenCalledWith(jasmine.any(String), 'EDITED SEMANTICS');
  });

  it('parses the sentence it was opened for once its grammar and rule set are there', () => {
    const states = new BehaviorSubject<{ loading: string | null }>({ loading: 'toy.yaml' });
    (workspace as any).state$ = states;
    const opened = () => {
      const other = TestBed.createComponent(LigerVisComponent);
      other.componentRef.setInput('link', { sentence: 'It ran.', grammar: 'store:grammars/dev/toy.lfg@r3' });
      other.detectChanges();
      return { vis: other.componentInstance, analyze: spyOn(other.componentInstance, 'analyzeSentence') };
    };
    const { vis, analyze } = opened();
    expect(vis.sharedGrammar).toBe('store:grammars/dev/toy.lfg');
    vis.onGrammarSettled(true);
    vis.parseLinked();
    expect(analyze).not.toHaveBeenCalled();
    workspace.semantics = 'TOY RULES';
    states.next({ loading: null });
    expect(analyze).toHaveBeenCalledOnceWith('It ran.', 'TOY RULES');
    vis.parseLinked(); // another grammar picked later
    expect(analyze).toHaveBeenCalledTimes(1);

    const failed = opened();
    failed.vis.onGrammarSettled(false);
    failed.vis.parseLinked();
    expect(failed.analyze).not.toHaveBeenCalled();
    localStorage.removeItem('xleplusglue.shared-grammar');
  });

  it('parses without rules while no rule set is loaded', () => {
    expect(component.semanticsRules()).toBe('');
  });

  it('does not allow adding a sentence before GSWB returns a solution', () => {
    component.sequenceSentences = ['The first sentence.'];
    component.solutions = [{ meaningConstructors: 'a', appliedRules: [] } as any];
    component.semanticSolutionReady = false;

    expect(component.canAppendSentence()).toBeFalse();
  });

  it('allows adding a sentence after a GSWB solution is ready', () => {
    component.sequenceSentences = ['The first sentence.'];
    component.solutions = [{ meaningConstructors: 'a', appliedRules: [] } as any];
    component.semanticSolutionReady = true;

    expect(component.canAppendSentence()).toBeTrue();
  });

  it('uses all proof inputs by default', () => {
    const inputs: any[] = [];
    component.proofInputChange.subscribe(value => inputs.push(value));
    component.solutions = [
      { solutionKey: 'syntax-a', meaningConstructors: 'a', appliedRules: [], structureJson: { id: 'a' } },
      { solutionKey: 'syntax-b', meaningConstructors: 'b', appliedRules: [], structureJson: { id: 'b' } },
    ] as any;

    component.collectAllMeaningConstructors();

    expect(inputs[0].map(input => input.proofId)).toEqual(['syntax-a', 'syntax-b']);
  });

  it('filters proof inputs to the selected graph when requested', () => {
    const inputs: any[] = [];
    component.proofInputChange.subscribe(value => inputs.push(value));
    component.solutions = [
      { solutionKey: 'syntax-a', meaningConstructors: 'a', appliedRules: [], structureJson: { id: 'a' } },
      { solutionKey: 'syntax-b', meaningConstructors: 'b', appliedRules: [], structureJson: { id: 'b' } },
    ] as any;
    component.cy1 = { renderGraph: () => {} } as any;
    component.rulelist1 = { clearList: () => {}, addElement: () => {} } as any;

    component.selectSolution(1);
    component.toggleResultScope();

    expect(inputs[1]).toEqual([jasmine.objectContaining({
      proofId: 'syntax-b',
      solutionKey: 'syntax-b',
      meaningConstructors: 'b',
      structure: { id: 'b' },
    })]);
  });

  describe('analyzeSentence (discourseReset regression)', () => {
    it('emits discourseReset before proofInputChange, so a fresh parse cannot register against a stale document', () => {
      // Regression for the captured corruption
      // (misc/current/analysis-document-sequence-not-reset-properly.json): "Parse and
      // rewrite" starting a genuinely new discourse must reset the document BEFORE the
      // new sentence tries to register as sentence-1, not after -- otherwise it collides
      // with whatever discourse was there before.
      const solution = {
        solutionKey: 'S0', meaningConstructors: 'mc', appliedRules: [],
        structureJson: { id: 'x' }, graph: { graphElements: [] },
        sequenceAnalysis: { id: 'seq', text: 'he smiled', sentences: [], syntax: [], semantics: [], synSemMapping: {} },
      };
      (component as any).dataService = {
        ligerSequence: jasmine.createSpy('ligerSequence').and.returnValue(of({ solutions: [solution] })),
      };
      component.cy1 = { renderGraph: jasmine.createSpy('renderGraph') } as any;
      component.rulelist1 = { clearList: jasmine.createSpy('clearList'), addElement: jasmine.createSpy('addElement') } as any;

      const order: string[] = [];
      component.discourseReset.subscribe(() => order.push('discourseReset'));
      component.proofInputChange.subscribe(() => order.push('proofInputChange'));
      component.changeDetector.subscribe(() => order.push('changeDetector'));

      component.analyzeSentence('he smiled', '');

      expect(order[0]).toBe('discourseReset');
      expect(order).toContain('proofInputChange');
      expect(component.sequenceSentences).toEqual(['he smiled']);
      expect(component.sequenceSentenceIds).toEqual(['sentence-1']);
    });

    it('does not emit discourseReset when parsing fails', () => {
      (component as any).dataService = {
        ligerSequence: jasmine.createSpy('ligerSequence').and.returnValue(of({ solutions: [] })),
      };
      component.cy1 = { renderGraph: jasmine.createSpy('renderGraph') } as any;
      component.rulelist1 = { clearList: jasmine.createSpy('clearList'), addElement: jasmine.createSpy('addElement') } as any;

      const emissions: void[] = [];
      component.discourseReset.subscribe(() => emissions.push(undefined));

      component.analyzeSentence('gibberish', '');

      expect(emissions.length).toBe(0);
    });
  });

  describe('addSentence (a sentence is derived on its own)', () => {
    const ownParse = (k: number) => ({
      solutionKey: `sequence-${k + 1}-S${k}`, meaningConstructors: `[1] own mc ${k}`, appliedRules: [],
      structureJson: { id: `s${k}` }, graph: { graphElements: [{ data: { id: 'n' } }] },
      sequenceAnalysis: {
        id: 'x', text: 'He smiled.', syntax: [], semantics: [], synSemMapping: {},
        sentences: [{ id: 'sentence-2', text: 'He smiled.', syntax: [{ synId: `S${k}`, structure: { id: `s${k}` }, graph: { graphElements: [] } }] }],
      },
    });

    it('parses only the new sentence and emits its own meaning constructors, one proof per parse', () => {
      const ligerSequence = jasmine.createSpy('ligerSequence').and.returnValue(of({ solutions: [ownParse(0), ownParse(1)] }));
      (component as any).dataService = { ligerSequence };
      component.cy1 = { renderGraph: jasmine.createSpy('renderGraph') } as any;
      component.rulelist1 = { clearList: jasmine.createSpy('clearList'), addElement: jasmine.createSpy('addElement') } as any;
      component.sequenceSentences = ['Kim saw a man with a telescope.'];
      component.sequenceSentenceIds = ['sentence-1'];
      component.solutions = [{ meaningConstructors: 'a', appliedRules: [] } as any];
      component.semanticSolutionReady = true;
      const proofs: any[] = [];
      component.proofInputChange.subscribe(value => proofs.push(value));

      component.addSentence('He smiled.', 'RULES');

      expect(ligerSequence).toHaveBeenCalledOnceWith({ sentences: ['He smiled.'], sentenceIds: ['sentence-2'], ruleString: 'RULES' });
      expect(component.sequenceSentenceIds).toEqual(['sentence-1', 'sentence-2']);
      const last = proofs[proofs.length - 1];
      expect(last.map((proof: any) => [proof.proofId, proof.sentenceId, proof.meaningConstructors])).toEqual([
        ['S0', 'sentence-2', '[1] own mc 0'], ['S1', 'sentence-2', '[1] own mc 1'],
      ]);
    });
  });

  describe('resetForNewDiscourse', () => {
    it('clears accumulated sequence/parse state and notifies downstream consumers', () => {
      component.sequenceSentences = ['First.', 'Second.'];
      component.sequenceSentenceIds = ['sentence-1', 'sentence-2'];
      component.structureJson = { id: 'x' } as any;
      component.graphElements = [{ data: { id: 'g1' } }];
      component.solutions = [{ solutionKey: 'syntax-a' } as any];
      component.selectedSolutionIndex = 1;
      component.meaningConstructors = 'stale mcs';
      component.textarea.nativeElement.value = 'stale sentence';
      component.errorhandle.nativeElement.innerHTML = 'stale error';
      component.cy1 = { renderGraph: jasmine.createSpy('renderGraph') } as any;

      const proofInputs: any[] = [];
      const changeDetectorEmissions: any[] = [];
      component.proofInputChange.subscribe(value => proofInputs.push(value));
      component.changeDetector.subscribe(value => changeDetectorEmissions.push(value));

      component.resetForNewDiscourse();

      expect(component.sequenceSentences).toEqual([]);
      expect(component.sequenceSentenceIds).toEqual([]);
      expect(component.structureJson).toBeNull();
      expect(component.graphElements).toEqual([]);
      expect(component.solutions).toEqual([]);
      expect(component.selectedSolutionIndex).toBe(0);
      expect(component.meaningConstructors).toBe('');
      expect(component.textarea.nativeElement.value).toBe(component.defaultValue);
      expect(component.errorhandle.nativeElement.innerHTML).toBe('');
      expect(proofInputs).toEqual([[]]);
      expect(changeDetectorEmissions).toEqual(['']);
      expect(component.cy1.renderGraph).toHaveBeenCalledWith([]);
    });
  });
});

describe('LigerVisComponent representations', () => {
  const solution = (synId: string) => ({ solutionKey: `sequence-1-${synId}`, graph: { graphElements: [{}] }, appliedRules: [], meaningConstructors: 'm',
    structureJson: { id: 'assembled' }, sequenceAnalysis: { sentences: [{ syntax: [{ synId, structure: { id: synId } }] }] } });
  let component: LigerVisComponent;
  let fixture: ComponentFixture<LigerVisComponent>;
  let answer: any;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [LigerVisComponent],
      providers: [
        { provide: DataService, useValue: { ligerSequence: () => of(answer) } },
        { provide: AnalysisWorkspaceStateService, useValue: { getState: () => ({ liger: null }) } },
        { provide: LigerWorkspaceService, useValue: { semantics: '' } },
      ],
      schemas: [NO_ERRORS_SCHEMA]
    });
    // A grammar is loaded: the parse buttons are on (ParserReadinessService).
    TestBed.inject(ParserReadinessService).grammarLoaded('store:grammars/dev/g.lfg.glue@r1');
    fixture = TestBed.createComponent(LigerVisComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    component.cy1 = { renderGraph: () => {} } as any;
    component.rulelist1 = { clearList: () => {}, addElement: () => {} } as any;
  });

  it('follow the analysis shown, with XLE\'s output kept beside the solutions', () => {
    const store = TestBed.inject(XlePrologStore);
    answer = { solutions: [solution('S0'), solution('S1')], xleProlog: { S0: 'first', S1: 'second' } };
    component.analyzeSentence('A dog barked.', '');
    expect(component.sentenceSyntax).toEqual([{ sentenceId: 'sentence-1', synId: 'S0', structure: { id: 'S0' } as any }]);
    component.nextSolution();
    expect(component.sentenceSyntax[0].synId).toBe('S1');
    expect(store.get('sentence-1', 'S1')).toBe('second');

    component.semanticSolutionReady = true;
    answer = { solutions: [solution('S0')], xleProlog: { S0: 'next' } };
    component.addSentence('It barked.', '');
    expect(component.sentenceSyntax[0].sentenceId).toBe('sentence-2');
    expect([store.get('sentence-1', 'S0'), store.get('sentence-2', 'S0')]).toEqual(['first', 'next']);
    expect(JSON.stringify(component.captureState())).not.toContain('next');

    component.resetForNewDiscourse();
    expect(component.sentenceSyntax).toEqual([]);
    expect(store.get('sentence-1', 'S0')).toBeUndefined();
  });

  it('go to the parse of a reading without touching the meaning constructors', () => {
    answer = { solutions: [solution('S0'), solution('S1')], xleProlog: {} };
    component.analyzeSentence('A dog barked.', '');
    const emitted = jasmine.createSpy('emitted');
    component.changeDetector.subscribe(emitted);
    component.proofInputChange.subscribe(emitted);

    component.showParse({ sentenceId: 'sentence-1', synId: 'S1', structure: null });
    expect(component.selectedSolutionIndex).toBe(1);
    expect(component.representations.sentences[0].synId).toBe('S1');
    component.showParse({ sentenceId: 'sentence-9', synId: 'S0', structure: null });
    expect(component.selectedSolutionIndex).toBe(1);
    expect(emitted).not.toHaveBeenCalled();
  });
});
