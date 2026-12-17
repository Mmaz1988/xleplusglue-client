import { ParserRulesMismatch, parseErrorText, parserRulesMismatch } from './parser-rules-match';

describe('parserRulesMismatch', () => {
  const text = (...files: string[]) => files.map(file => `// ===== ${file} =====\n#a X #b ==> #a Y #b.\n\n`).join('');
  const UD = '/Users/u/liger/./grammar_store_cache/grammars/r92/ud/en/liger/semantics/ud.liger';
  const XLE = '/Users/u/liger/./grammar_store_cache/grammars/r92/dev/g/liger/semantics.liger';
  const OLD_UD = '/Users/u/liger/./grammars/ud/en/liger/semantics/ud.liger';

  it('refuses the other parser\'s rules, from a store copy or an older session\'s disk path', () => {
    expect(parserRulesMismatch(text(UD, UD), false)).toContain('parses with XLE');
    expect(parserRulesMismatch(text(OLD_UD), false)).toContain('parses with XLE');
    expect(parserRulesMismatch(text(XLE), true)).toContain('parses with UD');
  });

  it('accepts the parser\'s own rules, with files of the other among them', () => {
    expect(parserRulesMismatch(text(UD), true)).toBeNull();
    expect(parserRulesMismatch(text(XLE), false)).toBeNull();
    expect(parserRulesMismatch(text(UD, XLE), true)).toBeNull();
    expect(parserRulesMismatch(text(UD, XLE), false)).toBeNull();
  });

  it('lets rules through that name no file of the grammars', () => {
    for (const ud of [true, false]) {
      expect(parserRulesMismatch('--replace(true);\n#a X #b ==> #a Y #b.', ud)).toBeNull();
      expect(parserRulesMismatch(text('/elsewhere/rules.liger'), ud)).toBeNull();
      expect(parserRulesMismatch(null, ud)).toBeNull();
    }
  });

  it('shows a refusal\'s reason, and a view\'s own text for other errors', () => {
    expect(parseErrorText(new ParserRulesMismatch('why'), 'generic')).toBe('why');
    expect(parseErrorText(new Error('HTTP 500'), 'generic')).toBe('generic');
  });
});
