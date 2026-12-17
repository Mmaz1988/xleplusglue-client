import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { of, throwError } from 'rxjs';

import { LigerConfigLoaderComponent } from './liger-config-loader.component';
import { LigerFileSource } from './liger-file-source.service';
import { LigerWorkspaceService } from './liger-workspace.service';
import { RULE_SET, fileSourceSpy } from './liger-workspace.testing';
import { StoreCopyService } from './store-copy.service';
import { SyntaxSourceService } from '../syntax-source/syntax-source.service';

describe('LigerConfigLoaderComponent', () => {
  let fixture: ComponentFixture<LigerConfigLoaderComponent>;
  let loader: LigerConfigLoaderComponent;
  let files: jasmine.SpyObj<LigerFileSource>;
  let workspace: LigerWorkspaceService;
  let storeCopy: StoreCopyService;
  const COPY = './grammar_store_cache/grammars/r7';

  const file = (path: string) => ({ name: path.substring(path.lastIndexOf('/') + 1), path, isDirectory: false, children: [] });
  const dir = (path: string, children: any[]) => ({ name: path.substring(path.lastIndexOf('/') + 1), path, isDirectory: true, children });

  beforeEach(() => {
    files = fileSourceSpy();
    files.browse.and.callFake((directory: string) => of(directory === COPY
      ? [dir(`${COPY}/dev`, [
          dir(`${COPY}/dev/g`, [file(`${COPY}/dev/g/g.lfg`), dir(`${COPY}/dev/g/liger`, [
            file(`${COPY}/dev/g/liger/g.liger.yaml`), file(`${COPY}/dev/g/liger/semantics.liger`)])]),
          dir(`${COPY}/dev/plain`, [file(`${COPY}/dev/plain/p.lfg`)]),
        ]),
        dir(`${COPY}/ud`, [dir(`${COPY}/ud/en`, [file(`${COPY}/ud/en/ud.liger.yaml`)])])]
      : directory === `${COPY}/ud`
        ? [dir(`${COPY}/ud/en`, [dir(`${COPY}/ud/en/liger`, [file(`${COPY}/ud/en/liger/ud.liger.yaml`)])])]
        : [file(`${directory}/somewhere.liger.yaml`)]));
    TestBed.configureTestingModule({
      declarations: [LigerConfigLoaderComponent],
      providers: [{ provide: LigerFileSource, useValue: files }],
      schemas: [NO_ERRORS_SCHEMA],
    });
    workspace = TestBed.inject(LigerWorkspaceService);
    spyOn(workspace, 'open').and.callThrough();
    storeCopy = TestBed.inject(StoreCopyService);
    storeCopy.loaded({ store: 'grammars', path: 'dev/g/g.lfg', revision: 7 }, `${COPY}/dev/g/g.lfg`);
    fixture = TestBed.createComponent(LigerConfigLoaderComponent);
    loader = fixture.componentInstance;
    fixture.detectChanges();
  });

  const paths = (nodes: any[]): string[] => nodes.flatMap(node => [node.path, ...paths(node.children ?? [])]);

  it('lists the configs in the loaded grammar\'s store copy, nothing from disk', () => {
    const listed = paths(loader.fileTree);

    expect(files.browse.calls.allArgs()).toEqual([[COPY]]);
    expect(loader.fileTree.map(node => node.name)).toEqual(['store grammars, r7']);
    expect(listed).toContain(`${COPY}/dev/g/liger/g.liger.yaml`);
    expect(listed).not.toContain(`${COPY}/dev/g/g.lfg`);
    expect(listed).not.toContain(`${COPY}/dev/g/liger/semantics.liger`);
    // A folder without a config is not offered.
    expect(listed).not.toContain(`${COPY}/dev/plain`);
    // Nor the UD models' configs, in an XLE session.
    expect(listed.filter(path => path.includes('/ud'))).toEqual([]);
  });

  it('follows the copy LiGER loads next, and lists nothing before any', () => {
    storeCopy.loaded({ store: 'grammars', path: 'dev/g/g.lfg', revision: 8 }, './grammar_store_cache/grammars/r8/dev/g/g.lfg');
    expect(paths(loader.fileTree)).toEqual(['./grammar_store_cache/grammars/r8',
      './grammar_store_cache/grammars/r8/somewhere.liger.yaml']);

    const fresh = new LigerConfigLoaderComponent(files, workspace, new StoreCopyService(), new SyntaxSourceService());
    fresh.ngOnInit();
    expect(fresh.roots).toEqual([]);
    expect(fresh.fileTree).toEqual([]);
    fresh.ngOnDestroy();
  });

  it('names the files that differ from the loaded ones, until they are loaded again', () => {
    workspace.open(RULE_SET.source, { '/res/axioms/x.p': 'fof(z, axiom, r).' });
    expect(loader.statusMessage).toContain('(modified: x.p differs from the files)');
    workspace.open(RULE_SET.source);
    expect(loader.statusMessage).not.toContain('modified');
  });

  it('lists the UD models\' configs in UD mode', () => {
    TestBed.inject(SyntaxSourceService).restore({ kind: 'ud', model: 'en' });
    expect(paths(loader.fileTree)).toContain(`${COPY}/ud/en/liger/ud.liger.yaml`);
    expect(files.browse.calls.mostRecent().args).toEqual([`${COPY}/ud`]);  // nothing from disk
  });

  it('lists a newer copy once a rule file was saved, though the loaded grammar stays', () => {
    storeCopy.filesFrom({ store: 'grammars', revision: 8, root: './grammar_store_cache/grammars/r8' });
    expect(loader.fileTree.map(node => node.name)).toEqual(['store grammars, r8']);
    expect(storeCopy.current?.ref.revision).toBe(7);
  });

  it('opens the picked config in the shared rule set, whatever grammar is loaded', () => {
    loader.onFileSelected(`${COPY}/dev/g/liger/g.liger.yaml`);
    loader.load();

    expect(workspace.open).toHaveBeenCalledWith(`${COPY}/dev/g/liger/g.liger.yaml`);
  });

  it('does not try to open a folder', () => {
    loader.onFileSelected(`${COPY}/dev/g/liger`);

    expect(loader.canLoad).toBeFalse();
    loader.load();
    expect(workspace.open).not.toHaveBeenCalled();
  });

  it('says what is loaded, and when loading failed', () => {
    expect(loader.statusMessage).toBe('No LiGER config loaded.');

    workspace.ensureOpen(RULE_SET.source);
    expect(loader.statusMessage).toBe(`Currently loaded LiGER config: ${RULE_SET.source} (default at startup)`);

    workspace.open(RULE_SET.source, undefined, 'grammar');
    expect(loader.statusMessage).toBe(`Currently loaded LiGER config: ${RULE_SET.source} (from the grammar)`);

    loader.onFileSelected(RULE_SET.source);
    loader.load();
    expect(loader.statusMessage).toBe(`Currently loaded LiGER config: ${RULE_SET.source} (selected)`);

    files.loadRuleSet.and.returnValue(throwError(() => ({ error: { error: 'No such file' } })));
    workspace.open('./grammars/gone.liger.yaml');
    expect(loader.statusMessage).toBe('Failed to load LiGER config: ./grammars/gone.liger.yaml');
  });
});
