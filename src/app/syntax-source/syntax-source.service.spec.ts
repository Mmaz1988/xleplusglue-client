import { SyntaxSource, XLE_SOURCE } from '../models/models';
import { SyntaxSourceService, sameSource, stanzaModelOf } from './syntax-source.service';
import { udGrammarPath } from '../liger-workspace/grammar-store-ref';

describe('SyntaxSourceService', () => {
  let service: SyntaxSourceService;
  let switched: SyntaxSource[];

  beforeEach(() => {
    service = new SyntaxSourceService();
    switched = [];
    service.switched$.subscribe(source => switched.push(source));
  });

  it('starts with XLE and names it, with the default analysis limit, in requests', () => {
    expect(service.source).toEqual(XLE_SOURCE);
    expect(service.parserSelection()).toEqual({ kind: 'xle', maxAnalyses: 100 });
    expect(service.recorded()).toBeUndefined();
  });

  it('sends the analysis limit with XLE requests, takes only whole numbers of at least 1, '
    + 'and starts no new session', () => {
    expect(service.setMaxAnalyses(5)).toBeTrue();
    expect(service.parserSelection()).toEqual({ kind: 'xle', maxAnalyses: 5 });

    for (const bad of [0, -3, 2.5, NaN, null, '7']) {
      expect(service.setMaxAnalyses(bad)).toBeFalse();
    }
    expect(service.maxAnalyses).toBe(5);
    expect(switched).toEqual([]);
  });

  it('switching kind is a switch; changing the model within UD is not', () => {
    expect(service.select({ kind: 'ud', model: 'en' })).toBeNull();
    expect(service.select({ kind: 'ud', model: 'de' })).toBeNull();
    expect(service.select(XLE_SOURCE)).toBeNull();

    expect(switched).toEqual([{ kind: 'ud', model: 'en' }, XLE_SOURCE]);
  });

  it('names the UD model in requests and in what a session records', () => {
    service.select({ kind: 'ud', model: 'en' });

    expect(service.parserSelection()).toEqual({ kind: 'ud', model: 'en' });
    expect(service.recorded()).toEqual({ kind: 'ud', model: 'en' });
  });

  it('refuses a switch a view cannot take now, and says why', () => {
    let busy = true;
    const remove = service.addSwitchGuard(() => busy ? 'run in progress' : null);

    expect(service.select({ kind: 'ud', model: 'en' })).toBe('run in progress');
    expect(service.source).toEqual(XLE_SOURCE);

    busy = false;
    expect(service.select({ kind: 'ud', model: 'en' })).toBeNull();
    busy = true;
    // A model change within UD resets nothing, so nothing guards it.
    expect(service.select({ kind: 'ud', model: 'de' })).toBeNull();
    remove();
    expect(service.select(XLE_SOURCE)).toBeNull();
    expect(switched.length).toBe(2);
  });

  it('a restore sets the parser without a switch; anything but a UD model is XLE', () => {
    const kinds: string[] = [];
    service.kind$.subscribe(kind => kinds.push(kind));

    service.restore({ kind: 'ud', model: 'en' });
    expect(service.source).toEqual({ kind: 'ud', model: 'en' });
    service.restore(undefined);
    expect(service.source).toEqual(XLE_SOURCE);
    service.restore({ kind: 'ud', model: '' } as any);
    expect(service.source).toEqual(XLE_SOURCE);

    expect(switched).toEqual([]);
    expect(kinds).toEqual(['xle', 'ud', 'xle']);
  });

  it('offers UD only with an installed model', () => {
    expect(service.udAvailable).toBeFalse();
    service.setUdModels([{ id: 'en', language: 'English', package: 'combined' }]);
    expect(service.udAvailable).toBeTrue();
    service.setUdModels(null, 'not reachable');
    expect(service.udAvailable).toBeFalse();
    expect(service.udError).toBe('not reachable');
  });

  it('compares sources and finds a model\'s config folder', () => {
    expect(sameSource(undefined, XLE_SOURCE)).toBeTrue();
    expect(sameSource({ kind: 'ud', model: 'en' }, { kind: 'ud', model: 'de' })).toBeFalse();
    expect(udGrammarPath('en')).toBe('store:grammars/ud/en');
  });

  it('a UD folder parses with the Stanza model it is named after: en-toy with en', () => {
    expect(stanzaModelOf('en', ['en', 'de'])).toBe('en');
    expect(stanzaModelOf('en-toy', ['en', 'de'])).toBe('en');
    expect(stanzaModelOf('zh-hans-toy', ['zh', 'zh-hans'])).toBe('zh-hans');
    expect(stanzaModelOf('en-toy', [])).toBe('en');  // Stanza not there: the name up to its hyphen

    service.setUdModels([{ id: 'en', language: 'English' } as any]);
    service.restore({ kind: 'ud', model: 'en-toy' });
    expect(service.stanzaModel).toBe('en');
    expect(service.parserSelection()).toEqual({ kind: 'ud', model: 'en' });
    expect(service.recorded()).toEqual({ kind: 'ud', model: 'en-toy' });  // the session keeps its rules
  });
});
