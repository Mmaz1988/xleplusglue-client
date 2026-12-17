import { configsOfGrammar, configsWithoutGrammar, parseLigerConfig } from './liger-rule-sets';

describe('LiGER rule sets of a store', () => {
  it('reads the lists of a config as LiGER does', () => {
    expect(parseLigerConfig([
      '# a config', 'scope: .', '', 'semantics:   # before composition', '  - a.liger', "- 'b c.liger' # quoted",
      'pragmatics:', 'lexica: ["d.txt", e.txt]', 'other:', '  - not/one.liger'].join('\r\n')))
      .toEqual({ semantics: ['a.liger', 'b c.liger'], pragmatics: [], lexica: ['d.txt', 'e.txt'] });
  });

  it('gives a grammar the configs in its folder and in liger/ there, and leaves the others', () => {
    const paths = ['dev/x.lfg', 'dev/liger/x.liger.yaml', 'dev/sub/main.lfg.glue', 'dev/sub/s.liger.yml', 'dev/sub/liger/rules.yaml',
      'ud/en/liger/ud.liger.yaml'];
    expect(configsOfGrammar('dev/x.lfg', paths)).toEqual(['dev/liger/x.liger.yaml']);
    expect(configsOfGrammar('dev/sub/main.lfg.glue', paths)).toEqual(['dev/sub/s.liger.yml']);
    expect(configsOfGrammar('top.lfg', ['liger/t.liger.yaml'])).toEqual(['liger/t.liger.yaml']);
    expect(configsWithoutGrammar(paths, ['dev/x.lfg', 'dev/sub/main.lfg.glue'])).toEqual(['ud/en/liger/ud.liger.yaml']);
  });
});
