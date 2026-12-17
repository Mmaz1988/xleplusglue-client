import { NO_ERRORS_SCHEMA } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { of } from 'rxjs';

import { SemvisDialogComponent } from './semvis-dialog.component';
import { SemVisComponent } from '../../sem-vis/sem-vis.component';
import { DataService } from '../../data.service';

describe('SemvisDialogComponent', () => {
  let component: SemvisDialogComponent;
  let fixture: ComponentFixture<SemvisDialogComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [SemvisDialogComponent],
      // Shallow: the child components are not under test here.
      schemas: [NO_ERRORS_SCHEMA],
    });
    fixture = TestBed.createComponent(SemvisDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('passes a discourse selection change on, keyed by the dialog\'s item', () => {
    const changes: any[] = [];
    component.readingSelectionChange.subscribe(change => changes.push(change));
    (component as any).activeSentenceId = 'n1';
    const selection = { criteria: ['surface'], filters: [], k: 1 } as any;
    component.onReadingSelectionChange(selection);
    component.onReadingSelectionChange(null);
    expect(changes).toEqual([{ sentenceId: 'n1', selection }, { sentenceId: 'n1', selection: null }]);
  });
});

describe('SemvisDialogComponent with the real sem view', () => {
  let component: SemvisDialogComponent;
  let view: SemVisComponent;

  const readings = (owner: string, count: number) =>
    Array.from({ length: count }, (_, i) => ({ id: `${owner}-s${i}`, solution: `<svg>${owner}${i}</svg>` })) as any[];
  const scope = (id: string, associatedSolutions: string[]) => ({ id, type: 'scope', identifier: id, associatedSolutions });
  const open = (payload: any) => { component.open({ svgSolutions: true, ...payload }); tick(); };
  const shown = () => view.items[view.index]?.id;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [SemvisDialogComponent, SemVisComponent],
      imports: [CommonModule, FormsModule],
      providers: [{ provide: DataService, useValue: { gswbRenderPcdrs: () => of({ solutions: [] }) } }],
      schemas: [NO_ERRORS_SCHEMA],
    });
    const fixture = TestBed.createComponent(SemvisDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    view = component.semVis!;
    view.svgSolutions = true;
  });

  it('opens on the first reading, whatever was selected for the sentence before', fakeAsync(() => {
    // Discriminant ids repeat across sentences.
    open({ sentenceId: 'S1', items: readings('S1', 2), discriminants: [scope('sc0', ['S1-s0']), scope('sc1', ['S1-s1'])], selectedScopeIds: ['sc1'] });
    expect(shown()).toBe('S1-s1');
    const next = { sentenceId: 'S2', items: readings('S2', 4), discriminants: [scope('sc0', ['S2-s0', 'S2-s1']), scope('sc1', ['S2-s2', 'S2-s3'])] };
    open(next);
    expect([shown(), view.items.length]).toEqual(['S2-s0', 4]);
    // Its own selection: the first reading that one keeps.
    open({ ...next, selectedScopeIds: ['sc1'] });
    expect([shown(), view.items.length]).toEqual(['S2-s2', 2]);
  }));

  it('opens an item on its first reading once it is no longer narrowed', fakeAsync(() => {
    open({ sentenceId: 'n1', items: readings('n1', 4), narrowTo: ['n1-s2'] });
    expect(shown()).toBe('n1-s2');
    open({ sentenceId: 'n1', items: readings('n1', 4) });
    expect(shown()).toBe('n1-s0');
  }));

  it('keeps the reading on display when a discriminant is picked while it is open', fakeAsync(() => {
    const discriminants = [scope('sc0', ['S1-s0', 'S1-s1']), scope('sc1', ['S1-s2', 'S1-s3'])];
    open({ sentenceId: 'S1', items: readings('S1', 4), discriminants });
    view.next(); view.next(); view.next();
    view.toggleScope(view.scope_discriminants[1]);
    expect([shown(), view.items.length]).toEqual(['S1-s3', 2]);
  }));
});
