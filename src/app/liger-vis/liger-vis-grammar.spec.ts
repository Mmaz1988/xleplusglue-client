import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AnalysisWorkspaceStateService } from '../analysis-workspace-state.service';
import { APP_DEFAULTS } from '../app-defaults';
import { DataService } from '../data.service';
import { LigerWorkspaceService } from '../liger-workspace/liger-workspace.service';
import { GrammarMemoryService, SHARED_GRAMMAR } from '../utilities/grammar-loader/grammar-memory.service';
import { LigerVisComponent } from './liger-vis.component';

const KEY = 'xleplusglue.shared-grammar';
const A = 'store:grammars/dev/a/main.lfg.glue';
const B = 'store:grammars/dev/b/main.lfg.glue';

describe('LigerVisComponent, the grammar shared with the explorer', () => {
  let fixture: ComponentFixture<LigerVisComponent>;
  let memory: GrammarMemoryService;

  beforeEach(() => localStorage.removeItem(KEY));
  afterEach(() => localStorage.removeItem(KEY));

  /** The view as shown again after `saved` was its state; what its loader is handed. */
  function show(shared: string | null, saved: any = null): { loadedPath: string; defaultGrammar: string } {
    TestBed.configureTestingModule({
      declarations: [LigerVisComponent],
      providers: [
        { provide: DataService, useValue: {} },
        { provide: AnalysisWorkspaceStateService, useValue: { getState: () => ({ liger: saved }) } },
        { provide: LigerWorkspaceService, useValue: { semantics: null } },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    });
    memory = TestBed.inject(GrammarMemoryService);
    if (shared) memory.set(SHARED_GRAMMAR, shared);
    fixture = TestBed.createComponent(LigerVisComponent);
    fixture.detectChanges();
    return handed();
  }

  function handed() {
    const loader = fixture.debugElement.query(d => d.name === 'app-grammar-loader');
    return loader.properties as { loadedPath: string; defaultGrammar: string };
  }

  it('starts on the app\'s default without a shared grammar, and does not record it as picked', () => {
    expect(show(null).defaultGrammar).toBe(APP_DEFAULTS.grammar.ligerPath);
    fixture.componentInstance.onGrammarLoaded(`${APP_DEFAULTS.grammar.ligerPath}@r3`);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('loads a grammar picked in the explorer, with its config, though it had another', () => {
    const loader = show(B, { sentence: 'x', grammarLoadedPath: `${A}@r3` });
    expect(loader.loadedPath).toBe('');  // none handed in: the loader loads its default afresh
    expect(loader.defaultGrammar).toBe(B);
  });

  it('loads the grammar it had at the latest revision, not the one it was left at', () => {
    expect(show(A, { sentence: 'x', grammarLoadedPath: `${A}@r3` }).loadedPath).toBe(A);
  });

  it('keeps the sentences parsed so far, and the grammar chosen, when its state is restored', () => {
    const saved = { sentence: 'x', sequenceSentences: ['x'], grammarLoadedPath: `${A}@r3`, solutions: [{}] };
    show(B, saved);
    const view = fixture.componentInstance;
    view.cy1 = { renderGraph: () => {} } as any;
    view.restoreState(saved as any);
    fixture.detectChanges();
    expect(view.sequenceSentences).toEqual(['x']);
    expect(view.solutions.length).toBe(1);
    expect(handed().loadedPath).toBe('');
    expect(handed().defaultGrammar).toBe(B);
  });

  it('shares a grammar loaded here, without its revision; a UD model is not one', () => {
    show(A);
    fixture.componentInstance.onGrammarLoaded(`${B}@r7`);
    expect(memory.get(SHARED_GRAMMAR)).toBe(B);
    expect(new GrammarMemoryService().get(SHARED_GRAMMAR)).toBe(B);  // after a reload
    fixture.componentInstance.onGrammarLoaded('store:grammars/ud/en@r7');
    expect(memory.get(SHARED_GRAMMAR)).toBe(B);
  });

  it('goes back to its UD model', () => {
    expect(show(A, { grammarLoadedPath: 'store:grammars/ud/en@r7' }).loadedPath).toBe('store:grammars/ud/en');
  });

  it('leaves chat\'s remembered grammar out of it', () => {
    show(A);
    memory.set('chat', B);
    expect(memory.get(SHARED_GRAMMAR)).toBe(A);
    expect(new GrammarMemoryService().get('chat')).toBeUndefined();
  });
});
