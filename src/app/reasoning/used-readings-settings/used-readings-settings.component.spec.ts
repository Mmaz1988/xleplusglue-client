import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AnaphoraRankerSettingsComponent } from '../anaphora-ranker-settings/anaphora-ranker-settings.component';
import { ReadingSelection } from '../../reading-order';
import { UsedReadingsSettingsComponent } from './used-readings-settings.component';

describe('UsedReadingsSettingsComponent', () => {
  let fixture: ComponentFixture<UsedReadingsSettingsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({ declarations: [UsedReadingsSettingsComponent, AnaphoraRankerSettingsComponent] });
    fixture = TestBed.createComponent(UsedReadingsSettingsComponent);
  });

  const rankersShown = () => !!fixture.nativeElement.querySelector('app-anaphora-ranker-settings');

  it('shows the anaphora rankers only with the LM criterion', () => {
    fixture.componentInstance.selection = { criteria: ['surface'], filters: [], k: null };
    fixture.detectChanges();
    expect(rankersShown()).toBeFalse();

    fixture.componentInstance.selection = { criteria: ['surface', 'lm'], filters: [], k: null };
    fixture.detectChanges();
    expect(rankersShown()).toBeTrue();
  });

  it('emits the changed selection, normalized', () => {
    const emitted: ReadingSelection[] = [];
    fixture.componentInstance.selection = { criteria: ['surface'], filters: [], k: null };
    fixture.componentInstance.selectionChange.subscribe(selection => emitted.push(selection));

    fixture.componentInstance.toggleCriterion('lm');
    fixture.componentInstance.setTopK('0');

    expect(emitted[0].criteria).toEqual(['surface', 'lm']);
    expect(emitted[1].k).toBe(1);
  });
});
