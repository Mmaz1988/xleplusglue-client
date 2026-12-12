import { convertToParamMap } from '@angular/router';
import { analysisLinkOf } from './analysis-link';

describe('analysisLinkOf', () => {
  it('needs a sentence and a grammar of the store', () => {
    const link = { sentence: 'Is it? A&B.', grammar: 'store:grammars/dev/toy.lfg' };
    expect(analysisLinkOf(convertToParamMap(link))).toEqual(link);
    expect(analysisLinkOf(convertToParamMap({}))).toBeNull();
    expect(analysisLinkOf(convertToParamMap({ ...link, sentence: ' ' }))).toBeNull();
    expect(analysisLinkOf(convertToParamMap({ ...link, grammar: '/etc/toy.lfg' }))).toBeNull();
    expect(analysisLinkOf(undefined)).toBeNull();
  });
});
