import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LigerStructure, SentenceAnalysis, SequenceAnalysis } from '../models/models';
import { RepresentationViewComponent } from './representation-view.component';
import { SentenceSyntax, sentencesOfSequence } from './sentence-syntax';
import { A_DOG_BARKED } from './syntax/a-dog-barked.fixture';
import { XlePrologStore } from './xle-prolog-store.service';

const UD = { constraints: [['w1', 'TEXT', 'Run'], ['w1', 'UPOS', 'VERB'], ['w0', 'ROOT', 'w1']]
  .map(([sourceNode, relationLabel, targetNode]) => ({ sourceNode, relationLabel, targetNode })), annotations: [], choiceSpace: {} } as LigerStructure;
const sentence = (n: number, synId = 'S0', structure: LigerStructure | null = null): SentenceSyntax => ({ sentenceId: `sentence-${n}`, synId, structure });

describe('RepresentationViewComponent', () => {
  let fixture: ComponentFixture<RepresentationViewComponent>;
  const all = (selector: string) => Array.from(fixture.nativeElement.querySelectorAll(selector)) as HTMLElement[];
  const show = (sentences: SentenceSyntax[]) => {
    fixture.componentRef.setInput('sentences', sentences);
    fixture.detectChanges();
  };
  const panes = () => all('.panes button').map(button => button.textContent);
  const open = (label: string) => {
    all('.panes button').find(button => button.textContent === label)!.click();
    fixture.detectChanges();
  };

  beforeEach(() => {
    TestBed.inject(XlePrologStore).put('sentence-1', { S0: A_DOG_BARKED });
    TestBed.inject(XlePrologStore).put('sentence-2', { S0: A_DOG_BARKED, S1: 'broken' });
    fixture = TestBed.createComponent(RepresentationViewComponent);
  });

  it('shows c- and f-structure of an XLE parse, side by side for a sequence', () => {
    show([sentence(1), sentence(2)]);
    expect(panes()).toEqual(['C-structure', 'F-structure']);
    expect(all('app-c-structure svg').length).toBe(2);
    open('F-structure');
    expect(all('app-f-structure .side-by-side > .structure').length).toBe(2);
    expect(all('.note').length).toBe(0);
  });

  it('opens a word\'s morphemes on a click and lights up the structure an index names', () => {
    show([sentence(1)]);
    expect(all('svg text').some(text => text.textContent!.includes('_BASE'))).toBeFalse();
    all('svg text.folded')[0].dispatchEvent(new MouseEvent('click'));
    fixture.detectChanges();
    expect(all('svg text').some(text => text.textContent!.includes('_BASE'))).toBeTrue();

    open('F-structure');
    expect(all('.matrix.lit').length).toBe(0);
    all('.reference')[0].dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();
    expect(all('.matrix.lit').length).toBe(1);
  });

  it('shows the dependencies of a UD parse', () => {
    show([sentence(1, 'S0', UD)]);
    expect(panes()).toEqual(['Dependencies']);
    expect(all('app-dependencies svg .word').map(word => word.textContent)).toEqual(['Run']);
  });

  it('says what is missing instead of showing nothing', () => {
    spyOn(console, 'error');
    show([]);
    expect(all('.note')[0].textContent).toContain('parse a sentence first');
    show([sentence(3)]);
    expect(all('.note')[0].textContent).toContain('parsed again');
    show([sentence(1), sentence(2, 'S1')]);
    expect(all('.note')[0].textContent).toContain('Sentence 2');
    expect(all('app-c-structure svg').length).toBe(1);
  });
});

describe('sentencesOfSequence', () => {
  const known = [1, 2].map(n => ({ id: `sentence-${n}`, syntax: [{ synId: 'S0', structure: UD }, { synId: 'S2' }] })) as unknown as SentenceAnalysis[];
  const sequence = { sentenceIds: ['sentence-1', 'sentence-2'] } as SequenceAnalysis;

  it('finds each sentence\'s own analysis in the sequence\'s syntax id', () => {
    const expected = [{ sentenceId: 'sentence-1', synId: 'S0', structure: UD }, { sentenceId: 'sentence-2', synId: 'S2', structure: null }];
    expect(sentencesOfSequence(sequence, 'S0+S2', known).map(item => ({ ...item, structure: item.structure ?? null }))).toEqual(expected);
    expect(sentencesOfSequence(sequence, 'sequence-1-S0+S2', known).map(item => item.synId)).toEqual(['S0', 'S2']);
    expect(sentencesOfSequence(sequence, 'S0', known)).toEqual([]);
  });
});
