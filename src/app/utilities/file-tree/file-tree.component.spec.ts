import { NO_ERRORS_SCHEMA } from '@angular/core';
import { MatTreeModule } from '@angular/material/tree';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { FileTreeComponent } from './file-tree.component';

describe('FileTreeComponent', () => {
  let component: FileTreeComponent;
  let fixture: ComponentFixture<FileTreeComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MatTreeModule],
      declarations: [FileTreeComponent],
      // Shallow: the child components are not under test here.
      schemas: [NO_ERRORS_SCHEMA],
    });
    fixture = TestBed.createComponent(FileTreeComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('opens a folder by its name or its arrow, and selects it only where folders can be selected', () => {
    fixture.componentRef.setInput('fileTree', [{ name: 'ud', path: 'ud', isDirectory: true, children: [
      { name: 'x.yaml', path: 'ud/x.yaml', isDirectory: false, children: [] }] }]);
    const selected: string[] = [];
    component.folderSelected.subscribe(path => selected.push(path));
    fixture.detectChanges();
    const row = fixture.nativeElement.querySelector('.mat-tree-node') as HTMLElement;
    const open = () => component.treeControl.isExpanded(component.dataSource.data[0]);
    row.click();
    expect(open()).toBeTrue();
    expect(selected).toEqual([]);
    row.querySelector('button')!.click();
    expect(open()).toBeFalse();
    fixture.componentRef.setInput('foldersSelectable', true);
    row.click();
    expect(open()).toBeTrue();
    expect(selected).toEqual(['ud']);
  });
});
