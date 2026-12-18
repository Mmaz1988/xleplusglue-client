import { GswbPreferences } from './models/models';
import { ReadingSelection } from './reading-order';

/** GSWB's outputstyle flag value that selects LFGxDRT semantic rendering (vs. prolog-drt). */
export const LFGXDRT_OUTPUT_STYLE = 5;

export function isLfgxdrtPreferences(prefs: GswbPreferences): boolean {
  return Number(prefs?.outputstyle) === LFGXDRT_OUTPUT_STYLE;
}

/** GSWB's output styles, in the order the settings form lists them. */
export const GSWB_OUTPUT_STYLES: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: 'Plain' },
  { value: 1, label: 'Prolog' },
  { value: 3, label: 'NLTK' },
  { value: 4, label: 'Prolog DRT' },
  { value: 5, label: 'LFGxDRT' },
];

/** The output styles inference can reason over: LFGxDRT goes to GSWB's TPTP checks, Prolog
 *  DRT to the Vampire service's Boxer conversion. Nothing converts the others. */
export const INFERENCE_OUTPUT_STYLES: ReadonlyArray<number> = [LFGXDRT_OUTPUT_STYLE, 4];

export function outputStyleLabel(style: unknown): string {
  return GSWB_OUTPUT_STYLES.find(option => option.value === Number(style))?.label ?? `output style ${style}`;
}

/** Why inference cannot run over semantics in this output style; '' when it can. */
export function inferenceOutputStyleProblem(prefs: GswbPreferences | null | undefined): string {
  if (INFERENCE_OUTPUT_STYLES.includes(Number(prefs?.outputstyle))) {
    return '';
  }
  return `Inference needs LFGxDRT or Prolog DRT semantics; these were derived as `
    + `${outputStyleLabel(prefs?.outputstyle)}. Parse again with one of those output styles.`;
}

export const APP_DEFAULTS = {
  /** The switch from a graph to its representations (src/app/representation-view, experimental). */
  representationView: true,
  grammar: {
    // A store reference (grammar-store-ref.ts): grammars are loaded from the grammar store,
    // and a grammar's LiGER config opens with it from the same store copy.
    ligerPath: 'store:grammars/dev/lfgxdrt_inference_grammar/main_lfgxdrt_inference_grammar.lfg.glue',
  },
  liger: {
    // One every default grammar parses: glue-basic-drt, the LFGxDRT grammar and UD (ud/en).
    sentence: 'Every dog chased a cat.',
  },
  graphInspector: {
    queryText: "// hierarchies here\n" +
      "GF ::= SUBJ > OBJ > OBL .\n" +
      "\n" +
      "GF := SUBJ | OBJ | OBL .\n" +
      "\n" +
      "// templates here\n" +
      "\n" +
      "DR-GF-LINK(#a, #d) := #a SRC %a & #b SYN-ID %b & %a == %b & #b ^(in_set>GLUE>g::>cproj) #c phi #d .\n" +
      "\n" +
      "MCN-PATH(#a,#b) := #a ^(@GF*:~(->SUBJ)) #b.\n" +
      "\n" +
      "REFL-BIND(#f,#h) := @MCN-PATH(#f,#i) & #i ^(@GF) #j !(@GF) #h & superior(GF,#h,#i) .\n" +
      "\n" +
      "#a ant #a & @DR-GF-LINK(#a,#b) & @REFL-BIND(#b,#c)",
  },
  gswb: {
    /** What the standalone GSWB view opens with: two quantifiers, so two scope readings. */
    demoPremises: "{\n" +
      "//Every man saw a woman.\n" +
      "[1] (\\P.(\\Q.([],[([x],[])+P@x->Q@x]))) : ((f2_e -o f2_t) -o ((f2_e -o f1_t) -o f1_t))\n" +
      "[2] (\\x.([],[man(x)])) : (f2_e -o f2_t)\n" +
      "[3] (\\P.(\\Q.([x],[])+P@x+Q@x)) : ((f3_e -o f3_t) -o ((f3_e -o f1_t) -o f1_t))\n" +
      "[4] (\\x.([],[woman(x)])) : (f3_e -o f3_t)\n" +
      "[5] (\\V.(\\x.(\\e.(V@e+([],[arg1(e,x)]))))) : ((g4_v -o g4_t) -o (f2_e -o (g4_v -o g4_t))) || noscope\n" +
      "[6] (\\V.(\\x.(\\e.(V@e+([],[arg2(e,x)]))))) : ((g4_v -o g4_t) -o (f3_e -o (g4_v -o g4_t))) || noscope\n" +
      "[7] (\\V.([e],[])+V@e) : ((g4_v -o g4_t) -o f1_t)\n" +
      "[8] (\\v.([],[see(v)])) : (g4_v -o g4_t)\n" +
      "}\n",
    preferences: {
      prover: 1,
      debugging: false,
      outputstyle: 5,
      parseSem: false,
      betaReduce: true,
      resolveDrs: true,
      glueOnly: false,
      meaningOnly: false,
      explainFail: false,
      naturalDeductionStyle: 0,
    } as GswbPreferences,
  },
  inference: {
    axioms: '',
  },
  /** Anaphora ranking (lm /rank_anaphora): rankers in priority order and the averager fusing
   *  them. One ranker behaves as before fusion existed. */
  anaphoraRanking: {
    rankers: ['mlm-pronoun-product'] as string[],
    averager: 'borda',
  },
  vampire: {
    chat: {
      logic_type: 1,
      model_building: false,
      max_duration: 3,
      allow_fallback: true,
      reading_selection: { criteria: ['surface'], filters: [], k: null } as ReadingSelection,
      anaphora_rankers: ['mlm-pronoun-product'],
      anaphora_averager: 'borda',
    },
    regression: {
      logic_type: 1,
      model_building: false,
      max_duration: 3,
      allow_fallback: true,
      reading_selection: { criteria: ['surface'], filters: [], k: null } as ReadingSelection,
      anaphora_rankers: ['mlm-pronoun-product'],
      anaphora_averager: 'borda',
    },
  },
};
