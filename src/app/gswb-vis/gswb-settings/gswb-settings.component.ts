import { Component, EventEmitter, Input, Output } from '@angular/core';
import {FormBuilder, FormGroup, Validators} from "@angular/forms";
import {DataService} from "../../data.service";
import {GswbPreferences, withSupportedGswbProver} from "../../models/models";
import {GSWB_OUTPUT_STYLES} from "../../app-defaults";
import {LevDerivationView} from "../derivation-container/derivation-entries";

@Component({
    selector: 'app-gswb-settings',
    templateUrl: './gswb-settings.component.html',
    styleUrls: ['./gswb-settings.component.css'],
    standalone: false
})
export class GswbSettingsComponent {


  showResolveDrs: boolean = false;

  /** The output styles this view offers, in this order (default: all). Chat offers only the
   *  ones inference can reason over. A preference outside them falls back to the first. */
  @Input() set outputStyles(values: ReadonlyArray<number> | null | undefined) {
    this.outputStyleOptions = values?.length
      ? values.map(value => GSWB_OUTPUT_STYLES.find(option => option.value === value))
          .filter((option): option is { value: number; label: string } => !!option)
      : [...GSWB_OUTPUT_STYLES];
  }
  outputStyleOptions: Array<{ value: number; label: string }> = [...GSWB_OUTPUT_STYLES];

  /** Whether the view has a derivation window: only then is there a choice for Lev. */
  @Input() offerLevDerivation = false;
  @Output() levDerivationChange = new EventEmitter<LevDerivationView>();
  /** Which of Lev's two derivations to show; GSWB sends both. Not a preference of the request. */
  levDerivation: LevDerivationView = 'graph';

  gswbPreferencesForm: FormGroup;
  gswbPreferences: GswbPreferences = {
    prover: 0,
    debugging: false,
    outputstyle: 0,
    parseSem: false,
    betaReduce: true,
    resolveDrs: false,
    glueOnly: false,
    meaningOnly: false,
    explainFail: false,
    naturalDeductionStyle: 0,
  };

  constructor(private fb: FormBuilder) {
    this.gswbPreferencesForm = this.fb.group({
      prover: [0, Validators.required], // Default value is 0
      outputstyle: [0, Validators.required], // Default value is 0
      parseSem: [false], // Default value is false
      betaReduce: [true],
      //Resolve drs should be true if outputstyle is 4 (DRT)
      resolveDrs: [false],
      explain: [false], // Default value is false
      debugging: [false],
      ndstyle: [0, Validators.required]// Default value is false
    });


    // Makes the resolveDrs option visible for DRT-style outputs.
    this.gswbPreferencesForm.get('outputstyle')?.valueChanges.subscribe(value => {
      if (Number(value) === 4 || Number(value) === 5) {
        this.showResolveDrs = true;
      } else {
        this.showResolveDrs = false;
        this.gswbPreferencesForm.get('resolveDrs')?.setValue(false);
      }
    });

    this.gswbPreferencesForm.get('resolveDrs')?.valueChanges.subscribe(resolveDrs => {
      if (resolveDrs && !this.gswbPreferencesForm.get('betaReduce')?.value) {
        this.gswbPreferencesForm.get('betaReduce')?.setValue(true);
      }
    });

    this.gswbPreferencesForm.get('betaReduce')?.valueChanges.subscribe(betaReduce => {
      if (!betaReduce && this.gswbPreferencesForm.get('resolveDrs')?.value) {
        this.gswbPreferencesForm.get('resolveDrs')?.setValue(false);
      }
    });

    // Call onSubmit whenever any value changes
    this.gswbPreferencesForm.valueChanges.subscribe(() => {
      this.onSubmit();
    });

  }

  get isLev(): boolean {
    return Number(this.gswbPreferencesForm.value.prover) === 1;
  }

  setLevDerivation(view: string): void {
    this.levDerivation = view as LevDerivationView;
    this.levDerivationChange.emit(this.levDerivation);
  }

  onSubmit(): void {


    const gswbPreferences: GswbPreferences = {
      prover: this.gswbPreferencesForm.value.prover,
      outputstyle: Number(this.gswbPreferencesForm.value.outputstyle),
      parseSem: this.gswbPreferencesForm.value.parseSem,
      betaReduce: this.gswbPreferencesForm.value.betaReduce,
      resolveDrs: this.gswbPreferencesForm.value.resolveDrs,
      glueOnly: false,
      meaningOnly: false,
      explainFail: this.gswbPreferencesForm.value.explain,
      debugging: this.gswbPreferencesForm.value.debugging,
      naturalDeductionStyle: this.gswbPreferencesForm.value.ndstyle
    };

    this.gswbPreferences = gswbPreferences;

  }

  updateFormFromPreferences(prefs: GswbPreferences) {
    // A saved prover 2 (the former multistage prover) is Lev; the form has no option for it.
    prefs = withSupportedGswbProver(prefs);
    if (!this.outputStyleOptions.some(option => option.value === Number(prefs.outputstyle))) {
      console.info('[GSWB settings] output style not offered here; using the first one offered',
        { outputstyle: prefs.outputstyle, offered: this.outputStyleOptions.map(option => option.value) });
      prefs = { ...prefs, outputstyle: this.outputStyleOptions[0].value };
    }
    this.gswbPreferences = { ...this.gswbPreferences, prover: prefs.prover, outputstyle: prefs.outputstyle };
    this.gswbPreferencesForm.patchValue({
      prover: prefs.prover,
      outputstyle: prefs.outputstyle,
      parseSem: prefs.parseSem,
      betaReduce: prefs.betaReduce,
      resolveDrs: prefs.resolveDrs,
      explain: prefs.explainFail,
      debugging: prefs.debugging,
      ndstyle: prefs.naturalDeductionStyle
    }, { emitEvent: false });

    if (prefs.outputstyle === 4 || prefs.outputstyle === 5) {
      this.showResolveDrs = true;
    } else {
      this.showResolveDrs = false;
    }

  }

}
