import { ComponentFixture, TestBed } from '@angular/core/testing';
import { GswbProofNode, LigerStructure } from '../models/models';
import { RepresentationViewComponent } from './representation-view.component';
import { SentenceSyntax } from './representations';
import { A_DOG_BARKED } from './syntax/a-dog-barked.fixture';
import { XlePrologStore } from './xle-prolog-store.service';

/** The path linking reads from the meaning constructor with SYN-ID i2 to the c-structure nodes of "dog". */
const DOG = { constraints: [['g27', 'SYN-ID', 'i2'], ['g26', 'in_set', 'g27'], ['g25', 'GLUE', 'g26'], ['f24', 'g::', 'g25'], ['c31', 'cproj', 'f24'], ['c32', 'cproj', 'f24']]
  .map(([sourceNode, relationLabel, targetNode]) => ({ sourceNode, relationLabel, targetNode })), annotations: [], choiceSpace: {} } as LigerStructure;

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
  const panes = (available = true) => (all('.thumbnail > button') as HTMLButtonElement[]).filter(button => button.disabled !== available).map(button => button.textContent);
  const open = (label: string) => {
    all('.thumbnail > button, .grid-choice, .layers-choice').find(button => button.textContent === label)!.click();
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
    expect(all('.shown app-c-structure svg').length).toBe(2);
    open('F-structure');
    expect(all('.shown app-f-structure .side-by-side > .structure').length).toBe(2);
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
    expect(all('.shown app-dependencies svg .word').map(word => word.textContent)).toEqual(['Run']);
  });

  it('says why a sentence has no c- and f-structure', () => {
    spyOn(console, 'error');
    show([sentence(3)]);
    expect(all('.note')[0].textContent).toContain('parsed again');
    show([sentence(1), sentence(2, 'S1')]);
    expect(all('.note')[0].textContent).toContain('Sentence 2');
    expect(all('.shown app-c-structure svg').length).toBe(1);
  });

  it('greys out what is not there yet, and comes back to the pane chosen', () => {
    show([]);
    expect(panes(false)).toEqual(['C-structure', 'F-structure', 'Composition', 'Semantics']);
    expect(all('.note').length).toBe(0);

    const proof: GswbProofNode = { rule: null, glue: 'f_t', meaning: 'bark', shortMeaning: 'bark', premises: [] };
    show([sentence(1)], [proof], '<svg width="20" height="10"><text>bark</text></svg>');
    expect(panes(false)).toEqual([]);
    open('Composition');
    expect(all('.shown app-nd-proof .step').length).toBe(1);
    open('Semantics');
    expect(all('.shown app-drs svg').length).toBe(1);

    show([sentence(1)]);
    expect(all('.shown app-c-structure').length).toBe(1);
    show([sentence(1)], null, 'some(x, dog(x))');
    expect(all('.shown app-drs pre')[0].textContent).toBe('some(x, dog(x))');
  });

  it('draws each pane small above, and in the grid those not left out', () => {
    show([sentence(1)], null, '<svg width="20" height="10"></svg>');
    expect(all('.miniature app-c-structure svg').length).toBe(1);
    expect(all('.miniature app-drs svg').length).toBe(1);
    expect(all('.miniature app-nd-proof').length).toBe(0);
    const shown = () => all('.shown section').map(section => section.getAttribute('aria-label'));
    expect(shown()).toEqual(['C-structure']);

    open('Grid');
    expect(shown()).toEqual(['C-structure', 'F-structure', 'Semantics']);
    expect((all('.shown section') as HTMLElement[]).map(section => section.style.gridColumn)).toEqual(['span 3', 'span 3', 'span 6']);
    open('C-structure');
    open('F-structure');
    open('Semantics'); // the last one stays
    expect(shown()).toEqual(['Semantics']);
    open('F-structure');
    expect(shown()).toEqual(['F-structure', 'Semantics']);
    open('Grid');
    expect(shown()).toEqual(['C-structure']);
  });

  it('writes f-structures and proofs compactly in the grid, each mode keeping its own choice', () => {
    const proof: GswbProofNode = { rule: null, glue: 'f_t', meaning: 'bark', shortMeaning: 'bark', premises: [] };
    show([sentence(1)], [proof]);
    const chosen = (pane: string) => (fixture.nativeElement.querySelector(`.shown ${pane} select`) as HTMLSelectElement).value;
    const pick = (pane: string, value: string) => {
      const select = fixture.nativeElement.querySelector(`.shown ${pane} select`) as HTMLSelectElement;
      select.value = value;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    const attributes = () => all('.shown app-f-structure .name').map(name => name.textContent);

    open('F-structure');
    expect(chosen('app-f-structure')).toBe('default');
    expect(attributes()).toContain('TENSE');
    open('Composition');
    expect(chosen('app-nd-proof')).toBe('full');
    expect(all('.shown app-nd-proof .meaning').length).toBe(1);

    open('Grid');
    expect(chosen('app-f-structure')).toBe('preds');
    expect(attributes()).not.toContain('TENSE');
    expect(chosen('app-nd-proof')).toBe('none');
    expect(all('.shown app-nd-proof .meaning').length).toBe(0);
    pick('app-nd-proof', 'reduced');

    open('Grid');
    expect(chosen('app-nd-proof')).toBe('full');
    open('Grid');
    expect(chosen('app-nd-proof')).toBe('reduced');
    expect(chosen('app-f-structure')).toBe('preds');
  });

  it('lights up in the other panes what the mouse is on in one', () => {
    const leaf = (glue: string, sourceIndex: number): GswbProofNode => ({ rule: null, glue, meaning: glue, shortMeaning: glue, sourceIndex, premises: [] });
    const proof: GswbProofNode = { rule: 'E', glue: 'f_t', meaning: 'm', shortMeaning: 'm', premises: [leaf('a', 1), leaf('dog', 2)] };
    show([sentence(1, 'S0', DOG)], [proof]);
    open('Grid');
    const lit = (pane: string) => all(`.shown ${pane} rect.link, .shown ${pane} .matrix.linked`).length;
    expect(lit('app-c-structure')).toBe(0);

    const dog = all('.shown app-nd-proof text.step').find(text => text.textContent!.includes('dog'))!;
    dog.dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();
    expect(lit('app-c-structure')).toBe(1); // "dog" under its folded N
    expect(lit('app-f-structure')).toBe(1);
    expect(lit('app-nd-proof')).toBe(1);

    dog.dispatchEvent(new MouseEvent('mouseleave'));
    fixture.detectChanges();
    expect(lit('app-c-structure') + lit('app-f-structure') + lit('app-nd-proof')).toBe(0);

    all('.shown app-c-structure text.word').find(text => text.textContent === 'dog')!.dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();
    expect(lit('app-nd-proof')).toBe(1);
  });

  it('keeps a folded proof step folded while the mouse moves over the proof', () => {
    const leaf = (glue: string, sourceIndex: number): GswbProofNode => ({ rule: null, glue, meaning: glue, shortMeaning: glue, sourceIndex, premises: [] });
    const inner: GswbProofNode = { rule: 'E', glue: 'g_t', meaning: 'n', shortMeaning: 'n', premises: [leaf('a', 1), leaf('dog', 2)] };
    const proof: GswbProofNode = { rule: 'E', glue: 'f_t', meaning: 'm', shortMeaning: 'm', premises: [inner, leaf('barked', 3)] };
    show([sentence(1, 'S0', DOG)], [proof]);
    open('Composition');
    const folded = () => all('.shown app-nd-proof .inference.folded').length;
    const inference = all('.shown app-nd-proof .inference');
    inference[inference.length - 1].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    expect(folded()).toBe(1);
    for (const step of all('.shown app-nd-proof text.step')) {
      step.dispatchEvent(new MouseEvent('mouseenter'));
      fixture.detectChanges();
      step.dispatchEvent(new MouseEvent('mouseleave'));
      fixture.detectChanges();
    }
    expect(folded()).toBe(1);
  });

  it('links the referents and conditions of a DRS by their source index', () => {
    const leaf = (glue: string, sourceIndex: number): GswbProofNode => ({ rule: null, glue, meaning: glue, shortMeaning: glue, sourceIndex, premises: [] });
    const proof: GswbProofNode = { rule: 'E', glue: 'f_t', meaning: 'm', shortMeaning: 'm', premises: [leaf('a', 1), leaf('dog', 2)] };
    const drs = '<svg width="80" height="60"><text><tspan data-src="1">x1</tspan>, x2</text>'
      + '<g data-src="2"><text>dog(x1)</text></g><text>now(x2)</text></svg>';
    show([sentence(1, 'S0', DOG)], [proof], drs);
    open('Grid');
    const lit = () => all('.shown app-drs .linked').map(element => element.textContent);

    const dog = all('.shown app-nd-proof text.step').find(text => text.textContent!.includes('dog'))!;
    dog.dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();
    expect(lit()).toEqual(['dog(x1)']);
    dog.dispatchEvent(new MouseEvent('mouseleave'));
    fixture.detectChanges();
    expect(lit()).toEqual([]);

    const condition = fixture.nativeElement.querySelector('.shown app-drs g[data-src="2"] text') as Element;
    condition.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    fixture.detectChanges();
    expect(all('.shown app-c-structure rect.link').length).toBe(1);
    expect(all('.shown app-nd-proof rect.link').length).toBe(1);
    expect(lit()).toEqual(['dog(x1)']);

    (fixture.nativeElement.querySelector('.shown app-drs svg > text:last-child') as Element).dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    fixture.detectChanges();
    expect(lit()).toEqual([]);
  });

  it('shows the panes as layers in space, with lines between what links', async () => {
    const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const leaf = (glue: string, sourceIndex: number): GswbProofNode => ({ rule: null, glue, meaning: glue, shortMeaning: glue, sourceIndex, premises: [] });
    const proof: GswbProofNode = { rule: 'E', glue: 'f_t', meaning: 'm', shortMeaning: 'm', premises: [leaf('a', 1), leaf('dog', 2)] };
    show([sentence(1, 'S0', DOG)], [proof], '<svg width="80" height="60"><g data-src="2"><text>dog(x1)</text></g></svg>');
    open('3D');
    const titles = () => all('app-layers-3d .layer h4').map(title => title.textContent);
    expect(titles()).toEqual(['C-structure', 'F-structure', 'Composition', 'Semantics']);
    expect(all('.shown').length).toBe(0);

    all('app-layers-3d .layer h4')[0].click();
    fixture.detectChanges();
    expect(titles()).toEqual(['F-structure', 'Composition', 'Semantics', 'C-structure']);

    const lines = (kind: string) => all(`app-layers-3d svg.lines line.${kind}`).length;
    const dog = all('app-layers-3d app-nd-proof text.step').find(text => text.textContent!.includes('dog'))!;
    dog.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    dog.dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();
    await frame();
    // To "dog" in the c-structure, its f-structure and the DRS condition.
    expect(lines('pointing')).toBe(3);

    const select = fixture.nativeElement.querySelector('app-layers-3d select') as HTMLSelectElement;
    select.value = 'phi';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    await frame();
    expect(lines('pointing')).toBe(0);
    expect(lines('phi')).toBeGreaterThan(5);

    open('3D');
    expect(all('app-layers-3d').length).toBe(0);
    expect(all('.shown section').length).toBe(1);
  });
});
