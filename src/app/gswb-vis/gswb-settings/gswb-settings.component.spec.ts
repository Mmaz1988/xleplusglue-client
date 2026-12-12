import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';

import { GswbSettingsComponent } from './gswb-settings.component';

describe('GswbSettingsComponent', () => {
  let component: GswbSettingsComponent;
  let fixture: ComponentFixture<GswbSettingsComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [GswbSettingsComponent],
      imports: [ReactiveFormsModule]
    });
    fixture = TestBed.createComponent(GswbSettingsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('reads a saved prover 2 (the former multistage prover) as Lev, and offers only Hepple and Lev', () => {
    component.updateFormFromPreferences({ ...component.gswbPreferences, prover: 2 });

    expect(component.gswbPreferencesForm.value.prover).toBe(1);
    expect(component.gswbPreferences.prover).toBe(1);
    const options = Array.from(fixture.nativeElement.querySelectorAll('#prover option'))
      .map((option: any) => option.value);
    expect(options).toEqual(['0', '1']);
  });

  function outputStyleOptions(): string[] {
    return Array.from(fixture.nativeElement.querySelectorAll('#outputstyle option'))
      .map((option: any) => option.value);
  }

  it('offers every output style unless told otherwise', () => {
    expect(outputStyleOptions()).toEqual(['0', '1', '3', '4', '5']);
  });

  it('offers only the output styles it is given, and reads any other one as the first', () => {
    component.outputStyles = [5, 4];
    fixture.detectChanges();
    expect(outputStyleOptions()).toEqual(['5', '4']);

    component.updateFormFromPreferences({ ...component.gswbPreferences, outputstyle: 0 });
    fixture.detectChanges();

    expect(Number(component.gswbPreferencesForm.value.outputstyle)).toBe(5);
    expect(component.gswbPreferences.outputstyle).toBe(5);
    expect(fixture.nativeElement.querySelector('#outputstyle').value).toBe('5');

    component.updateFormFromPreferences({ ...component.gswbPreferences, outputstyle: 4 });
    expect(Number(component.gswbPreferencesForm.value.outputstyle)).toBe(4);
  });

  it("offers Lev's graph or proof only for Lev and where a derivation is shown, and not as a request preference", () => {
    const choice = () => fixture.nativeElement.querySelector('#levDerivation') as HTMLSelectElement | null;
    component.gswbPreferencesForm.patchValue({ prover: 1 });
    fixture.detectChanges();
    expect(choice()).toBeNull();

    fixture.componentRef.setInput('offerLevDerivation', true);
    fixture.detectChanges();
    const chosen: string[] = [];
    component.levDerivationChange.subscribe(view => chosen.push(view));
    choice()!.value = 'proof';
    choice()!.dispatchEvent(new Event('change'));
    expect(chosen).toEqual(['proof']);
    expect(Object.keys(component.gswbPreferences)).not.toContain('levDerivation');

    component.gswbPreferencesForm.patchValue({ prover: 0 });
    fixture.detectChanges();
    expect(choice()).toBeNull();
  });

  it('enables beta reduction when DRS resolution is selected', () => {
    component.gswbPreferencesForm.patchValue({ betaReduce: false, resolveDrs: true });

    expect(component.gswbPreferencesForm.value.betaReduce).toBeTrue();
    expect(component.gswbPreferencesForm.value.resolveDrs).toBeTrue();
  });

  it('clears DRS resolution when beta reduction is disabled', () => {
    component.gswbPreferencesForm.patchValue({ betaReduce: true, resolveDrs: true });
    component.gswbPreferencesForm.get('betaReduce')?.setValue(false);

    expect(component.gswbPreferencesForm.value.betaReduce).toBeFalse();
    expect(component.gswbPreferencesForm.value.resolveDrs).toBeFalse();
  });
});
