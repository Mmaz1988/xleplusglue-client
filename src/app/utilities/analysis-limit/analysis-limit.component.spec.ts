import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AnalysisLimitComponent } from './analysis-limit.component';
import { SyntaxSourceService } from '../../syntax-source/syntax-source.service';

describe('AnalysisLimitComponent', () => {
  let fixture: ComponentFixture<AnalysisLimitComponent>;
  let syntaxSource: SyntaxSourceService;

  const input = (): HTMLInputElement | null => fixture.nativeElement.querySelector('input');

  const enter = (value: string): void => {
    input()!.value = value;
    input()!.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ declarations: [AnalysisLimitComponent] });
    fixture = TestBed.createComponent(AnalysisLimitComponent);
    syntaxSource = TestBed.inject(SyntaxSourceService);
    fixture.detectChanges();
  });

  it('shows the shared limit while parsing with XLE, and nothing with UD', () => {
    expect(input()?.value).toBe('100');

    syntaxSource.select({ kind: 'ud', model: 'en' });
    fixture.detectChanges();

    expect(input()).toBeNull();
  });

  it('sets the limit every view sends, and says so', () => {
    const changed: number[] = [];
    fixture.componentInstance.changed.subscribe(value => changed.push(value));

    enter('7');

    expect(syntaxSource.maxAnalyses).toBe(7);
    expect(syntaxSource.parserSelection()).toEqual({ kind: 'xle', maxAnalyses: 7 });
    expect(changed).toEqual([7]);
  });

  it('does not take a limit LiGER would refuse, and shows the last valid one again', () => {
    enter('0');
    expect(syntaxSource.maxAnalyses).toBe(100);
    expect(input()!.value).toBe('100');

    enter('2.5');
    expect(syntaxSource.maxAnalyses).toBe(100);
    expect(input()!.value).toBe('100');
  });
});
