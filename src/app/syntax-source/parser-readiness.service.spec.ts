import { ParserReadinessService } from './parser-readiness.service';
import { SyntaxSourceService } from './syntax-source.service';

describe('ParserReadinessService', () => {
  let source: SyntaxSourceService;
  let readiness: ParserReadinessService;

  beforeEach(() => {
    source = new SyntaxSourceService();
    readiness = new ParserReadinessService(source);
  });

  it('with XLE: parsing waits for a grammar that loaded', () => {
    expect(readiness.blockedReason).toContain('No grammar is loaded');
    readiness.grammarLoading('store:grammars/dev/g.lfg.glue');
    expect(readiness.blockedReason).toBe('The grammar is still loading.');
    readiness.grammarFailed('store:grammars/dev/g.lfg.glue');
    expect(readiness.blockedReason).toContain('could not be loaded (dev/g.lfg.glue (store grammars))');
    readiness.grammarLoaded('store:grammars/dev/g.lfg.glue@r3');
    expect(readiness.blockedReason).toBeNull();
  });

  it("with UD: parsing waits for Stanza to list the session's model, whatever the XLE grammar", () => {
    readiness.grammarLoaded('store:grammars/dev/g.lfg.glue@r3');
    source.restore({ kind: 'ud', model: 'en' });  // a UD session opened while Stanza is not there
    expect(readiness.blockedReason).toContain('Stanza is not running or not installed');
    expect(readiness.blockedReason).toContain('Services page');
    source.setUdModels([{ id: 'de' } as any]);
    expect(readiness.blockedReason).toContain('Stanza has no model en');
    source.setUdModels([{ id: 'en' } as any]);
    expect(readiness.blockedReason).toBeNull();

    readiness.grammarFailed('store:grammars/ud/en');  // its LiGER files: UD parses all the same
    expect(readiness.blockedReason).toBeNull();
  });

  it('a UD rules folder such as en-toy is ready when Stanza lists the model it is named after', () => {
    source.restore({ kind: 'ud', model: 'en-toy' });
    expect(readiness.blockedReason).toContain('Stanza model en, rules en-toy');
    source.setUdModels([{ id: 'en' } as any]);
    expect(readiness.blockedReason).toBeNull();
  });
});
