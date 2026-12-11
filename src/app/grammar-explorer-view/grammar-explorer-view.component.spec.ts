import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { FormsModule } from '@angular/forms';
import { Component, Input, NO_ERRORS_SCHEMA } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';

import { GrammarExplorerViewComponent } from './grammar-explorer-view.component';
import { DataService } from '../data.service';
import { GrammarStoreSummary } from '../models/models';

/** Stands in for the library's explorer: these specs are about the view around it. */
@Component({ selector: 'app-grammar-explorer', template: '' })
class FakeExplorerComponent {
  static created = 0;
  @Input() directory?: string;
  constructor() { FakeExplorerComponent.created++; }
}

const DEFAULT = 'dev/lfgxdrt_inference_grammar/main_lfgxdrt_inference_grammar.lfg.glue';
const FRACAS = 'demo/fracas/main_fracas_grammar.lfg.glue';
const LAST_GRAMMAR_KEY = 'xleplusglue.grammar-explorer.grammar';

describe('GrammarExplorerViewComponent', () => {
  let fixture: ComponentFixture<GrammarExplorerViewComponent>;
  let view: GrammarExplorerViewComponent;
  let data: jasmine.SpyObj<DataService>;

  beforeEach(() => localStorage.removeItem(LAST_GRAMMAR_KEY));
  afterEach(() => localStorage.removeItem(LAST_GRAMMAR_KEY));

  async function create(stores: Observable<{ stores: GrammarStoreSummary[] }>,
                        grammars: string[] = [DEFAULT, FRACAS]): Promise<HTMLElement> {
    data = jasmine.createSpyObj<DataService>('DataService', ['grammarStores', 'storeGrammars']);
    data.grammarStores.and.returnValue(stores);
    data.storeGrammars.and.returnValue(of({ revision: 9, paths: grammars }));
    await TestBed.configureTestingModule({
      declarations: [GrammarExplorerViewComponent, FakeExplorerComponent],
      imports: [HttpClientTestingModule, FormsModule],
      providers: [{ provide: DataService, useValue: data }],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();
    FakeExplorerComponent.created = 0;
    fixture = TestBed.createComponent(GrammarExplorerViewComponent);
    view = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  const explorers = () =>
    fixture.debugElement.queryAll((d) => d.componentInstance instanceof FakeExplorerComponent);
  const ONE_STORE = of({ stores: [{ store: 'grammars', revision: 9, fileCount: 80 }] });

  it('opens the app\'s default grammar of the grammars store', async () => {
    await create(of({ stores: [
      { store: 'scratch', revision: 2, fileCount: 3 },
      { store: 'grammars', revision: 9, fileCount: 80 },
    ] }));
    expect(data.storeGrammars).toHaveBeenCalledWith('grammars');
    expect(explorers().length).toBe(1);
    expect(explorers()[0].componentInstance.directory).toBe(`store:grammars/${DEFAULT}`);
    expect(view.pickerOpen).toBeFalse();
  });

  it('shows the store\'s grammars in the app\'s file tree and opens the one picked, once', async () => {
    const element = await create(ONE_STORE);
    view.togglePicker();
    fixture.detectChanges();
    const tree = fixture.debugElement.query((d) => d.name === 'app-file-tree');
    const nodes = (tree.properties['fileTree'] as { name: string }[]).map(n => n.name);
    expect(nodes).toEqual(['demo', 'dev']);

    // A click selects; Open (or a double click) opens.
    tree.triggerEventHandler('nodeSelected', FRACAS);
    fixture.detectChanges();
    expect(FakeExplorerComponent.created).toBe(1);
    element.querySelector<HTMLButtonElement>('.picker button.open')!.click();
    fixture.detectChanges();

    expect(view.pickerOpen).toBeFalse();
    expect(explorers()[0].componentInstance.directory).toBe(`store:grammars/${FRACAS}`);
    expect(FakeExplorerComponent.created).toBe(2);
    fixture.detectChanges();
    expect(FakeExplorerComponent.created).toBe(2);

    view.togglePicker();
    fixture.detectChanges();
    fixture.debugElement.query((d) => d.name === 'app-file-tree').triggerEventHandler('nodeDoubleClicked', DEFAULT);
    fixture.detectChanges();
    expect(explorers()[0].componentInstance.directory).toBe(`store:grammars/${DEFAULT}`);
  });

  it('opens the grammar picked last in this store', async () => {
    localStorage.setItem(LAST_GRAMMAR_KEY, JSON.stringify({ grammars: FRACAS }));
    await create(ONE_STORE);
    expect(explorers()[0].componentInstance.directory).toBe(`store:grammars/${FRACAS}`);
  });

  it('asks for a grammar when the store lacks the default one', async () => {
    await create(ONE_STORE, [FRACAS]);
    expect(explorers().length).toBe(0);
    expect(view.pickerOpen).toBeTrue();
  });

  it('rebuilds the explorer on reload, once per reload', async () => {
    await create(ONE_STORE);
    expect(FakeExplorerComponent.created).toBe(1);
    await view.reload();
    fixture.detectChanges();
    expect(FakeExplorerComponent.created).toBe(2);
    fixture.detectChanges();
    expect(FakeExplorerComponent.created).toBe(2, 'change detection alone builds nothing new');
  });

  it('says how to fill an empty store', async () => {
    const element = await create(of({ stores: [] }), []);
    expect(element.textContent).toContain('python3 tools/grammar_sync.py sync');
    expect(explorers().length).toBe(0);
  });

  it('says when the Redis API is down', async () => {
    const element = await create(throwError(() => new Error('down')), []);
    expect(element.querySelector('.message.error')?.textContent).toContain('localhost:8083');
  });
});
