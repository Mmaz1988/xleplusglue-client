import { HttpErrorResponse } from '@angular/common/http';
import { Subject, of, throwError } from 'rxjs';

import { LigerConfigTree, LigerRuleSet } from '../models/models';
import { LigerWorkspaceService } from './liger-workspace.service';
import { StoreCopyService } from './store-copy.service';

const sha = (text: string) => `sha:${text}`;

/** A small grammar store with LiGER's copies of it: every revision keeps its files. */
class FakeStore {
  revisions = new Map<number, Record<string, string>>();
  gone = new Set<number>();
  revision = 3;
  writes: string[] = [];

  constructor(files: Record<string, string>) {
    this.revisions.set(3, files);
  }

  get now() { return this.revisions.get(this.revision)!; }

  put(path: string, text: string) {
    const files = { ...this.now, [path]: text };
    this.revisions.set(++this.revision, files);
  }

  /** LigerFileSource over it. */
  source() {
    const at = (path: string) => {
      const [, revision, file] = /grammar_store_cache\/grammars\/r(\d+)\/(.+)$/.exec(path)!;
      return this.revisions.get(Number(revision))![file];
    };
    const root = (path: string) => path.slice(0, -'/g/liger/g.liger.yaml'.length);
    return {
      loadRuleSet: (path: string) => of<LigerRuleSet>({ kind: 'config', source: path, semantics: 'SERVER',
        pragmatics: null, lexica: [], axioms: null } as any),
      listConfig: (path: string) => of<LigerConfigTree>({ kind: 'config', source: path, scope: root(path), projectRoot: null,
        sections: [{ field: 'semantics', present: true, files: ['a', 'b'].map(n => ({
          path: `${root(path)}/g/liger/../rules/${n}.liger`, name: `${n}.liger`, inScope: true, count: 1 })) }] } as any),
      read: (path: string) => of(at(path.replace('liger/../', ''))),
      readStored: jasmine.createSpy('readStored').and.callFake((_: string, path: string, revision: number | null = null) => {
        if (revision !== null && this.gone.has(revision)) return throwError(() => new HttpErrorResponse({ status: 410 }));
        const text = this.revisions.get(revision ?? this.revision)![path];
        return of(text === undefined ? null : { text, sha256: sha(text) });
      }),
      writeStored: jasmine.createSpy('writeStored').and.callFake((_: string, path: string, text: string, base: string | null) => {
        const current = this.now[path];
        if ((current === undefined ? null : sha(current)) !== base) {
          return throwError(() => new HttpErrorResponse({ status: 409, error: { detail: { message: 'changed' } } }));
        }
        this.writes.push(path);
        this.put(path, text);
        return of({ path, sha256: sha(text), revision: this.revision });
      }),
      copyFromStore: jasmine.createSpy('copyFromStore').and.callFake((store: string, path: string) => of({
        grammar: `./grammar_store_cache/${store}/r${this.revision}/${path}`, store,
        revision: this.revision, currentRevision: this.revision })),
    };
  }
}

