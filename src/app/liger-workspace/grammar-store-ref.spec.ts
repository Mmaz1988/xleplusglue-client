import {
  describeGrammar, formatStoreRef, grammarFilePath, isStoreRef, parseStoreRef, storeRefOfCopy,
} from './grammar-store-ref';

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
});
