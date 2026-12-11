import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { FormsModule } from '@angular/forms';
import { Component, Input, NO_ERRORS_SCHEMA } from '@angular/core';
import { of, throwError } from 'rxjs';

import { GrammarExplorerViewComponent } from './grammar-explorer-view.component';
import { DataService } from '../data.service';

/** Stands in for the library's explorer: these specs are about the view around it. */
@Component({ selector: 'app-grammar-explorer', template: '' })
class FakeExplorerComponent {
  static created = 0;
  @Input() directory?: string;
  constructor() { FakeExplorerComponent.created++; }
}

describe('GrammarExplorerViewComponent', () => {
  let fixture: ComponentFixture<GrammarExplorerViewComponent>;
  let data: jasmine.SpyObj<DataService>;

  async function create(stores: ReturnType<DataService['grammarStores']>): Promise<HTMLElement> {
    data = jasmine.createSpyObj<DataService>('DataService', ['grammarStores', 'grammarStoreManifest']);
    data.grammarStores.and.returnValue(stores);
    await TestBed.configureTestingModule({
      declarations: [GrammarExplorerViewComponent, FakeExplorerComponent],
      imports: [HttpClientTestingModule, FormsModule],
      providers: [{ provide: DataService, useValue: data }],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();
    FakeExplorerComponent.created = 0;
    fixture = TestBed.createComponent(GrammarExplorerViewComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  it('opens the grammars store by default', async () => {
    const element = await create(of({ stores: [
      { store: 'scratch', revision: 2, fileCount: 3 },
      { store: 'grammars', revision: 9, fileCount: 80 },
    ] }));
    const explorers = fixture.debugElement.queryAll((d) => d.componentInstance instanceof FakeExplorerComponent);
    expect(explorers.length).toBe(1);
    expect(explorers[0].componentInstance.directory).toBe('grammars');
    expect(element.querySelector('select')).not.toBeNull();
  });

  it('rebuilds the explorer on reload, once per reload', async () => {
    await create(of({ stores: [{ store: 'grammars', revision: 9, fileCount: 80 }] }));
    expect(FakeExplorerComponent.created).toBe(1);
    await fixture.componentInstance.reload();
    fixture.detectChanges();
    expect(FakeExplorerComponent.created).toBe(2);
    fixture.detectChanges();
    expect(FakeExplorerComponent.created).toBe(2, 'change detection alone builds nothing new');
  });

  it('says how to fill an empty store', async () => {
    const element = await create(of({ stores: [] }));
    expect(element.textContent).toContain('python3 tools/grammar_sync.py sync');
    expect(fixture.debugElement.queryAll((d) => d.componentInstance instanceof FakeExplorerComponent).length).toBe(0);
  });

  it('says when the Redis API is down', async () => {
    const element = await create(throwError(() => new Error('down')));
    expect(element.querySelector('.message.error')?.textContent).toContain('localhost:8083');
  });
});
