import { ComponentFixture, TestBed } from '@angular/core/testing';
import { GswbProofNode, LigerStructure } from '../models/models';
import { RepresentationViewComponent } from './representation-view.component';
import { SentenceSyntax } from './representations';
import { A_DOG_BARKED } from './syntax/a-dog-barked.fixture';
import { XlePrologStore } from './xle-prolog-store.service';

const UD = { constraints: [['w1', 'TEXT', 'Run'], ['w1', 'UPOS', 'VERB'], ['w0', 'ROOT', 'w1']]
  .map(([sourceNode, relationLabel, targetNode]) => ({ sourceNode, relationLabel, targetNode })), annotations: [], choiceSpace: {} } as LigerStructure;
const sentence = (n: number, synId = 'S0', structure: LigerStructure | null = null): SentenceSyntax => ({ sentenceId: `sentence-${n}`, synId, structure });

describe('RepresentationViewComponent', () => {
  let fixture: ComponentFixture<RepresentationViewComponent>;
  const all = (selector: string) => Array.from(fixture.nativeElement.querySelectorAll(selector)) as HTMLElement[];
  const show = (sentences: SentenceSyntax[], proofs: GswbProofNode[] | null = null, semantics: string | null = null) => {
    fixture.componentRef.setInput('representations', { sentences, proofs, semantics });
    fixture.detectChanges();
  };
  const panes = (available = true) => (all('.panes button') as HTMLButtonElement[]).filter(button => button.disabled !== available).map(button => button.textContent);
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

  it('says why a sentence has no c- and f-structure', () => {
    spyOn(console, 'error');
    show([sentence(3)]);
    expect(all('.note')[0].textContent).toContain('parsed again');
    show([sentence(1), sentence(2, 'S1')]);
    expect(all('.note')[0].textContent).toContain('Sentence 2');
    expect(all('app-c-structure svg').length).toBe(1);
  });

  it('greys out what is not there yet, and comes back to the pane chosen', () => {
    show([]);
    expect(panes(false)).toEqual(['C-structure', 'F-structure', 'Composition', 'Semantics']);
    expect(all('.note').length).toBe(0);

    const proof: GswbProofNode = { rule: null, glue: 'f_t', meaning: 'bark', shortMeaning: 'bark', premises: [] };
    show([sentence(1)], [proof], '<svg width="20" height="10"><text>bark</text></svg>');
    expect(panes(false)).toEqual([]);
    open('Composition');
    expect(all('app-nd-proof .step').length).toBe(1);
    open('Semantics');
    expect(all('app-drs svg').length).toBe(1);

    show([sentence(1)]);
    expect(all('app-c-structure').length).toBe(1);
    show([sentence(1)], null, 'some(x, dog(x))');
    expect(all('app-drs pre')[0].textContent).toBe('some(x, dog(x))');
  });
});
