import { NO_ERRORS_SCHEMA, NgZone } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { undo } from '@codemirror/commands';

import { EditorComponent } from './editor.component';

describe('EditorComponent', () => {
  let component: EditorComponent;
  let fixture: ComponentFixture<EditorComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [FormsModule],
      declarations: [EditorComponent],
      // Shallow: the child components are not under test here.
      schemas: [NO_ERRORS_SCHEMA],
    });
    fixture = TestBed.createComponent(EditorComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  const view = () => (component as any).view;
  const type = (text: string) => view().dispatch(view().state.replaceSelection(text));

  it('shows a given text as a new one: announced once, and not to be undone', () => {
    const announced: string[] = [];
    component.contentChange.subscribe(text => announced.push(text));
    component.updateContent('');  // as it was: nothing to announce
    component.updateContent('#a X #b ==> #a Y #b.');
    type('// ');
    expect(announced).toEqual(['#a X #b ==> #a Y #b.', '// #a X #b ==> #a Y #b.']);
    undo(view());
    undo(view());
    expect(component.getContent()).toBe('#a X #b ==> #a Y #b.');
  });

  it('follows its mode and whether it can be edited, also for the next text', () => {
    const coloured = () => fixture.nativeElement.querySelectorAll('.cm-line span').length;
    component.updateContent('#a X #b ==> #a Y #b.');
    expect(coloured()).toBe(0);
    component.mode = 'liger';
    component.readOnly = true;
    component.ngOnChanges({ mode: {}, readOnly: {} } as any);
    expect(coloured()).toBe(6);
    component.updateContent('#a X #b.');
    expect(coloured()).toBe(3);
    expect(view().state.readOnly).toBeTrue();
  });

  it('announces typing inside Angular, though it runs outside', () => {
    let inside = false;
    component.contentChange.subscribe(() => inside = NgZone.isInAngularZone());
    type('x');
    expect(inside).toBeTrue();
  });
});
