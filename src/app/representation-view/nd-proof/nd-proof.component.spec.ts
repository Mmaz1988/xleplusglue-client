import { ComponentFixture, TestBed } from '@angular/core/testing';
import { GswbProofNode } from '../../models/models';
import { NdProofComponent } from './nd-proof.component';

const leaf = (glue: string): GswbProofNode => ({ rule: null, glue, meaning: `m-${glue}`, shortMeaning: 'm', premises: [] });
const PROOF: GswbProofNode = { rule: 'E', glue: 'f', meaning: 'done', shortMeaning: 'd', premises: [
  { rule: 'E', glue: '(g -o f)', meaning: 'inner', shortMeaning: 'i', premises: [leaf('a'), leaf('b')] }, leaf('g')] };
const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

describe('NdProofComponent', () => {
  let fixture: ComponentFixture<NdProofComponent>;
  const all = (selector: string) => Array.from(fixture.nativeElement.querySelectorAll(selector)) as SVGElement[];
  const steps = () => all('.step').map(step => step.lastChild!.parentElement!.textContent!);
  const viewport = () => fixture.nativeElement.querySelector('.viewport') as HTMLElement;
  const transform = () => (fixture.nativeElement.querySelector('.content') as HTMLElement).style.transform;

  beforeEach(async () => {
    fixture = TestBed.createComponent(NdProofComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.nativeElement.style.width = '600px';
    fixture.componentRef.setInput('proofs', [PROOF]);
    fixture.detectChanges();
    await frame();
  });
  afterEach(() => { fixture.destroy(); fixture.nativeElement.remove(); });

  it('draws every step, in the style chosen on the pane', () => {
    expect(steps().length).toBe(5);
    expect(steps().some(step => step.endsWith('inner : (g ⊸ f)'))).toBeTrue();
    const chosen: string[] = [];
    fixture.componentInstance.ndStyleChange.subscribe(style => chosen.push(style));
    const select = fixture.nativeElement.querySelector('select') as HTMLSelectElement;
    expect(select.value).toBe('full');
    select.value = 'none';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(all('.meaning').length).toBe(0);
    expect(chosen).toEqual(['none']);
  });

  it('folds and unfolds at an inference line, keeping the step in place on screen', () => {
    const inner = () => all('.step').find(step => step.textContent!.endsWith('inner : (g ⊸ f)'))!.getBoundingClientRect();
    const before = inner();
    const line = () => all('.inference').find(g => Math.abs(g.getBoundingClientRect().bottom - inner().top) < 12
      && g.getBoundingClientRect().left < inner().right)!;
    line().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    expect(steps().length).toBe(3);
    expect(all('.inference.folded circle.fold-dot').length).toBe(3);
    expect(Math.abs(inner().left - before.left)).toBeLessThan(1);
    expect(Math.abs(inner().top - before.top)).toBeLessThan(1);

    const unfold = fixture.nativeElement.querySelector('button[pane-actions]') as HTMLButtonElement;
    unfold.click();
    fixture.detectChanges();
    expect(steps().length).toBe(5);
    expect(all('circle.fold-dot').length).toBe(0);
    expect(fixture.nativeElement.querySelector('button[pane-actions]')).toBeNull();
  });

  it('stays where the user moved it while what lights up changes', async () => {
    fixture.componentInstance.pane!.moveBy(-40, -30);
    const moved = transform();
    for (const sources of [[1], [2, 3], []]) {
      fixture.componentRef.setInput('linked', { c: new Set(), f: new Set(), words: new Set(), sources: new Set(sources) });
      fixture.detectChanges();
      await frame();
      expect(transform()).toBe(moved);
    }
    fixture.componentRef.setInput('linked', null);
    fixture.detectChanges();
    await frame();
    expect(transform()).toBe(moved);
  });

  it('draws partial proofs below each other, folded separately', () => {
    fixture.componentRef.setInput('proofs', [PROOF, PROOF]);
    fixture.detectChanges();
    expect(all('svg').length).toBe(2);
    fixture.componentInstance.toggle(1, fixture.componentInstance.layouts[1].lines[0]);
    fixture.detectChanges();
    expect(fixture.componentInstance.layouts.map(layout => layout.texts.length)).toEqual([5, 1]);
  });

  it('zooms with the wheel at the pointer, without scrolling the page', () => {
    const box = viewport().getBoundingClientRect();
    const before = transform();
    const wheel = new WheelEvent('wheel', { deltaY: -200, clientX: box.left + 50, clientY: box.top + 50, cancelable: true, bubbles: true });
    viewport().dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBeTrue();
    expect(transform()).not.toBe(before);
  });
});
