import {
  describeGrammar, formatStoreRef, grammarFilePath, isStoreRef, parseStoreRef, rebaseOntoCopy, storeCopyRootOf,
  storeRefOfCopy, storeRefOfDiskPath, udFolders,
} from './grammar-store-ref';
import { StoreCopyService } from './store-copy.service';

describe('grammar store references', () => {
  it('round-trips with and without a revision', () => {
    const pinned = { store: 'grammars', path: 'dev/lfgxdrt/main.lfg.glue', revision: 79 };
    expect(formatStoreRef(pinned)).toBe('store:grammars/dev/lfgxdrt/main.lfg.glue@r79');
    expect(parseStoreRef(formatStoreRef(pinned))).toEqual(pinned);
    const fresh = { ...pinned, revision: null };
    expect(parseStoreRef(formatStoreRef(fresh))).toEqual(fresh);
  });

  it('is told apart from disk paths', () => {
    expect(isStoreRef('./grammars/dev/x.lfg')).toBeFalse();
    expect(parseStoreRef('./grammars/dev/x.lfg')).toBeNull();
    expect(parseStoreRef('store:../x/y.lfg')).toBeNull();
    expect(grammarFilePath('./grammars/dev/x.lfg')).toBe('./grammars/dev/x.lfg');
  });

  it('maps to and from the copy LiGER parses', () => {
    expect(grammarFilePath('store:grammars/dev/x.lfg.glue@r7')).toBe('./grammar_store_cache/grammars/r7/dev/x.lfg.glue');
    expect(storeRefOfCopy('/srv/liger/./grammar_store_cache/grammars/r7/dev/x.lfg.glue'))
      .toEqual({ store: 'grammars', revision: 7, path: 'dev/x.lfg.glue' });
    expect(storeRefOfCopy('./grammars/dev/x.lfg.glue')).toBeNull();
  });

  it('reads well in a status line', () => {
    expect(describeGrammar('store:grammars/dev/x.lfg.glue@r7')).toBe('dev/x.lfg.glue (store grammars, r7)');
    expect(describeGrammar('store:grammars/dev/x.lfg.glue')).toBe('dev/x.lfg.glue (store grammars)');
    expect(describeGrammar('./grammars/dev/x.lfg')).toBe('./grammars/dev/x.lfg');
  });

  it('reads a disk grammar path as the same path in the store, a copy as its revision', () => {
    expect(storeRefOfDiskPath('./grammars/dev/x.lfg')).toEqual({ store: 'grammars', path: 'dev/x.lfg', revision: null });
    expect(storeRefOfDiskPath('/Users/me/liger/./grammars/dev/./x.lfg'))
      .toEqual({ store: 'grammars', path: 'dev/x.lfg', revision: null });
    expect(storeRefOfDiskPath('./grammar_store_cache/grammars/r4/dev/x.lfg'))
      .toEqual({ store: 'grammars', path: 'dev/x.lfg', revision: 4 });
    expect(storeRefOfDiskPath('./liger_resources/rules/r.txt')).toBeNull();
    expect(storeRefOfDiskPath('./grammars/../etc/x')).toBeNull();
    expect(storeRefOfDiskPath('store:grammars/dev/x.lfg')).toBeNull();
  });

  it('moves a session\'s LiGER files into the copy of the revision that loaded', () => {
    const root = './grammar_store_cache/grammars/r9';
    expect(rebaseOntoCopy('/srv/liger/./grammar_store_cache/grammars/r5/dev/g/liger/g.liger.yaml', root))
      .toBe('./grammar_store_cache/grammars/r9/dev/g/liger/g.liger.yaml');
    expect(rebaseOntoCopy('./grammars/dev/g/liger/g.liger.yaml', root + '/'))
      .toBe('./grammar_store_cache/grammars/r9/dev/g/liger/g.liger.yaml');
    expect(rebaseOntoCopy('./liger_resources/rules/r.txt', root)).toBeNull();
    expect(storeCopyRootOf('/srv/liger/grammar_store_cache/grammars/r9/dev/g/liger'))
      .toBe('/srv/liger/grammar_store_cache/grammars/r9');
    expect(storeCopyRootOf('./grammars/dev/g/liger')).toBeNull();
  });

  it('records the copy LiGER loaded, and its root', () => {
    const copies = new StoreCopyService();
    expect(copies.current).toBeNull();
    const copy = copies.loaded({ store: 'grammars', path: 'dev/g/main.lfg.glue', revision: 9 },
      '/srv/liger/./grammar_store_cache/grammars/r9/dev/g/main.lfg.glue');
    expect(copy.root).toBe('/srv/liger/./grammar_store_cache/grammars/r9');
    expect(copies.current).toBe(copy);
  });

  it('lists the UD folders that hold a LiGER config, not deleted ones or grammars', () => {
    const file = (deleted = false) => ({ kind: 'text', deleted } as any);
    expect(udFolders({ store: 'grammars', revision: 3, files: {
      'ud/en/liger/ud-lfgxdrt.liger.yaml': file(),
      'ud/en/liger/semantics/ud_lfgxdrt.liger': file(),
      'ud/en-toy/liger/ud-toy.liger.yaml': file(),
      'ud/old/liger/old.liger.yaml': file(true),
      'ud/notes/readme.txt': file(),
      'dev/liger/glue-basic-drt.liger.yaml': file(),
    } })).toEqual(['en', 'en-toy']);
  });
});
