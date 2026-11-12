import { ComponentFixture, TestBed } from '@angular/core/testing';

import { InferenceResultComponent } from './inference-result.component';
import { ReportHighlightService } from '../report-highlight.service';

describe('InferenceResultComponent', () => {
  let component: InferenceResultComponent;
  let fixture: ComponentFixture<InferenceResultComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [InferenceResultComponent]
    });
    fixture = TestBed.createComponent(InferenceResultComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('draws only the tints the sidebar switches leave on', () => {
    const highlights = TestBed.inject(ReportHighlightService);
    const block = () => fixture.nativeElement.querySelector('.inf-block') as HTMLElement;
    try {
      component.ambiguousSentences = ['S1'];
      component.readingCount = { sent: 3, total: 40 };
      fixture.detectChanges();
      expect(block().classList).toContain('sentences-ambiguous-block');

      highlights.set('ambiguousSource', false);
      fixture.detectChanges();
      expect(block().classList).not.toContain('sentences-ambiguous-block');
      expect(block().classList).toContain('ambiguous-block');

      highlights.set('ambiguous', false);
      fixture.detectChanges();
      expect(block().classList).not.toContain('ambiguous-block');
    } finally {
      highlights.set('ambiguous', true);
      highlights.set('ambiguousSource', true);
    }
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('is tinted yellow while the next run would send more than one reading', () => {
    const block = () => fixture.nativeElement.querySelector('.inf-block') as HTMLElement;
    component.readingCount = { sent: 3, total: 40 };
    fixture.detectChanges();
    expect(block().classList).toContain('ambiguous-block');
    expect(block().title).toContain('3 of 40');

    component.readingCount = { sent: 1, total: 40 };
    fixture.detectChanges();
    expect(block().classList).not.toContain('ambiguous-block');

    component.readingCount = null;
    fixture.detectChanges();
    expect(block().classList).not.toContain('ambiguous-block');
    expect(block().hasAttribute('title')).toBeFalse();
  });

  it('is tinted orange, not yellow, while a sentence has several selected parses', () => {
    const block = () => fixture.nativeElement.querySelector('.inf-block') as HTMLElement;
    component.readingCount = { sent: 3, total: 40 };
    component.ambiguousSentences = ['Every dog barked.'];
    fixture.detectChanges();
    expect(block().classList).toContain('sentences-ambiguous-block');
    expect(block().classList).not.toContain('ambiguous-block');
    expect(block().title).toContain('Every dog barked.');

    component.ambiguousSentences = [];
    fixture.detectChanges();
    expect(block().classList).not.toContain('sentences-ambiguous-block');
    expect(block().classList).toContain('ambiguous-block');
  });
});