describe('LigerWorkspaceService, saving to the grammar store', () => {
  const at = (name: string, revision: number) => `./grammar_store_cache/grammars/r${revision}/g/liger/../rules/${name}.liger`;
  const config = (revision: number) => `./grammar_store_cache/grammars/r${revision}/g/liger/g.liger.yaml`;
  const never = () => { throw new Error('should not ask'); };
  let store: FakeStore;
  let files: any;
  let copies: StoreCopyService;
  let workspace: LigerWorkspaceService;

  beforeEach(() => {
    store = new FakeStore({ 'g/rules/a.liger': 'A\n', 'g/rules/b.liger': 'B\n' });
    files = store.source();
    copies = new StoreCopyService();
    workspace = new LigerWorkspaceService(files, copies);
    workspace.open(config(3));
  });

  it('writes the file and shows the rule set from the revision that made', async () => {
    workspace.edit(at('a', 3), 'A2\n');
    expect(await workspace.save(at('a', 3), never)).toBeTrue();

    expect(store.now['g/rules/a.liger']).toBe('A2\n');
    expect(workspace.state.ruleSet?.source).toBe(config(4));
    expect(workspace.state.documents[at('a', 4)].loadedText).toBe('A2\n');
    expect(workspace.hasEdits).toBeFalse();
    expect(workspace.state.save).toEqual(jasmine.objectContaining({ status: 'saved', message: 'Saved to the store (r4)' }));
    expect(copies.files?.root).toBe('./grammar_store_cache/grammars/r4');
    expect(workspace.state.origin).toBe('selected');

    // And again, on its own new version.
    workspace.edit(at('a', 4), 'A3\n');
    expect(await workspace.save(at('a', 4), never)).toBeTrue();
    expect(store.now['g/rules/a.liger']).toBe('A3\n');
  });

  it('keeps the other files\' edits and the files left out of runs', async () => {
    workspace.edit(at('a', 3), 'A2\n');
    workspace.edit(at('b', 3), 'B2\n');
    workspace.setIncluded(at('b', 3), false);
    await workspace.save(at('a', 3), never);

    expect(store.writes).toEqual(['g/rules/a.liger']);
    expect(workspace.state.documents[at('b', 4)].currentText).toBe('B2\n');
    expect(workspace.state.excluded).toEqual([at('b', 4)]);
    expect(await workspace.save(at('b', 4), never)).toBeTrue();
    expect(store.now['g/rules/b.liger']).toBe('B2\n');
  });

  it('keeps what is typed while the save is under way', async () => {
    const copying = new Subject<any>();
    files.copyFromStore.and.returnValue(copying);
    workspace.edit(at('a', 3), 'A2\n');
    const saving = workspace.save(at('a', 3), never);
    await new Promise(resolve => setTimeout(resolve));
    workspace.edit(at('a', 3), 'A2 and more\n');
    copying.next({ grammar: config(4), store: 'grammars', revision: 4, currentRevision: 4 });
    copying.complete();
    await saving;

    const doc = workspace.state.documents[at('a', 4)];
    expect([doc.loadedText, doc.currentText]).toEqual(['A2\n', 'A2 and more\n']);
  });

  it('asks before replacing a version of the store it has not seen', async () => {
    store.put('g/rules/a.liger', 'THEIRS\n');
    workspace.edit(at('a', 3), 'MINE\n');

    expect(await workspace.save(at('a', 3), () => false)).toBeFalse();
    expect(store.now['g/rules/a.liger']).toBe('THEIRS\n');
    expect(workspace.state.documents[at('a', 3)].currentText).toBe('MINE\n');
    expect(workspace.state.save?.status).toBe('failed');

    expect(await workspace.save(at('a', 3), question => question.includes('changed'))).toBeTrue();
    expect(store.now['g/rules/a.liger']).toBe('MINE\n');
  });

  it('still asks when the rule set moved on to the copy that has the other version', async () => {
    workspace.edit(at('a', 3), 'A2\n');
    workspace.edit(at('b', 3), 'MINE\n');
    store.put('g/rules/b.liger', 'THEIRS\n');
    await workspace.save(at('a', 3), never);

    const asked = jasmine.createSpy('asked').and.returnValue(false);
    expect(await workspace.save(at('b', 5), asked)).toBeFalse();
    expect(asked).toHaveBeenCalledTimes(1);
    expect(store.now['g/rules/b.liger']).toBe('THEIRS\n');
  });

  it('asks when the revision it was opened at has left the history', async () => {
    store.put('g/rules/b.liger', 'other\n');
    store.gone.add(3);
    workspace.edit(at('a', 3), 'A2\n');
    const asked = jasmine.createSpy('asked').and.returnValue(true);
    expect(await workspace.save(at('a', 3), asked)).toBeTrue();
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('writes nothing when the store has the text already (a restored session\'s)', async () => {
    store.put('g/rules/a.liger', 'A2\n');
    workspace.edit(at('a', 3), 'A2\n');
    expect(await workspace.save(at('a', 3), never)).toBeTrue();
    expect(store.writes).toEqual([]);
    expect(workspace.hasEdits).toBeFalse();
  });

  it('keeps the edit and says why when the store refuses or is down', async () => {
    files.writeStored.and.returnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    workspace.edit(at('a', 3), 'A2\n');
    expect(await workspace.save(at('a', 3), never)).toBeFalse();
    expect(workspace.hasEdits).toBeTrue();
    expect(workspace.state.save?.message).toContain('not reachable');
  });

  it('keeps a file\'s Windows line ends, which the editor drops', async () => {
    store.now['g/rules/a.liger'] = 'A\r\nB\r\n';
    workspace.open(config(3));
    workspace.edit(at('a', 3), 'A\nC\n');
    await workspace.save(at('a', 3), never);
    expect(store.now['g/rules/a.liger']).toBe('A\r\nC\r\n');
    expect(workspace.hasEdits).toBeFalse();
  });

  it('restores a session\'s texts and left-out files though LiGER lists files absolutely', () => {
    // As live: the config is asked for as "./grammar_store_cache/…", its files come back as
    // "/…/liger/./grammar_store_cache/…", and the session's were rebased onto the former.
    const list = files.listConfig;
    files.listConfig = (path: string) => {
      const tree = list(path);
      tree.subscribe((t: any) => t.sections[0].files.forEach((f: any) => f.path = `/Users/me/liger/${f.path}`));
      return tree;
    };
    workspace.open(config(3), { [at('a', 3)]: 'SAVED\n', [at('b', 3)]: 'B\n' }, 'selected', [at('b', 3)]);

    expect(workspace.state.error).toBeNull();
    expect(workspace.state.documents[`/Users/me/liger/${at('a', 3)}`].currentText).toBe('SAVED\n');
    expect(workspace.state.excluded).toEqual([`/Users/me/liger/${at('b', 3)}`]);
  });

  it('reload reads the store\'s current revision and drops edits', async () => {
    store.put('g/rules/a.liger', 'SYNCED\n');
    workspace.edit(at('b', 3), 'B2\n');
    workspace.reload();
    await new Promise(resolve => setTimeout(resolve));
    expect(workspace.state.documents[at('a', 4)].loadedText).toBe('SYNCED\n');
    expect(workspace.hasEdits).toBeFalse();
  });

  it('a file outside the store cannot be saved', async () => {
    expect(workspace.isStored('./liger_resources/rules/x.liger')).toBeFalse();
    expect(workspace.isStored(at('a', 3))).toBeTrue();
  });
});
