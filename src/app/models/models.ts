import type { XleEdge } from 'xle-grammar-explorer';
import type { AnaphoraRankingTable } from '../analysis-model';
import type { ReadingSelection } from '../reading-order';
import { SafeHtml } from '@angular/platform-browser';
import { RegressionRunReport, emptyRunReport } from '../regression-testing-interface/run-report';

/** A batch parse: per sentence id, exactly what `/apply_rules_xle` returns for that
 *  sentence -- one `LigerSolutionAnnotation` per syntactic analysis, each with its own
 *  `structureJson`, `sentenceAnalysis`, graph and meaning constructors. Was one `LigerRuleAnnotation` per sentence carrying none of that. */
export interface LigerBatchParsingAnalysis {
  annotations: { [key: string]: LigerSolutionAnnotationResponse };
  ruleApplicationGraph: LigerGraphComponent[];
  report: string;
  /** Per sentence id: milliseconds for its XLE parse and rule application. */
  timingsMs?: { [key: string]: number };
  /** The XLE grammar LiGER parsed the batch with, as loaded; null for a UD parse. */
  grammar?: string | null;
}

/** The pre-Stage-4 batch shape, still returned by `/multistage_to_batch` -- an endpoint with
 *  different semantics that was not migrated. */
export interface LigerRuleAnnotationBatchAnalysis {
  annotations: { [key: string]: LigerRuleAnnotation };
  ruleApplicationGraph: LigerGraphComponent[];
  report: string;
}

//Unify Liger and Stanza models

/** The parser a session parses with (xleplusglue docs/plans/UD_PARSING_PLAN.md): XLE with the
 *  loaded grammar, or a Stanza (UD) model. Sessions and documents record it only for UD;
 *  absent means XLE. */
export type SyntaxSource = { kind: 'xle' } | { kind: 'ud'; model: string };

export const XLE_SOURCE: SyntaxSource = { kind: 'xle' };

/** A recorded parser as read back from storage: a UD one with a model, or none (XLE). */
export function recordedSyntaxSource(value: any): SyntaxSource | undefined {
  return value?.kind === 'ud' && typeof value.model === 'string' && value.model
    ? { kind: 'ud', model: value.model }
    : undefined;
}

/** `parser` of LiGER's parse requests (/apply_rules_xle, /apply_rules_xle_sequence,
 *  /apply_rules_to_batch); absent means XLE. */
export interface LigerParserSelection {
  kind: 'xle' | 'ud';
  model?: string;
  /** XLE: how many analyses of a sentence LiGER keeps at most (LiGER's default: 100). */
  maxAnalyses?: number;
}

/** LiGER's default analysis limit, used when a request names none. */
export const DEFAULT_MAX_ANALYSES = 100;

/** A sentence whose XLE parse was cut at the analysis limit: only `kept` of `found` analyses
 *  were read. `sentenceIndex` is its position in a sequence request. */
export interface LigerAnalysisLimit {
  sentenceIndex?: number | null;
  sentence: string;
  kept: number;
  found: number;
  limit: number;
}

/** Whether `value` is an analysis limit LiGER accepts: a whole number of at least 1. */
export function validMaxAnalyses(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

/** A response's cut parses for a status message: "" when none was cut. */
export function analysisLimitNote(response: { analysisLimits?: LigerAnalysisLimit[] } | null | undefined): string {
  const limits = response?.analysisLimits ?? [];
  return limits.length ? ` -- ${limits.map(limit => `"${limit.sentence}": ${analysisLimitText(limit)}`).join('; ')}` : '';
}

/** "kept 100 of 812 analyses (limit 100)" */
export function analysisLimitText(limit: LigerAnalysisLimit): string {
  return `kept ${limit.kept} of ${limit.found} analyses (limit ${limit.limit})`;
}

/** One installed Stanza model, as `/list_ud_models` reports it. */
export interface LigerUdModel {
  id: string;
  language: string;
  package: string | null;
}

/** `/list_ud_models`: the installed models, or why the Stanza service gave none. */
export interface LigerUdModelList {
  models: LigerUdModel[];
  error: string | null;
}

export interface LigerRule {
  rule: string;
  index: number;
  lineNumber: number;
}

/** LiGER's /load_rules answer for a LiGER config (*.liger.yaml) or a single rule file.
 *  A config gets exactly what it lists; a single rule file is the semantics stage only.
 *  Loading either makes its lexica (none, for a rule file) the ones LiGER's lex/2 uses. */
export interface LigerRuleSet {
  kind: 'config' | 'rules';
  /** The path that was loaded. */
  source: string;
  /** Rules applied to the parse before semantic composition (ruleString of /parse etc.). */
  semantics: string;
  /** Post-processing rules for /apply_rules_uploaded_structure; null if LiGER has none. */
  pragmatics: string | null;
  lexica: string[];
  /** The config's TPTP axiom files, concatenated; null when it lists none. */
  axioms: string | null;
}

/** Pragmatic post-processing (SYNSEM links, anaphora, presuppositions) runs the rule set's
 *  pragmatics rules. A config gets exactly what it lists and a single rule file has none.
 *  Running the rules by hand (graph inspector, the analysis view's "Post processing") is
 *  blocked without them, with this message; reasoning skips them, see below. */
export const MISSING_PRAGMATICS_MESSAGE =
  'Pragmatic post-processing needs pragmatics rules, and the loaded rule set lists none, or '
  + 'none is selected for this run. Open a LiGER config with a pragmatics section, or select '
  + 'its pragmatics files below the rule editor.';

/** Shown when reasoning runs without pragmatics rules: the checks are built over the merged
 *  DRS as it is, and no pronoun is bound. */
export const POST_PROCESSING_SKIPPED_NOTICE =
  'No pragmatics rules: post-processing was skipped, so no pronoun was resolved. Each '
  + 'pronoun is reasoned over as a new referent.';

/** Whether `ruleString` holds at least one rule: something with a rule arrow (`==>`, `?+=>`, `?*=>`)
 *  once `//` comments are removed. Empty, blank and comment-only strings hold none. */
export function hasPostProcessingRules(ruleString: string | null | undefined): boolean {
  return !!ruleString && ruleString
    .split('\n')
    .some(line => line.replace(/\/\/.*$/, '').includes('=>'));
}

/** LiGER's /config_tree answer: a config's (or single rule file's) files per field, unread.
 *  Joining a section's files the way LigerConfigLoader.assemble does reproduces /load_rules'
 *  text for that field (see liger-workspace/liger-assembly.ts). */
export interface LigerConfigTree {
  kind: 'config' | 'rules';
  /** The path that was loaded, as requested. */
  source: string;
  /** The config's scope folder, absolute (a single rule file's own folder): where its files
   *  belong, and where the workspace browses for more. */
  scope: string;
  /** The project's grammars folder (real path), or null: the workspace browses no higher. */
  projectRoot: string | null;
  /** semantics, pragmatics, lexica, axioms, in that order; always all four. */
  sections: LigerConfigTreeSection[];
}

export type LigerConfigField = 'semantics' | 'pragmatics' | 'lexica' | 'axioms';

/** A Redis grammar store's file, as its manifest lists it (xleplusglue Redis/grammar_store.py).
 *  A deleted file stays listed as a tombstone, `deleted: true`, without sha256. */
export interface GrammarStoreEntry {
  sha256?: string;
  kind?: 'text' | 'binary';
  size?: number;
  revision: number;
  updatedAt: string;
  updatedBy: string;
  deleted?: boolean;
}

export interface GrammarStoreManifest {
  store: string;
  revision: number;
  files: Record<string, GrammarStoreEntry>;
}

export interface GrammarStoreSummary {
  store: string;
  revision: number;
  fileCount: number;
}

/** A file's content as the store returns it, with the sha256 a save of it must name;
 *  null for a path the store does not hold. */
export type GrammarStoreContent = ({ text: string } | { base64: string }) & { sha256: string } | null;

/** One store path of a folder upload (Redis API /grammar_store/{store}/upload). */
export interface GrammarUploadAction {
  path: string;
  action: 'create' | 'update' | 'delete' | 'unchanged' | 'conflict';
  /** A conflict: what the upload would do when told to overwrite. */
  wouldBe?: 'create' | 'update' | 'delete';
  /** Written over a store change because the path was in `overwrite`. */
  overwrites?: boolean;
  reason?: string;
}

export interface GrammarUploadRequest {
  folder: string;
  /** Paths relative to the uploaded folder -> base64 content. */
  files: Record<string, string>;
  /** The folder's {store path: sha256} as of this browser's last upload; null: never. */
  base: Record<string, string> | null;
  overwrite: string[];
  dryRun: boolean;
}

export interface GrammarUploadResult {
  store: string;
  folder: string;
  revision: number;
  applied: boolean;
  /** Uploaded files the store does not keep (generated, editor or dot files). */
  ignored: string[];
  actions: GrammarUploadAction[];
  base: Record<string, string>;
}

export interface GrammarStoreWriteResult {
  path: string;
  sha256: string;
  revision: number;
  changed: boolean;
}

/** /use_stored_grammar's request: `revision` null loads the store's current revision. */
export interface LigerStoredGrammarRequest {
  store: string;
  path: string;
  revision?: number | null;
}

/** /use_stored_grammar's answer: `grammar` is the server-side copy, usable as a grammar path. */
export interface LigerStoredGrammar {
  grammar: string;
  store: string;
  revision: number;
  currentRevision: number;
}

/** /health, in the one shape every service answers with (xleplusglue Redis/service_info.py).
 *  `needs`: what it depends on, and whether it was found; `message`: what is missing. Services
 *  older than that give a status only. */
export interface ServiceHealth {
  status: string;
  version?: string;
  needs?: Record<string, boolean>;
  message?: string | null;
}

/** /check_xle: whether XLE runs; `output` is what it printed when it does not. */
export interface XleCheck {
  works: boolean;
  output: string | null;
  elapsedMs: number;
}

/** LiGER's /health: `xle` is null when LiGER cannot tell; `message` says why it is false. `grammar`:
 *  the loaded XLE grammar's path, null for none, with the reason in `grammarMessage`; both
 *  absent from a LiGER older than that. */
export interface LigerHealth extends ServiceHealth {
  xle: boolean | null;
  message: string | null;
  grammar?: string | null;
  grammarMessage?: string | null;
}

/** /xle_lexical_edges: a sentence checked with a store grammar (`revision` absent: the current one). */
export interface LigerLexicalEdgesRequest {
  store: string;
  path: string;
  sentence: string;
  revision?: number | null;
}

/** XLE's lexical edges for the sentence, unclassified, and the revision they come from. */
export interface LigerLexicalEdges {
  edges: XleEdge[];
  store: string;
  revision: number;
  currentRevision: number;
}

export interface LigerConfigTreeSection {
  field: LigerConfigField;
  /** False when the loaded file does not list the field (nothing is inherited); then
   *  /load_rules reports it as null (lexica: empty) and files is empty. */
  present: boolean;
  files: LigerConfigTreeFile[];
}

export interface LigerConfigTreeFile {
  /** Absolute; exactly as /load_rules names it in its "===== path =====" marker lines. */
  path: string;
  name: string;
  /** False for a file outside the config's scope: allowed, but worth seeing. */
  inScope: boolean;
  /** Rules (semantics, pragmatics), labels (lexica) or formulas (axioms) in the file, as on
   *  disk; null when LiGER could not count them. */
  count: number | null;
}

export type SynSemMapping = Record<string, string[]>;

/** The axioms a structure's LiGER rules added, untranslated: AXIOM values as Prolog
 *  FOL/DRS terms, TPTP_AXIOM values as TPTP formulas, TFF_TYPE values as tff type
 *  declaration bodies (`big: ($i * $int) > $o`). The Vampire service encodes them for the
 *  logic type of the run that uses them, declaring each type once and only in tff (see
 *  grammarAxiomsOf). `tffTypes` is absent from parses stored before it existed. */
export interface GrammarAxioms {
  prolog: string[];
  tptp: string[];
  tffTypes?: string[];
}

/** The union of several axiom sets, order kept, duplicates dropped. */
export function mergeGrammarAxioms(sets: Array<GrammarAxioms | null | undefined>): GrammarAxioms {
  const prolog = new Set<string>();
  const tptp = new Set<string>();
  const tffTypes = new Set<string>();
  for (const set of sets) {
    (set?.prolog ?? []).forEach(term => term?.trim() && prolog.add(term.trim()));
    (set?.tptp ?? []).forEach(formula => formula?.trim() && tptp.add(formula.trim()));
    (set?.tffTypes ?? []).forEach(type => type?.trim() && tffTypes.add(type.trim()));
  }
  return { prolog: [...prolog], tptp: [...tptp], tffTypes: [...tffTypes] };
}

/** How many entries an axiom set holds, types included. */
export function grammarAxiomCount(axioms: GrammarAxioms | null | undefined): number {
  return (axioms?.prolog?.length ?? 0) + (axioms?.tptp?.length ?? 0) + (axioms?.tffTypes?.length ?? 0);
}

export interface SyntacticAnalysis {
  synId: string;
  structure: LigerStructure;
  graph: LigerWebGraph;
  meaningConstructors?: string;
  numberOfMCsets?: number;
  appliedRules?: LigerRule[];   // from LigerRuleAnnotation.appliedRules -- per syntax variant
  axioms?: GrammarAxioms;       // from LigerRuleAnnotation.axioms -- per syntax variant
}

export interface SemanticAnalysis {
  syntacticOrigin: string;
  semId: string;
  semString: string;
  structure?: LigerStructure;
  graph?: LigerStructure;
  semType: string;
  svg?: string;
  prologRender?: string;
  /** GSWB's counts for a sentence reading, kept with it (`storedReadingOf`): they order the
   *  discourse readings built from it. Absent on merged readings and old documents. */
  insituViolations?: number;
  surfaceOrderViolations?: number;
}

export interface SentenceAnalysis {
  id: string;
  text: string;
  syntax: SyntacticAnalysis[];
  semantics: SemanticAnalysis[];
  synSemMapping: SynSemMapping;
  discriminants?: GswbDiscriminant[];
  selectedSemanticIds?: string[];
  selectedScopeIds?: string[];
  selectedMcIds?: string[];
}

/** LiGER's wire shape for a sequence solution. The embedded `sentences` copies are
 *  populated syntax-only by LiGER's sequenceSyntaxAnalysis and never refreshed with
 *  semantics -- do not use this for anything beyond immediate wire handling; the
 *  canonical app model is `SequenceAnalysis` below. */
export interface LigerSequenceAnalysis {
  id: string;
  text: string;
  sentences: SentenceAnalysis[];
  syntax: SyntacticAnalysis[];
  semantics: SemanticAnalysis[];
  synSemMapping: SynSemMapping;
}

export interface SequenceAnalysis {
  id: string;
  text: string;
  sentenceIds: string[];   // resolve against XlePlusGlueDocument.sentences
  syntax: SyntacticAnalysis[];
  semantics: SemanticAnalysis[];
  synSemMapping: SynSemMapping;
}

export type XlePlusGlueElement = SentenceAnalysis | SequenceAnalysis;

/** A thin, ordered reference into `sentences`/`sequences` -- records only which element
 *  occupies a given position in the document's timeline and which registry to resolve it
 *  against. Carries no payload of its own, so it cannot duplicate or go stale relative to
 *  the canonical `sentences`/`sequences` entries it points at. Resolve via
 *  `resolveElement`/`findElementById` in analysis-model.ts. */
export type XlePlusGlueElementRef =
  | { kind: 'sentence'; id: string }
  | { kind: 'sequence'; id: string };

export interface XlePlusGlueDocument {
  id: string;
  semanticType: string;
  /** The parser every sentence of the document is parsed with; absent means XLE. */
  parser?: SyntaxSource;
  sentences: SentenceAnalysis[];
  sequences: SequenceAnalysis[];      // canonical sequence registry, mirrors `sentences`
  elements: XlePlusGlueElementRef[];  // ordered {kind,id} refs, not embedded objects
  discourseUpdates?: DiscourseUpdate[];
  reasoningUpdates?: ReasoningUpdate[];   // sibling of discourseUpdates -- see the reasoning layer below
  activeElementId?: string;
  revision?: number;
  createdAt?: string;
  updatedAt?: string;
}

// Discourse layer (anaphora resolution over a merged Sentence/Sequence). Stacks on the
// core Sentence/Sequence model the same way SequenceAnalysis stacks on SentenceAnalysis --
// as a parallel, id-referenced structure, not new fields on SentenceAnalysis/SequenceAnalysis
// themselves. Mirrors LFGxDRT's own AnaphoraMapping/AnaphoraRelation shape (see
// LFGxDRT/src/main/java/de/ukon/lfgxdrt/drs_elements/AnaphoraRelation.java) rather than the
// opaque mapping.toString() GSWB previously put on GswbSolution.anaphoraMapping.

export interface AnaphoraRelation {
  pronounReferentId: string;   // DiscourseReferent.id/name of the pronoun, from LFGxDRT
  pronounDisplay?: string;     // rendered display form, e.g. "x2" -- for UI, not identity
  antecedent: string;          // antecedent referent label (AnaphoraRelation.antecedent)
  stateLabel?: string;         // DRS sub-state scope, if any (AnaphoraRelation.stateLabel)
}

export interface AnaphoraMappingModel {
  relations: AnaphoraRelation[];
}

export interface DiscourseAnalysis {
  id: string;                        // discourseId, e.g. `${semId}-pcdrs-${n}` (reuse GSWB's existing id scheme)
  semanticOrigin: string;            // the SemanticAnalysis.semId this branch enriches
  drsString: string;                 // enriched DRS text
  drsGraph?: LigerStructure;         // enriched DRS graph (semantic side; carries the ANT edges + SRC provenance)
  // Which post-processing rule branch this mapping came from, 1-based, matching the
  // parentSolutionId sent to GSWB. Provenance within its semanticOrigin, NOT identity:
  // `id` is identity. It replaces the former `structureId`, which was only ever a key
  // into the tier-B structure map that is no longer persisted (see DiscourseUpdate).
  ruleBranch: number;
  svg?: string;
  anaphoraMapping: AnaphoraMappingModel;  // structured, mirrors LFGxDRT's AnaphoraMapping
  collapsed: boolean;                // true once /collapse_anaphora has resolved this branch
  pragmaticProfile?: PragmaticProfile; // GSWB's count of the reading's choices; absent on old documents
  // The alternatives the reading holds (pragmatic discriminants, D1); absent on old documents,
  // whose updates then list no pragmatic discriminants.
  choices?: PragmaticChoice[];
  // An empty move (chat, N4 6d): the sentence was entailed, so this reading is the prior reading
  // with that id, unchanged -- its DRS with its A: and P:. Its semanticOrigin ends in an empty part.
  identityOf?: string;
}

/** One alternative a PCDRS reading holds at one choice point (GSWB `PragmaticChoiceDto`; D1-D4,
 *  D2a in xleplusglue's docs/plans/PRAGMATIC_DISCRIMINANTS_PLAN.md). Keys are character spans
 *  of heads in the update's text, an identity within one update only; labels are display. */
export interface PragmaticChoice {
  /** A pronoun (ANAPHORA) or a p-box (PRESUPPOSITION): the anaphor decides. */
  kind: 'ANAPHORA' | 'PRESUPPOSITION';
  /** The choice point's key: the anaphor's head spans (a p-box without bind referents: its trigger's). */
  point: string;
  pointLabel: string;
  resolution: 'ANTECEDENT' | 'UNBOUND' | 'BOUND' | 'ACCOMMODATED';
  /** A referent's key, '/', or a site's depth: GLOBAL, LOCAL, INTERMEDIATE. */
  target: string;
  targetLabel: string;
  /** kind@point=target: the alternative across the update's readings. */
  id: string;
  /** Whether the reading's own link names the target, not its coreference chain (D4). */
  direct: boolean;
  /** An intermediate site's box by its first state ("s1"): an identity only among the readings
   *  of one semantic reading (D2a). */
  site?: string | null;
  /** The box's role: antecedent, consequent, negation, disjunct, embedding. */
  siteLabel?: string | null;
  /** A proper name's p-box: the constant it equals ("kim"); mentions with one constant are one
   *  name. Absent on any other choice point and on older documents. */
  name?: string | null;
}

/** What a discourse's pragmatic discriminants and the user's own hiding keep (D7, hiding):
 *  the selected alternatives' ids and the readings hidden by hand. Hidden readings stay out of
 *  the inference as the discriminants' excluded ones do; recomputing the update drops both. */
export interface PragmaticSelection {
  choiceIds: string[];
  hiddenReadingIds: string[];
}

/** A PCDRS reading's pragmatic profile (GSWB `PragmaticProfileDto`, N4): how many of its choices
 *  fall in each cell. Rows in priority order, columns best to worst. */
export interface PragmaticProfile {
  /** Pronouns: bound, referential, unbound. */
  pronouns: number[];
  /** Bound p-boxes by the depth of their site: global, intermediate, local. */
  binding: number[];
  /** Accommodated p-boxes by the depth of their site: global, intermediate, local. */
  accommodation: number[];
}

/** What collapsing a PCDRS reading did (GSWB `CollapseStepsDto`, I7.6): one resolution per
 *  p-box in the order they were resolved, then the names the collapse's numbering gave the
 *  referents. `collapseReport` says the same as text. */
export interface CollapseSteps {
  resolutions: {
    presupposition: string;
    bound: boolean;
    site: string;
    depth: 'GLOBAL' | 'INTERMEDIATE' | 'LOCAL';
    /** A bound p-box's bind referents (`from`) and their binders (`to`). */
    bindings: { from: string; to: string }[];
  }[];
  renamed: { from: string; to: string }[];
}

export type SemDiscourseMapping = Record<string, string[]>;  // semId -> discourseId[], mirrors SynSemMapping

export interface DiscourseUpdate {
  id: string;                        // `du-${sourceElementId}`
  sourceElementId: string;           // Sentence.id or Sequence.id (XlePlusGlueElement.id) -- not a duplicated copy
  sourceElementKind: 'sentence' | 'sequence';
  ruleString?: string;               // the pronoun-binding rule text applied, for reproducibility
  // Stores pragmatic content only. The two joins post-processing computes on the way here --
  // tier A (merged syntax + merged semantics, unlinked) and tier B (tier A after the
  // post-processing rules, which is what carries the SYNSEM edges the anaphora rules gate on) --
  // are deliberately NOT persisted. Both are joins over the source element's own stored syntax
  // and semantics and are recomputable on demand; tier B cannot be reused for a later discourse
  // update anyway, so storing it bought nothing and cost the cross product: the persisted side
  // grows with the sentence count, the joins grew with readings x rule branches.
  discourse: DiscourseAnalysis[];    // candidate branches; each carries its own drsGraph
  semDiscourseMapping: SemDiscourseMapping;
  // Language-model ordering of `discourse`, keyed by discourseId. Pragmatic annotation only:
  // it orders the formally generated branches, never removes one, and never feeds back into
  // synSemMapping, the semantic alternatives or the branches themselves. Absent when the lm
  // service was unavailable or there was nothing to rank.
  anaphoraRanking?: AnaphoraRanking;
  // Which readings of this discourse go to Vampire, when it was changed for this discourse in
  // its sem view (N4 6d); absent: the session's VampirePreferences.reading_selection.
  readingSelection?: ReadingSelection;
  // The pragmatic discriminant selection and the readings hidden by hand, when set in its sem
  // view; they narrow the readings before the reading selection, in every view.
  pragmaticSelection?: PragmaticSelection;
  // Readings of this discourse that could not be generated (a rule branch whose
  // /generate_pcdrs failed), as human-readable reasons. Kept rather than dropped: the
  // discourse is stored without them, and a run over it reports them.
  failures?: string[];
  createdAt?: string;
  updatedAt?: string;
}

/** One pronoun -> antecedent binding as scored by lm `/rank_anaphora`. `pronoun` and
 *  `antecedent` are referent labels (AnaphoraRelation.pronounDisplay / .antecedent) within
 *  `semanticOrigin`'s DRS. */
export interface AnaphoraRankedRelation {
  semanticOrigin: string;
  pronoun: string;
  antecedent: string;
  pronounText: string;       // the pronoun's lexical description in the input, e.g. "it"
  antecedentText: string;    // the antecedent's lexical description, e.g. "black dog"
  score?: number | null;     // the first ranker's score: in [0, 1] for every ranker, higher is better
  scores?: Record<string, number | null>; // every selected ranker's score (absent on old rankings)
  raw?: Record<string, number | null>;    // the raw value behind each: logProb, cosine, recencyRank
  cosine: number | null;     // cosine rankings: the raw cosine behind score ((cos + 1) / 2); null otherwise
  logProb?: number | null;   // mlm-substitution: the raw mean log-probability behind score (e^logProb)
  substitution?: string | null; // mlm-substitution: the words that replaced the pronoun
  recencyRank: number | null; // symbolic baseline: 1 = nearest admitted antecedent before the pronoun
}

export interface AnaphoraRankedBranch {
  discourseId: string;
  score: number | null;      // combined score in [0, 1] (one ranker: its mean relation score); null if none scored
  rank: number;              // 1-based within the branch's reading, highest score first; equal scores share a rank
  scores?: Record<string, number | null>; // per ranker: mean relation score (absent on old rankings)
  ranks?: Record<string, number>;         // per ranker: competition rank within the reading
}

/** lm `/rank_anaphora` response, stored as-is on the DiscourseUpdate it ranks. */
export interface AnaphoraRanking {
  method: string;            // readable summary: "mlm-substitution", or "borda(mlm-substitution>recency)"
  methods?: AnaphoraRankerId[]; // the rankers, in priority order; absent on old rankings: [method]
  averager?: AnaphoraAverager;  // absent on old rankings
  model: string;
  layers: number[];
  pooling: string;
  createdAt: string;
  relations: AnaphoraRankedRelation[];
  branches: AnaphoraRankedBranch[];
  warnings: string[];
}

/** lm `/rank_anaphora` request: the source element's syntax by synId, the DRS graph of every
 *  semantic origin the branches enrich, and each branch's bindings as referent labels. */
export interface LmRankAnaphoraRequest {
  syntax: Record<string, LigerStructure>;
  semantics: { semanticOrigin: string; syntacticOrigin: string; drs: LigerStructure }[];
  branches: { discourseId: string; semanticOrigin: string; relations: { pronoun: string; antecedent: string }[] }[];
  methods: AnaphoraRankerId[];
  averager: AnaphoraAverager;
}

/** The anaphora rankers lm `/rank_anaphora` can run; every one scores in [0, 1]. */
export const ANAPHORA_RANKERS = ['mlm-pronoun-product', 'mlm-substitution', 'mlm-pronoun', 'mlm-slot', 'cosine-lexical',
  'cosine-description', 'recency'] as const;
export type AnaphoraRankerId = typeof ANAPHORA_RANKERS[number];

/** How several rankers are fused into one score per branch, within each reading. */
export const ANAPHORA_AVERAGERS = ['borda', 'rrf', 'weighted'] as const;
export type AnaphoraAverager = typeof ANAPHORA_AVERAGERS[number];

/** Which rankers run, in priority order (first = most important), and how they are fused. */
export interface AnaphoraRankerSelection {
  rankers: AnaphoraRankerId[];
  averager: AnaphoraAverager;
}

/** GSWB `/render_pcdrs`: branches to render to SVG again. `semantic` is the stored PCDRS, its
 *  A: and P: inline; `anaphoraRelations`, when given, replace its A:. */
export interface GswbRenderPcdrsRequest {
  items: { id: string; semantic: string; anaphoraRelations?: AnaphoraRelation[] }[];
}

// Reasoning layer (consistency/informativity NLI checks over a premise/conclusion pair).
// Stacks on Sentence/Sequence exactly the way DiscourseUpdate does -- a parallel,
// id-referenced structure, never new fields on SentenceAnalysis/SequenceAnalysis.
//
// Deliberately stores NO structures of its own -- and neither does the DiscourseUpdate it
// points into: an assignment names the branch it was computed over via
// discourseUpdateId/discourseId, and the structures behind that branch are recomputed from
// the element's stored syntax and semantics if they are ever wanted again. The anaphora
// mapping, by contrast, is computed exactly once
// by GSWB /generate_pcdrs and threaded through; re-deriving it against a duplicated
// premise context makes the mapping ambiguous (see docs/plans/LFGXDRT_NLI_CHECK_COMPOSITION_PLAN.md).

/** The four discourse checks. Fixed by LFGXDRT_NLI_CHECK_COMPOSITION_PLAN.md -- never
 *  renamed, never reduced. Enforced by validateReasoningUpdate. For T the context and h the
 *  hypothesis (Blackburn & Bos; xleplusglue docs/plans/INFERENCE_CHECKS_PLAN.md):
 *  info_pos ~(T => h) satisfiable: informative; info_neg T => h valid: uninformative;
 *  cons_pos T & h satisfiable: consistent; cons_neg T => ~h valid: inconsistent. Sessions
 *  stored before 2026-11-11 hold info_pos = T => h and info_neg = T & h. */
export const REASONING_CHECK_NAMES = [
  'info_pos_check', 'info_neg_check', 'cons_pos_check', 'cons_neg_check',
] as const;
export type ReasoningCheckName = typeof REASONING_CHECK_NAMES[number];

/** Predicted/gold NLI label: entailment / neutral / contradiction. */
export type NliLabel = '1' | '0' | '-1';

/** One check's artefacts. `tptp` is the only field Vampire consumes; `graph` and
 *  `semanticSvg` are modelled because the composition plan asks for them, but are left
 *  unset in practice -- a regression session persists one assignment per
 *  reading x rule-branch x anaphora-branch, and embedding graphs there is what makes
 *  the autosave payload unmanageable. */
export interface ReasoningCheck {
  tptp: string;
  canonicalSemantic?: string;
  /** The discourse's reading rebased into this check (I11): its A: and P:, the discourse
   *  state labels it used -> this check's, and what the collapse did. For debugging. */
  anaphoraMapping?: string;
  presuppositionMapping?: string;
  stateMap?: Record<string, string>;
  collapseReport?: string;
  graph?: LigerStructure;
  semanticSvg?: string;
}

export type ReasoningCheckSet = Record<ReasoningCheckName, ReasoningCheck>;

/** Vampire's verdict for ONE assignment -- i.e. one tptp_checks bundle. The four checks
 *  are folded into this single triple server-side by discourse_checks(), with one
 *  proof_files list per bundle, so there is no per-check verdict to model.
 *  `glyph` is Vampire's diagnostic SVG, NOT the semantic SVG (kept separate per
 *  LFGXDRT_REASONING_PLAN.md section 6: do not overload Check.glyph). */
export interface ReasoningVerdict {
  /** null: Vampire could not read a consistency check's problem (consistencyEvidence
   *  'error'). Such a verdict is no verdict: left out of every vote (vampireFailed). */
  consistent: boolean | null;
  /** null: not computed -- an inconsistent reading's informativity is not checked
   *  (informativityEvidence 'skipped'), and a conflict between its two checks is no verdict.
   *  Left out of every informativity vote (majorityVoteOf). */
  informative: boolean | null;
  relevant: boolean;
  /** What Vampire's verdict rests on (vampire_call.discourse_checks): 'model', 'saturation',
   *  'refuted', 'assumed', 'conflict', 'error' (Vampire could not read the problem), and
   *  'contradictory_context' / 'skipped'. */
  consistencyEvidence?: string;
  informativityEvidence?: string;
  glyph?: string;
  proofFiles?: string[];
  computedAt?: string;
}

/** One reading-assignment x rule-branch x anaphora-branch. */
export interface ReasoningAssignment {
  /** `${updateId}/P[...]/H[...]/r${ruleBranchIndex}/m${anaphoraBranchId}` --
   *  see reasoningAssignmentId/parseReasoningAssignmentId in analysis-model.ts. */
  id: string;
  premiseSemanticIds: string[];      // one per premise element, ordered, positionally aligned
  hypothesisSemanticIds: string[];   // one per hypothesis element, ordered, positionally aligned
  ruleBranchIndex: number;           // which NLI post-processing rule annotation this came from
  discourseUpdateId?: string;        // pointer into document.discourseUpdates -- never a copy
  discourseId?: string;              // the DiscourseAnalysis branch whose mapping was used
  /** The PRIOR alone (`Q`) in TPTP, reattached as a separate `fof(context, axiom, ...)`
   *  conjunct. For premises A + B and conclusion C this is the merged A + B, never
   *  A + B + C: the conclusion must not appear in the axiom the checks test against. */
  contextTptp: string;
  contextSemanticId?: string;        // semId of the merged premise+hypothesis reading
  checks: ReasoningCheckSet;
  verdict?: ReasoningVerdict;        // absent until Vampire has run
  /** Set when this branch could not be prepared (collapse failed, fewer than four
   *  checks came back). Recorded rather than silently dropped, which is what both
   *  call sites did before. An assignment with `failure` set is excluded from the
   *  Vampire payload but stays in the document as evidence. */
  failure?: string;
  /** Items GSWB could translate only by dropping this branch's anaphora mapping, as
   *  human-readable reasons.
   *
   *  On the assignment rather than on the update: a degradation is a property of the one
   *  bundle it happened to, and a run routinely has degraded and cleanly resolved branches
   *  side by side. Without it a stored session cannot tell a resolved result from one whose
   *  pronoun bound to nothing -- the bundle still carries usable TPTP and a verdict either
   *  way, which is precisely why it has to be said explicitly. A handful of short strings,
   *  so unlike ReasoningCheck.graph it costs the autosave payload nothing. */
  degradations?: string[];
}

/** Aggregated verdict across a reasoning update's assignments, plus the derived NLI label. */
export interface ReasoningItemVerdict {
  label: NliLabel;
  consistent: boolean;
  informative: boolean;
  relevant: boolean;
  assignmentIds: string[];
  glyphs?: string[];
}

/** A reasoning check over a premise/conclusion pair. Scoped to lists of element ids
 *  rather than two ids: a regression NLI item has N premises and M conclusions, and the
 *  ordered groups must be preserved. Chat is the degenerate 1+1 case. */
export interface ReasoningUpdate {
  id: string;                        // `ru-${itemId}` or `ru-${premiseIds}=>${hypothesisIds}`
  premiseElementIds: string[];       // Sentence.id | Sequence.id, ordered
  hypothesisElementIds: string[];
  sourceElementId?: string;          // the merged Sequence, when one is registered
  sourceElementKind?: 'sentence' | 'sequence';
  itemId?: string;                   // regression's n<k>; absent in chat
  logicType: 'fof' | 'tff';
  ruleString?: string;               // NLI post-processing rules applied, for reproducibility
  /** Which readings this run sent to Vampire, as set when the run started (see
   *  VampirePreferences.reading_selection). Absent: every reading. `assignments` holds only
   *  the selected readings; `applied` is false when the selection needed the LM ranking and
   *  none was available in time, so every reading was sent. */
  readingSelection?: ReadingSelection & { applied?: boolean };
  assignments: ReasoningAssignment[];
  verdict?: ReasoningItemVerdict;    // majority vote across assignments
  failure?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface LigerRuleAnnotation {
  sentence?: string;
  // Absent when the request set `includeGraph: false` -- LiGER then skips rendering
  // entirely. Only callers that display a branch ask for it; see LigerStructureRuleRequest.
  graph?: LigerWebGraph;
  structureJson?: LigerStructure;
  appliedRules: LigerRule[];
  meaningConstructors?: string;
  numberOfMCsets?: number;
  axioms?: GrammarAxioms;
  highlightedNodeIds?: string[];
  highlightedNodeIdsByRule?: Record<string, string[]>;
  addedAnnotationsByRule?: Record<string, LigerRuleAnnotationFact[] | Record<string, LigerRuleAnnotationFact>>;
  sequenceParts?: LigerSequencePart[];
}

export interface LigerSequencePart {
  sourceIndex: number;
  sentenceId: string;
  syntaxVariantId?: string;
  solutionKey?: string;
  meaningConstructors: string;
  sourceIndexOffset: number;
  rootId?: string;
}

export interface LigerRuleAnnotationResponse {
  sentence?: string;
  annotations: LigerRuleAnnotation[];
  /** Set when rules (`?+=> 0`) deleted every branch: why there is no annotation. */
  failureMessage?: string;
}

export interface LigerRuleAnnotationFact {
  fsNode?: string;
  fsValue?: string;
  sourceNode?: string;
  relationLabel?: string;
  targetNode?: string;
  choiceVars?: any[];
  [key: string]: any;
}

export interface LigerSolutionAnnotation {
  solutionKey: string;
  graph: LigerWebGraph;
  structureJson?: LigerStructure;
  appliedRules: LigerRule[];
  meaningConstructors: string;
  numberOfMCsets: number;
  axioms?: GrammarAxioms;
  sequenceParts?: LigerSequencePart[];
  sentenceAnalysis?: SentenceAnalysis;
  sequenceAnalysis?: LigerSequenceAnalysis;
}

export interface LigerSolutionAnnotationResponse {
  sentence?: string;
  solutions: LigerSolutionAnnotation[];
  structureJson?: Record<string, unknown>;
  success?: boolean;
  failedSentenceIndex?: number;
  failureMessage?: string;
  /** XLE's own Prolog output by syntax id, for sentences XLE parsed in this call. */
  xleProlog?: Record<string, string>;
  /** The sentences whose XLE parse was cut at the analysis limit; empty when none was. */
  analysisLimits?: LigerAnalysisLimit[];
}

export interface LigerSequenceRequest {
  sentences: string[];
  sentenceIds?: string[];
  ruleString?: string;
  parsedSentences?: LigerStructure[][];
  /** Absent means XLE; DataService adds it from the session's parser. */
  parser?: LigerParserSelection;
}

export interface LigerStructureUploadRequest {
  content: string;
  format: 'json' | 'prolog';
  id?: string;
}

export interface LigerStructureRuleRequest extends LigerStructureUploadRequest {
  ruleString: string;
  /** Opt OUT of LiGER rendering each rule branch to a graph. Omitted means rendered, so
   *  callers that display branches need no change. The rendering is roughly a third of
   *  the response and is paid PER BRANCH, so a caller that only feeds the branch into the
   *  next request should always set this false. */
  includeGraph?: boolean;
}

export interface LigerStructureQueryRequest {
  content: string;
  format: 'json' | 'prolog';
  id?: string;
  query: string;
}

export interface LigerStructureQueryResponse {
  success: string;
  matchCount: number;
  graph: LigerWebGraph;
  solutions?: LigerQuerySolution[];
  structureJson?: Record<string, unknown>;
}

export interface LigerQuerySolution {
  signature: string;
  bindings: { [variable: string]: { [node: string]: string[] } };
}

export interface LigerWebGraph {
  graphElements: LigerGraphComponent[];
}

export interface LigerStructureConstraint {
  sourceNode: string;
  relationLabel: string;
  targetNode: string;
  proj?: string;
  root?: boolean;
}

export interface LigerStructureChoiceSpace {
  rootChoice?: any[];
  choiceNodes?: any[];
  choices?: any[];
  allVars?: string[];
}

export interface LigerStructure {
  id?: string;
  text?: string;
  constraints: LigerStructureConstraint[];
  annotations: LigerStructureConstraint[];
  choiceSpace: LigerStructureChoiceSpace;
}

export interface LigerStructureMergeRequest {
  syntax?: LigerStructure;
  syntaxGraph?: LigerWebGraph;
  drs: LigerStructure;
  /** Opt OUT of LiGER rendering the merged structure to a graph. See
   *  LigerStructureRuleRequest.includeGraph. */
  includeGraph?: boolean;
}

export interface LigerMergeResponse {
  // Absent when the request set `includeGraph: false`.
  graph?: LigerWebGraph;
  structureJson?: Record<string, unknown>;
}

export interface LigerGraphComponent {
  data: { [key: string]: any };
}

export interface GswbBatchOutput {
outputs: { [key: string]: GswbOutput };
report: string;
}

export interface GswbRequest {
  premises: string;
  gswbPreferences: GswbPreferences;
  sessionKey?: string;
  structure?: LigerStructure;
  proofs?: GswbProofInput[];
}

export interface GswbProofInput {
  proofId: string;
  sentenceId?: string;
  solutionKey?: string;
  mcSetId?: string;
  meaningConstructors: string;
  structure?: LigerStructure;
  sentenceAnalysis?: SentenceAnalysis;
  sequenceAnalysis?: LigerSequenceAnalysis;
}

/** A batch deduction: one `GswbRequest` per sentence id -- the same payload `/deduce`
 *  takes, so the batch returns the same per-sentence result (per-origin provenance,
 *  surface labels on scope discriminants, sentence-scoped solution ids). Was
 *  `premises: {[id]: string}`, flat meaning constructors with no structure and no proofs. */
export interface GswbMultipleRequest {
  items: { [key: string]: GswbRequest };
  gswbPreferences: GswbPreferences;
  sessionKey?: string;
}

export interface GswbDiscriminant {
  id: string;
  type: string;
  identifier: string;
  associatedSolutions: string[];
  instantiations?: string[];
  surfaceLabel?: string;
  originIds?: string[];
  surfaceLabelsByOrigin?: Record<string, string>;
  /** Scope discriminants: first SYN-ID of the outscoping and of the outscoped element. */
  surfaceKey?: Array<number | null>;
  /** Scope discriminants: whether the scoping follows the surface order. Absent: unknown. */
  surfaceAligned?: boolean | null;
}

/** One GSWB reading on the wire. A derived or merged reading (/deduce, /gswb_batch_proof,
 *  /merge_sequence_semantics) is sent once, as `semanticAnalysis` (read it with `readingOf`);
 *  `solution`, `semantic` and `graph` are a PCDRS reading's. */
export interface GswbSolution {
  /** A PCDRS reading's SVG, or its text when not rendered. */
  solution?: string;
  id: string;
  sourceIndex?: number;
  /** For a solution of a proof: insitu modifiers outscoped by something to their left. */
  insituViolations?: number | null;
  /** For a solution of a proof: scope pairs whose outer element comes later in the sentence.
   *  GSWB orders a proof's solutions by these two counts. */
  surfaceOrderViolations?: number | null;
  /** A PCDRS reading's graph. */
  graph?: LigerStructure;
  /** A PCDRS reading as text. */
  semantic?: string;
  anaphoraMapping?: string;
  anaphoraRelations?: AnaphoraRelation[];
  /** A PCDRS reading's pragmatic profile. */
  pragmaticProfile?: PragmaticProfile;
  /** The alternatives a PCDRS reading holds (pragmatic discriminants). */
  choices?: PragmaticChoice[] | null;
  /** A PCDRS reading's P:[p(s2,s1),...], an entry for every p-box: s2 resolved at s1. */
  presuppositionMapping?: string;
  /** What collapsing the reading does, e.g. "s1 accommodated at s0; s3 bound at s0 (x3 ↦ x1)". */
  collapseReport?: string;
  /** The same as data; the sem view tabulates it (N4 6g). */
  collapseSteps?: CollapseSteps;
  /** Why the collapse rejects the reading; set instead of a solution. */
  rejection?: string;
  proofId?: string;
  solutionKey?: string;
  mcSetId?: string;
  semanticAnalysis?: SemanticAnalysis;
  synSemMapping?: SynSemMapping;
  sentenceAnalysis?: SentenceAnalysis;
  sequenceAnalysis?: SequenceAnalysis;
}

export interface GswbPcdrsRequest {
  semantic: string;
  parentSolutionId?: string;
  mergedStructure: LigerStructure;
  // Whether the post-processing rules ran over mergedStructure: with rules, GSWB returns the
  // readings the rules propose; without, the one default reading (p-boxes in situ, pronouns unbound).
  rulesApplied: boolean;
  // Whether GSWB renders each reading to SVG (`solution`): true where the readings are shown,
  // false where they are only combined further (GSWB /render_pcdrs renders one later).
  includeSvg: boolean;
}

export interface GswbPcdrsOutput {
  parentSolutionId?: string;
  solutions: GswbSolution[];
  /** The readings the collapse rejects, each with its mappings and `rejection`. */
  rejected?: GswbSolution[];
}

/** The PCDRS's A: and P: come inline in `semantic`. */
export interface GswbCollapseAnaphoraRequest {
  semantic: string;
  parentSolutionId?: string;
}

export interface GswbTptpBatchItem {
  name: string;
  semantic: string;
}

export interface GswbTptpBatchResult {
  /** Empty if the item's collapse rejected the reading. */
  tptp: string;
  semantic?: string;
  /** Why the collapse rejected the reading. Must be surfaced: the item has no TPTP. */
  rejection?: string;
  /** The reading the item was collapsed with: the sequence's, a check's rebased one, or the
   *  context's part of it. */
  anaphoraMapping?: string;
  presuppositionMapping?: string;
  /** For a check: the sequence's state labels used by the reading -> the check's. */
  stateMap?: Record<string, string>;
  collapseReport?: string;
  /** Pronouns in this item the mapping did not bind, named as in `semantic`. Their ant(x)
   *  marker was dropped, so each is a new referent, equal to no other. */
  unresolvedPronouns?: string[];
}

/** One reading's items: `sequence` (the PCDRS, A: and P: inline), `context` and the four
 *  checks, which GSWB collapses with the sequence's reading. */
export interface GswbCollapseAndTptpBatchRequest {
  parentSolutionId?: string;
  items: GswbTptpBatchItem[];
  typed: boolean;
}

export interface GswbCollapseAndTptpBatchOutput {
  parentSolutionId?: string;
  /** Keyed by the requesting GswbTptpBatchItem.name, one entry per item. */
  results: Record<string, GswbTptpBatchResult>;
}

export interface GswbSequenceMergeRequest {
  /** The ordered semantic parents; GSWB needs at least one, each with its id. */
  parts: GswbSemanticMergePart[];
  solutionKey?: string;
  mcSetId?: string;
  resolveDrs?: boolean;
}

export interface GswbSemanticMergePart {
  id?: string;
  sentenceId?: string;
  proofId?: string;
  syntacticOrigin?: string;
  mcSetId?: string;
  semantic: string;
  graph?: LigerStructure;
  /** Moves every `SRC iN` of `graph` by this much before the merge (GSWB): a sentence's
   *  reading derived on its own, appended to a discourse, gets its part's
   *  `LigerSequencePart.sourceIndexOffset`. Absent/0 for a part already numbered in the
   *  sequence, such as the discourse it is appended to. */
  sourceIndexOffset?: number;
  provenance?: Record<string, any>;
}

export interface GswbReasoningCheckAst {
  semantic: string;
  ast: LigerStructure;
}

export interface GswbReasoningCheckAstsOutput {
  checks: Record<string, GswbReasoningCheckAst>;
}

export interface GswbReasoningCheckAstsRequest {
  premiseAsts: LigerStructure[];
  hypothesisAsts: LigerStructure[];
  typed: boolean;
}

/** How GSWB proved one set of meaning constructors (GswbDerivation). */
export interface GswbDerivation {
  mcSetId: string;
  solutionKey?: string | null;
  /** The readings the set yielded; empty when it has none. */
  solutionIds: string[];
  /** Each reading's natural-deduction proof, by solution id. */
  proofTrees?: { [solutionId: string]: GswbProofNode };
  /** A set without a reading: the largest derivations that could not be combined any further. */
  partialProofTrees?: GswbProofNode[];
  /** Lev: the set's graph analysis. */
  graph?: { graphElements: any } | null;
  /** Hepple: each reading's natural-deduction proof, by solution id. */
  proofs?: { [solutionId: string]: string };
  /** Hepple, a set without a reading: why. */
  explanation?: string | null;
}

/** A step of a natural-deduction proof: what it concludes, by which rule, from which premises. */
export interface GswbProofNode {
  /** 'E': the first premise applied to the second; 'I': a hypothesis discharged; null: a leaf. */
  rule: 'E' | 'I' | null;
  /** A leaf: its number, if it is a hypothesis; an 'I' step: the one it discharges. */
  hypothesis?: number | null;
  glue: string;
  meaning: string;
  /** The meaning without its lambdas, cut off where it is long. */
  shortMeaning: string;
  /** A leaf: the SYN-ID of its meaning constructor, if it has one. */
  sourceIndex?: number | null;
  premises: GswbProofNode[];
}

export interface GswbOutput {
  solutions: GswbSolution[];
  synSemMapping?: SynSemMapping;
  log: string;
  /** One per set of meaning constructors, from /deduce: the readings' proofs always, the rest
   *  (graph, text, partial proofs) with explainFail. */
  derivations?: GswbDerivation[] | null;
  discriminants: GswbDiscriminant[];
  /** Only in sessions parsed before docs/plans/DERIVE_ONCE_REBASE_PLAN.md (xleplusglue): the
   *  sentence was derived inside its discourse item's sequence, so its readings are numbered
   *  into that sequence. Such a sentence is derived again on its own before inference
   *  (regression `rederiveInSequenceOutputs`); a parse no longer sets it. */
  derivedInSequence?: { itemId: string; sentenceIndex: number };
  /** Milliseconds GSWB took for this deduction. */
  elapsedMs?: number;
  /** Why the sentence has no readings, when it was not derived or derived nothing -- e.g.
   *  an earlier sentence of its item has no semantics. */
  failure?: string;
}

export interface RegressionParseResult {
  sentence_id: string;
  sentence: string;
  noOfAppliedRules: number;
  noOfMCsets: number;
  noOfSolutions: number;
  ligerGraph: LigerWebGraph;
  ligerMCsets: string;
  allMCs: any;
  gswbSolutions: GswbSolution[];
  gswbDerivation: any;
  result_type: 'parseResult';
  discriminants?: GswbDiscriminant[];
}

export interface RegressionInferenceResult {
  id: string;
  premises: string[];
  conclusion: string;
  predictedLabel: string;
  goldLabel: string;
  premiseIds: string[];
  conclusionIds: string[];
  mismatch: boolean;
  glyphs: string[];
  /** Which readings were reasoned over (see VampirePreferences.reading_selection): `used` of
   *  the item's `total` discourse readings. `applied` is false when the selection needed the LM
   *  ranking and there was none, so every reading was used. */
  readingSelection?: ReadingSelection & { applied: boolean; used: number; total: number };
}

/** One line of the inference report: an NLI item, and whatever is known about it so far.
 *
 *  The report lists every item from the moment parsing finishes, so `data` is often a
 *  placeholder with no predicted label rather than a real verdict -- `status` is what
 *  says which, and keeps an empty label from being rendered as a mismatch. */
export interface InferenceReportRow {
  id: string;
  /** `unparsed`: at least one of the item's sentences has no reading, so the item cannot
   *  contribute to a run at all. `pending`: parsed, not yet run. `running`: the item the
   *  progress record currently names. `done`: has a verdict. `failed`: ran, no verdict. */
  status: 'unparsed' | 'pending' | 'running' | 'done' | 'failed';
  /** False for `unparsed` items, which cannot be run and so cannot be selected. */
  selectable: boolean;
  data: RegressionInferenceResult;
  /** Why the item produced no verdict; empty unless `status` is `failed`. */
  reason: string;
  /** The sentence texts that have no reading; empty unless `status` is `unparsed`. */
  unparsedSentences: string[];
}

export interface RegressionSessionSummary {
  sessionKey: string;
  displayLabel: string;
  createdAt: string;
  updatedAt: string;
  parseCount: number;
  inferenceCount: number;
  hasParseResults: boolean;
  hasInferenceResults: boolean;
  sentenceCount?: number;
  failedParseCount?: number;
  mismatchCount?: number;
}

export interface RegressionSessionFilePart {
  filename: string;
  text: string;
  loadedText: string;
}

export interface RegressionSessionMetadata {
  id: string;
  redisSessionKey: string;
  createdAt: string;
  updatedAt: string;
  testsuiteUpdateMode: 'write' | 'append';
  hasRunVampire: boolean;
  /** The "Run inference after parsing" checkbox. Parsing used to continue into Vampire
   *  unconditionally, so there was no way to parse a testsuite, look at the readings and
   *  stop. Defaults to TRUE everywhere it is read, including for stored sessions written
   *  before the field existed -- those ran inference, and reading a missing field as
   *  `false` would silently turn it off for every one of them. */
  enableInference: boolean;
}

export interface RegressionSessionInputs {
  grammarPath: string;
  /** The session's parser; absent means XLE (sessions saved before UD parsing). */
  parser?: SyntaxSource;
  /** The XLE analysis limit of the session's last parse; absent means LiGER's default. */
  maxAnalyses?: number;
  testsuite: RegressionSessionFilePart;
  rules: RegressionSessionFilePart;
  /** Post-processing rules of the loaded LiGER rule set. Missing in sessions saved before
   *  LiGER configs existed; those get them back by reloading `rules.filename`. */
  pragmaticsRules?: string;
  axioms: RegressionSessionFilePart;
  /** The text of every rule and axiom file of the rule set `rules.filename` names, edits
   *  included, keyed by path: restoring the session reopens that rule set with this text,
   *  over whatever is on disk now. Missing in sessions saved before the LiGER workspace. */
  ruleSetFiles?: Record<string, string>;
  /** How that rule set was chosen: the grammar's own config, or picked by hand. */
  ruleSetOrigin?: 'default' | 'grammar' | 'selected';
  /** Rule and axiom files of that rule set left out of runs, by path. Missing: none. */
  ruleSetExcluded?: string[];
  gswbPreferences: GswbPreferences;
  vampirePreferences: VampirePreferences;
}

export interface RegressionSessionAnalysisSystem {
  sentenceMap: Record<string, string>;
  regressionTestItems: any[];
  regressionTestResults: RegressionParseResult[];
  inferenceResults: RegressionInferenceResult[];
}

export interface RegressionSessionAnalysisHuman {
  selectedSolutionIdsBySentence: Record<string, string[]>;
  selectedScopeIdsBySentence: Record<string, string[]>;
  selectedMcIdsBySentence: Record<string, string[]>;
  /** Solutions hidden by hand in a sentence's solutions dialog; absent in older sessions. */
  hiddenSolutionIdsBySentence?: Record<string, string[]>;
}

export interface RegressionSessionAnalysis {
  system: RegressionSessionAnalysisSystem;
  human: RegressionSessionAnalysisHuman;
  save_state: RegressionSessionSaveState;
  /** The report on the parse and inference steps the session holds (see run-report.ts).
   *  Absent in sessions saved before it existed. */
  report?: RegressionRunReport;
  /** v4: **one XlePlusGlueDocument per NLI item**, keyed by item id -- or per sentence id
   *  when a run has no NLI items (a parse-only testsuite). Each is exactly the shape chat
   *  builds per conversation and glue-vis per discourse: one document is one discourse.
   *
   *  v3 held a single session-wide document instead. That made every id have to be unique
   *  across the whole testsuite, made one item's invalid registration invalidate the
   *  document every other item lived in, and -- the reason it cannot stay -- forced two
   *  items quoting the same sentence to share one `SentenceAnalysis`, when the same
   *  sentence may legitimately be disambiguated differently per item. Every sentence is an
   *  individual parse per document; that duplication is the model working, not a cost.
   *
   *  `system.inferenceResults` is a *view* over these documents' `reasoningUpdates` -- it
   *  is still written so a v2 reader and the confusion matrix keep working, but the
   *  documents are the record. `system.regressionTestItems`/`regressionTestResults` are
   *  not views: they describe the testsuite and the parse phase, not reasoning. */
  documents: Record<string, XlePlusGlueDocument>;
  /** Each document's per-update human selections (reading selection, pragmatic selection),
   *  keyed by item, then update id; stored apart so a pick patches a few bytes, not the
   *  document. Absent in sessions saved before it: their selections sit in the documents. */
  documentSelections?: Record<string, Record<string, StoredDiscourseSelections>>;
}

export interface RegressionSessionSaveState {
  lastGswbOutputs: Record<string, GswbOutput> | null;
  lastAnnotations: Record<string, LigerSolutionAnnotationResponse> | null;
  lastVampireResults: Record<string, check[]> | null;
  /** The logic type of the last inference run, set when it starts. Parsing does not depend
   *  on it: grammar axioms stay untranslated until Vampire encodes them for a run. */
  lastLogicType: 'fof' | 'tff';
  lastVampireScopeIdsBySentence: Record<string, string[]>;
  lastVampireMcIdsBySentence: Record<string, string[]>;
  lastVampireSolutionIdsBySentence: Record<string, string[]>;
  sortedMCmap: Record<string, any>;
}

/** v6 records the reading selection (`reading_selection`, `readingSelection`) where v5 had
 *  the anaphora selection; v5 dropped v4's derived joins from the pragmatic layer; v4 holds
 *  one XlePlusGlueDocument per NLI item under `analysis.documents`. The store
 *  (Redis/redis_store.py) dispatches on this: a v5 session is upgraded to v6 on read and on
 *  write, anything else is refused. */
export const REGRESSION_SESSION_SCHEMA_VERSION = 6;

export interface RegressionSessionDocument {
  schemaVersion: typeof REGRESSION_SESSION_SCHEMA_VERSION;
  metadata: RegressionSessionMetadata;
  inputs: RegressionSessionInputs;
  analysis: RegressionSessionAnalysis;
}

export interface RegressionTestingSession {
  id: string;
  redisSessionKey: string;
  createdAt: string;
  updatedAt: string;
  grammarPath: string;
  /** The session's parser; absent means XLE. */
  parser?: SyntaxSource;
  /** The XLE analysis limit the session last parsed with; absent means LiGER's default. */
  maxAnalyses?: number;
  testsuiteUpdateMode: 'write' | 'append';
  testsuiteText: string;
  rulesText: string;
  axiomsText: string;
  testsuiteFilename: string;
  rulesFilename: string;
  axiomsFilename: string;
  testsuiteLoadedText: string;
  rulesLoadedText: string;
  axiomsLoadedText: string;
  /** Post-processing (pragmatics) rules that came with the loaded rules file or config. */
  pragmaticsRulesText: string;
  /** Per-file text of the rule set (see RegressionSessionInputs.ruleSetFiles); null in a
   *  session saved before the LiGER workspace. */
  ruleSetFiles: Record<string, string> | null;
  ruleSetOrigin: 'default' | 'grammar' | 'selected' | null;
  /** Files of the rule set left out of runs (see RegressionSessionInputs.ruleSetExcluded). */
  ruleSetExcluded: string[];
  gswbPreferences: GswbPreferences;
  vampirePreferences: VampirePreferences;
  sentenceMap: Record<string, string>;
  regressionTestItems: any[];
  regressionTestResults: RegressionParseResult[];
  /** Derived from `analysisDocument.reasoningUpdates` for LFGxDRT runs (see
   *  `inferenceResultsFromDocument`), computed directly from Vampire's checks otherwise.
   *  Kept as a stored array either way: the confusion matrix and the saved-results view
   *  read it, and a v2 reader has nothing else. */
  inferenceResults: RegressionInferenceResult[];
  /** v4: one document per NLI item (or per sentence, for a parse-only run), keyed by
   *  item/sentence id. Each holds that item's own sentences, its merged sequence, and its
   *  ReasoningUpdate (`ru-n3`) with one assignment per reading x rule branch x anaphora
   *  branch. See RegressionSessionAnalysis.documents for why this is per item. */
  analysisDocuments: Record<string, XlePlusGlueDocument>;
  selectedSolutionIdsBySentence: Record<string, string[]>;
  selectedScopeIdsBySentence: Record<string, string[]>;
  selectedMcIdsBySentence: Record<string, string[]>;
  /** Solutions hidden by hand in a sentence's solutions dialog, as a discourse's readings are
   *  (its pragmatic selection's hidden readings): not shown, not selected, not reasoned over. */
  hiddenSolutionIdsBySentence: Record<string, string[]>;
  lastGswbOutputs: Record<string, GswbOutput> | null;
  lastAnnotations: Record<string, LigerSolutionAnnotationResponse> | null;
  lastVampireResults: Record<string, check[]> | null;
  lastLogicType: 'fof' | 'tff';
  lastVampireScopeIdsBySentence: Record<string, string[]>;
  lastVampireMcIdsBySentence: Record<string, string[]>;
  lastVampireSolutionIdsBySentence: Record<string, string[]>;
  sortedMCmap: Record<string, any>;
  hasRunVampire: boolean;
  /** See RegressionSessionMetadata.enableInference. Defaults to true. */
  enableInference: boolean;
  report: RegressionRunReport;
}

function createRegressionSessionFilePart(filename = '', text = '', loadedText = text): RegressionSessionFilePart {
  return {
    filename,
    text,
    loadedText,
  };
}

function cloneRegressionParseResult(result: RegressionParseResult): RegressionParseResult {
  return {
    ...result,
    ligerGraph: result.ligerGraph ? {
      ...result.ligerGraph,
      graphElements: (result.ligerGraph.graphElements ?? []).map(element => ({
        ...element,
        data: { ...(element.data ?? {}) },
      })),
    } : result.ligerGraph,
    gswbSolutions: (result.gswbSolutions ?? []).map(solution => ({ ...solution })),
    discriminants: (result.discriminants ?? []).map(discriminant => ({
      ...discriminant,
      associatedSolutions: [...(discriminant.associatedSolutions ?? [])],
      instantiations: [...(discriminant.instantiations ?? [])],
    })),
  };
}

function cloneRegressionInferenceResult(result: RegressionInferenceResult): RegressionInferenceResult {
  return {
    ...result,
    premises: [...(result.premises ?? [])],
    premiseIds: [...(result.premiseIds ?? [])],
    conclusionIds: [...(result.conclusionIds ?? [])],
    glyphs: [...(result.glyphs ?? [])],
  };
}

function cloneGswbOutput(output: GswbOutput): GswbOutput {
  return {
    ...output,
    solutions: (output?.solutions ?? []).map(solution => ({ ...solution })),
    discriminants: (output?.discriminants ?? []).map(discriminant => ({
      ...discriminant,
      associatedSolutions: [...(discriminant.associatedSolutions ?? [])],
      instantiations: [...(discriminant.instantiations ?? [])],
    })),
  };
}

export function createRegressionAnalysisDocument(sessionId: string): XlePlusGlueDocument {
  return {
    id: `analysis-${sessionId}`,
    semanticType: 'lfgxdrt',
    sentences: [],
    sequences: [],
    elements: [],
    discourseUpdates: [],
    reasoningUpdates: [],
  };
}

/** The persisted form of one reasoning check.
 *
 *  `graph` and `semanticSvg` are dropped rather than stored: a regression run persists one
 *  assignment per reading x rule branch x anaphora branch, and one graph per check of each
 *  is what makes the autosave payload unmanageable. They are rebuildable from the TPTP's
 *  source; the TPTP itself is not rebuildable from anything, so it stays. */
function persistedReasoningCheck(check: ReasoningCheck): ReasoningCheck {
  const { tptp, canonicalSemantic, anaphoraMapping, presuppositionMapping, stateMap, collapseReport } = check ?? {} as ReasoningCheck;
  return { tptp: tptp ?? '', ...(canonicalSemantic ? { canonicalSemantic } : {}),
    ...(anaphoraMapping ? { anaphoraMapping } : {}), ...(presuppositionMapping ? { presuppositionMapping } : {}),
    ...(stateMap ? { stateMap } : {}), ...(collapseReport ? { collapseReport } : {}) };
}

/** The parse response as STORED: without these fields nothing reads back.
 *
 *  Measured on an 11 MB session (`first-test`): `sentenceAnalysis` 1.93 MB and
 *  `structureVariants` 1.19 MB, against `structureJson` 1.19 MB that IS read. The first
 *  re-wraps the same structure the solution already carries; the second is not read
 *  anywhere in the client at all. Together they were a quarter of every autosave for
 *  nothing.
 *
 *  `graph` joins them (0.82 MB of `first-test-ambig`). It is a LigerWebGraph rendering
 *  companion, derivable from the `structureJson` stored beside it, and its one reader --
 *  regression's batchSyntaxFor, which copies it onto a SyntacticAnalysis -- feeds a field that no
 *  persisted document is ever read back for. See persistedAnalysisDocument.
 *
 *  They stay on the in-memory session -- this narrows the persisted copy only, so live
 *  proof-input building (which does use `sentenceAnalysis`, off the fresh response) is
 *  unaffected. Same principle as persistedReasoningCheck dropping check graphs. */
function persistedAnnotation(annotation: LigerSolutionAnnotationResponse): LigerSolutionAnnotationResponse {
  return {
    ...annotation,
    solutions: (annotation?.solutions ?? []).map(solution => {
      // LiGER no longer sends the variant fields (one solution per rule branch since
      // liger 4e98be9); stripping them keeps a re-saved older session from writing them back.
      const { sentenceAnalysis, structureVariants, structureVariantGraphs, graph, ...kept } = solution as any;
      return kept;
    }),
  };
}

/** The document as STORED: without the syntax graphs, which nothing ever reads back.
 *
 *  Every SyntacticAnalysis carries a `graph` (LigerWebGraph) beside its `structure`. It is
 *  a rendering companion LiGER builds from that same structure's constraints and
 *  annotations, so it is derivable from what sits next to it -- the same argument that
 *  removed the tier-A/tier-B joins from DiscourseUpdate.
 *
 *  Nothing reads it back from persistence, on any surface:
 *   - chat and analysis documents are never rehydrated at all -- `data.service` has only
 *     PUT and DELETE for `analysis_document`/`chat_document`, no GET;
 *   - a regression session IS rehydrated, but its only renderer of a stored syntax graph
 *     (`LigerVisComponent.displaySequenceAnalysis`) is called from glue-vis alone, against
 *     the live in-memory document, never from regression.
 *
 *  Measured on `first-test-ambig`: 0.65 MB across sentence syntax and 1.17 MB across
 *  sequence syntax, of an 11.8 MB session.
 *
 *  Applied uniformly by all three surfaces, so the stored shape stays identical across
 *  them -- narrowing this in one place only would break exactly the parity the shared
 *  pipeline exists to keep. The in-memory document is untouched, so everything that does
 *  render a graph goes on rendering it. */
/**
 * The readings of a discourse update as STORED: each distinct choice once, in a `choiceTable`
 * beside them, and each reading's `choices` as indices into it. GSWB lists every choice a
 * reading holds with its full labels, and a long discourse has tens of thousands of readings
 * holding the same few dozen choices: 150 of 243 MB of a stored session were choices, which
 * took the session store down. In memory the readings stay as they are; regression's reader
 * expands them again (`expandedDiscourseUpdate`).
 *
 * Cached by the readings' array, which is never changed once built (pcdrs-readings), so a
 * save does not compact again, and the compacted array is what `storageFingerprint` caches
 * the fingerprint of.
 */
const COMPACTED_DISCOURSE = new WeakMap<DiscourseAnalysis[], { discourse: unknown[]; choiceTable?: PragmaticChoice[] }>();
const STORAGE_JSON_CACHEABLE = new WeakSet<object>();

function compactedDiscourse(discourse: DiscourseAnalysis[]): { discourse: unknown[]; choiceTable?: PragmaticChoice[] } {
  const cached = COMPACTED_DISCOURSE.get(discourse);
  if (cached) return cached;
  let compacted: { discourse: unknown[]; choiceTable?: PragmaticChoice[] };
  if (!discourse.some(reading => Array.isArray(reading.choices))) {
    compacted = { discourse: [...discourse] };
  } else {
    const index = new Map<string, number>();
    const choiceTable: PragmaticChoice[] = [];
    compacted = {
      discourse: discourse.map(reading => !Array.isArray(reading.choices) ? reading : {
        ...reading,
        choices: reading.choices.map(choice => {
          const key = JSON.stringify(choice);
          let position = index.get(key);
          if (position === undefined) {
            position = choiceTable.length;
            choiceTable.push(choice);
            index.set(key, position);
          }
          return position;
        }),
      }),
      choiceTable,
    };
  }
  STORAGE_JSON_CACHEABLE.add(compacted.discourse);
  COMPACTED_DISCOURSE.set(discourse, compacted);
  return compacted;
}

/** A discourse update as stored: see `compactedDiscourse`. */
function storedDiscourseUpdate(update: DiscourseUpdate): DiscourseUpdate {
  if (!Array.isArray(update?.discourse)) return update;
  return { ...update, ...compactedDiscourse(update.discourse) } as unknown as DiscourseUpdate;
}

/** The inverse of `storedDiscourseUpdate`; an update stored before the table is as it was. */
export function expandedDiscourseUpdate(update: DiscourseUpdate): DiscourseUpdate {
  const { choiceTable, ...rest } = (update ?? {}) as DiscourseUpdate & { choiceTable?: PragmaticChoice[] };
  if (!Array.isArray(choiceTable)) return update;
  return {
    ...rest,
    discourse: (rest.discourse ?? []).map(reading => !Array.isArray(reading.choices) ? reading : {
      ...reading,
      choices: (reading.choices as unknown as number[]).map(position => choiceTable[position]),
    }),
  };
}

/**
 * The JSON of a stored session or a part of it: what a save sends. Built only for what is
 * sent, one part at a time: a full bank is ~500 MB of JSON, past what one string or a tab's
 * heap can hold next to the session itself (the tab crashed saving it, 2026-11-04). What is
 * unchanged is told by `storageFingerprint`, which keeps no text.
 */
export function storageJson(value: unknown): string {
  return JSON.stringify(value ?? null);
}

/** Each compacted readings array's fingerprint, computed once: the arrays never change once
 *  built (`compactedDiscourse`), and they are the bulk of a session. */
const STORAGE_FINGERPRINT = new WeakMap<object, string>();
/** Stands for a readings array in the text a fingerprint hashes; JSON escapes the NULs, so no
 *  serialized value can produce it. */
const FINGERPRINT_PART = '\u0000readings\u0000';

/**
 * A short fingerprint of `value`'s storage JSON: equal for equal JSON, and (but for a
 * 53-bit hash collision) different otherwise. Autosave compares these to find what changed,
 * instead of keeping the session's JSON twice. Each readings array is hashed once ever, and
 * the text hashed per call is the value without its readings.
 */
export function storageFingerprint(value: unknown): string {
  const parts: string[] = [];
  const text = JSON.stringify(value ?? null, (_key, entry) => {
    if (entry && typeof entry === 'object' && STORAGE_JSON_CACHEABLE.has(entry)) {
      let fingerprint = STORAGE_FINGERPRINT.get(entry);
      if (fingerprint === undefined) {
        const json = JSON.stringify(entry);
        fingerprint = `${json.length}:${hash53(json)}`;
        STORAGE_FINGERPRINT.set(entry, fingerprint);
      }
      parts.push(fingerprint);
      return FINGERPRINT_PART;
    }
    return entry;
  });
  return parts.length ? `${text.length}:${hash53(text)}[${parts.join(',')}]` : `${text.length}:${hash53(text)}`;
}

/** cyrb53: a fast 53-bit string hash (public domain, bryc). */
function hash53(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export function persistedAnalysisDocument(document: XlePlusGlueDocument): XlePlusGlueDocument {
  const withoutGraphs = (entries: SyntacticAnalysis[] | undefined) =>
    (entries ?? []).map(entry => {
      const { graph, ...kept } = entry as any;
      return kept as SyntacticAnalysis;
    });
  return {
    ...document,
    sentences: (document?.sentences ?? []).map(sentence => ({
      ...sentence,
      syntax: withoutGraphs(sentence.syntax),
    })),
    sequences: (document?.sequences ?? []).map(sequence => ({
      ...sequence,
      syntax: withoutGraphs(sequence.syntax),
    })),
    discourseUpdates: (document?.discourseUpdates ?? []).map(update => storedDiscourseUpdate(update)),
  };
}

/** A discourse update's human selections, stored apart from its document
 *  (`analysis.documentSelections`): a pick changes them, and the document is large. */
export interface StoredDiscourseSelections {
  readingSelection?: ReadingSelection;
  pragmaticSelection?: PragmaticSelection;
}

function withoutSelections(document: XlePlusGlueDocument): XlePlusGlueDocument {
  return {
    ...document,
    discourseUpdates: (document.discourseUpdates ?? []).map(update => {
      const { readingSelection, pragmaticSelection, ...rest } = update;
      return rest as DiscourseUpdate;
    }),
  };
}

function selectionsOf(document: XlePlusGlueDocument): Record<string, StoredDiscourseSelections> {
  return Object.fromEntries((document?.discourseUpdates ?? [])
    .filter(update => update.readingSelection || update.pragmaticSelection)
    .map(update => [update.id, {
      ...(update.readingSelection ? { readingSelection: update.readingSelection } : {}),
      ...(update.pragmaticSelection ? { pragmaticSelection: update.pragmaticSelection } : {}),
    }]));
}

/** Whether two ReasoningUpdates say the same thing, ignoring the fields that move on
 *  their own: the update's own `createdAt`/`updatedAt` and each verdict's `computedAt`.
 *
 *  Regression rebuilds every update from `preparedNliPairs` on each 15s results poll, so
 *  the overwhelming majority of rebuilds are identical to what is already stored. Without
 *  this the timestamps alone made every rebuild differ, and since the autosave diffs by
 *  section path with `analysis.documents` as one path, that re-uploaded every item's
 *  document each poll -- 4.9 MB on a 6-item ambiguous session, roughly 200 MB over a
 *  ten-minute run, none of it new. */
export function sameReasoningUpdate(left: ReasoningUpdate, right: ReasoningUpdate): boolean {
  const comparable = (update: ReasoningUpdate) => {
    const { createdAt, updatedAt, ...rest } = update ?? ({} as ReasoningUpdate);
    return {
      ...rest,
      assignments: (rest.assignments ?? []).map(assignment => {
        if (!assignment?.verdict) return assignment;
        const { computedAt, ...verdict } = assignment.verdict as any;
        return { ...assignment, verdict };
      }),
    };
  };
  return JSON.stringify(comparable(left)) === JSON.stringify(comparable(right));
}

function persistedReasoningUpdate(update: ReasoningUpdate): ReasoningUpdate {
  return {
    ...update,
    premiseElementIds: [...(update.premiseElementIds ?? [])],
    hypothesisElementIds: [...(update.hypothesisElementIds ?? [])],
    assignments: (update.assignments ?? []).map(assignment => ({
      ...assignment,
      premiseSemanticIds: [...(assignment.premiseSemanticIds ?? [])],
      hypothesisSemanticIds: [...(assignment.hypothesisSemanticIds ?? [])],
      checks: Object.fromEntries(Object.entries(assignment.checks ?? {})
        .map(([name, check]) => [name, persistedReasoningCheck(check)])) as ReasoningCheckSet,
    })),
  };
}

export function regressionSessionToDocument(session: Partial<RegressionTestingSession>): RegressionSessionDocument {
  const createdAt = String(session?.createdAt ?? new Date().toISOString());
  const updatedAt = String(session?.updatedAt ?? createdAt);
  const sessionId = String(session?.id ?? session?.redisSessionKey ?? `session-${createdAt.replace(/[:.]/g, '-').replace('T', '_')}`);
  const redisSessionKey = String(session?.redisSessionKey ?? sessionId);

  return {
    schemaVersion: REGRESSION_SESSION_SCHEMA_VERSION,
    metadata: {
      id: sessionId,
      redisSessionKey,
      createdAt,
      updatedAt,
      testsuiteUpdateMode: session?.testsuiteUpdateMode ?? 'write',
      hasRunVampire: Boolean(session?.hasRunVampire),
      enableInference: session?.enableInference ?? true,
    },
    inputs: {
      grammarPath: String(session?.grammarPath ?? ''),
      ...(recordedSyntaxSource(session?.parser) ? { parser: recordedSyntaxSource(session?.parser) } : {}),
      ...(validMaxAnalyses(session?.maxAnalyses) ? { maxAnalyses: session!.maxAnalyses } : {}),
      testsuite: createRegressionSessionFilePart(
        String(session?.testsuiteFilename ?? ''),
        String(session?.testsuiteText ?? ''),
        String(session?.testsuiteLoadedText ?? session?.testsuiteText ?? ''),
      ),
      rules: createRegressionSessionFilePart(
        String(session?.rulesFilename ?? ''),
        String(session?.rulesText ?? ''),
        String(session?.rulesLoadedText ?? session?.rulesText ?? ''),
      ),
      pragmaticsRules: String(session?.pragmaticsRulesText ?? ''),
      axioms: createRegressionSessionFilePart(
        String(session?.axiomsFilename ?? ''),
        String(session?.axiomsText ?? ''),
        String(session?.axiomsLoadedText ?? session?.axiomsText ?? ''),
      ),
      ...(session?.ruleSetFiles ? { ruleSetFiles: { ...session.ruleSetFiles } } : {}),
      ...(session?.ruleSetOrigin ? { ruleSetOrigin: session.ruleSetOrigin } : {}),
      ...(session?.ruleSetExcluded?.length ? { ruleSetExcluded: [...session.ruleSetExcluded] } : {}),
      gswbPreferences: { ...(session?.gswbPreferences ?? createRegressionTestingSession().gswbPreferences) },
      vampirePreferences: { ...(session?.vampirePreferences ?? createRegressionTestingSession().vampirePreferences) },
    },
    analysis: {
      system: {
        sentenceMap: { ...(session?.sentenceMap ?? {}) },
        regressionTestItems: (session?.regressionTestItems ?? []).map(item => ({ ...item })),
        regressionTestResults: (session?.regressionTestResults ?? []).map(result => cloneRegressionParseResult(result)),
        inferenceResults: (session?.inferenceResults ?? []).map(result => cloneRegressionInferenceResult(result)),
      },
      human: {
        selectedSolutionIdsBySentence: { ...(session?.selectedSolutionIdsBySentence ?? {}) },
        selectedScopeIdsBySentence: { ...(session?.selectedScopeIdsBySentence ?? {}) },
        selectedMcIdsBySentence: { ...(session?.selectedMcIdsBySentence ?? {}) },
        hiddenSolutionIdsBySentence: { ...(session?.hiddenSolutionIdsBySentence ?? {}) },
      },
      save_state: {
        lastGswbOutputs: session?.lastGswbOutputs ? Object.fromEntries(Object.entries(session.lastGswbOutputs).map(([key, value]) => [key, cloneGswbOutput(value)])) : null,
        lastAnnotations: session?.lastAnnotations
          ? Object.fromEntries(Object.entries(session.lastAnnotations)
            .map(([key, annotation]) => [key, persistedAnnotation(annotation)]))
          : null,
        lastVampireResults: session?.lastVampireResults ? Object.fromEntries(Object.entries(session.lastVampireResults).map(([key, value]) => [key, (value ?? []).map(item => ({ ...item }))])) : null,
        lastLogicType: session?.lastLogicType ?? 'fof',
        lastVampireScopeIdsBySentence: { ...(session?.lastVampireScopeIdsBySentence ?? {}) },
        lastVampireMcIdsBySentence: { ...(session?.lastVampireMcIdsBySentence ?? {}) },
        lastVampireSolutionIdsBySentence: { ...(session?.lastVampireSolutionIdsBySentence ?? {}) },
        sortedMCmap: { ...(session?.sortedMCmap ?? {}) },
      },
      // No `updatedAt` stamp of its own here: the document carries the timestamp of the
      // last change to the document, and the session snapshot is fingerprinted to decide
      // whether an autosave is needed. Re-stamping it on every snapshot would make every
      // fingerprint unique and turn autosave into a loop.
      report: JSON.parse(JSON.stringify(session?.report ?? emptyRunReport())),
      documents: Object.fromEntries(
        Object.entries(session?.analysisDocuments ?? {}).map(([key, document]) => [key, {
          ...withoutSelections(persistedAnalysisDocument(document)),
          reasoningUpdates: (document?.reasoningUpdates ?? [])
            .map(update => persistedReasoningUpdate(update)),
        }])),
      documentSelections: Object.fromEntries(
        Object.entries(session?.analysisDocuments ?? {})
          .map(([key, document]) => [key, selectionsOf(document)] as const)
          .filter(([, selections]) => Object.keys(selections).length)),
    },
  };
}

/** Reads `analysis.documents` -- one XlePlusGlueDocument per NLI item.
 *
 *  No v3 fallback: v2/v3 sessions are refused by the store (they were dropped along with
 *  its contents on 2026-08-21), so a payload reaching here is always v4. Wrapping a
 *  legacy single document would only mask a store that let something through. */
function regressionDocumentsFrom(analysis: any, sessionId: string): Record<string, XlePlusGlueDocument> {
  const documents = analysis?.documents;
  if (!documents || typeof documents !== 'object') {
    return {};
  }
  // Sessions stored before `documentSelections` keep the selections in their documents.
  const selections = analysis?.documentSelections && typeof analysis.documentSelections === 'object'
    ? analysis.documentSelections as Record<string, Record<string, StoredDiscourseSelections>>
    : null;
  return Object.fromEntries(Object.entries(documents).map(([key, value]) => {
    const document = { ...createRegressionAnalysisDocument(`${sessionId}-${key}`), ...(value as XlePlusGlueDocument) };
    return [key, {
      ...document,
      discourseUpdates: (document.discourseUpdates ?? []).map(stored => {
        const update = expandedDiscourseUpdate(stored);
        if (!selections) return update;
        const { readingSelection, pragmaticSelection, ...rest } = update;
        return { ...rest, ...(selections[key]?.[update.id] ?? {}) } as DiscourseUpdate;
      }),
    }];
  }));
}

export function regressionDocumentToSession(document: any): RegressionTestingSession {
  const base = createRegressionTestingSession();
  const metadata = document?.metadata ?? {};
  const inputs = document?.inputs ?? {};
  const analysis = document?.analysis ?? {};
  const system = analysis?.system ?? {};
  const human = analysis?.human ?? {};
  const saveState = analysis?.save_state ?? analysis?.saveState ?? {};

  const testsuite = inputs?.testsuite ?? {};
  const rules = inputs?.rules ?? {};
  const axioms = inputs?.axioms ?? {};

  return {
    ...base,
    id: String(metadata?.id ?? document?.id ?? document?.redisSessionKey ?? base.id),
    redisSessionKey: String(metadata?.redisSessionKey ?? document?.redisSessionKey ?? metadata?.id ?? document?.id ?? base.redisSessionKey),
    createdAt: String(metadata?.createdAt ?? document?.createdAt ?? base.createdAt),
    updatedAt: String(metadata?.updatedAt ?? document?.updatedAt ?? base.updatedAt),
    grammarPath: String(inputs?.grammarPath ?? document?.grammarPath ?? ''),
    parser: recordedSyntaxSource(inputs?.parser ?? document?.parser),
    maxAnalyses: validMaxAnalyses(inputs?.maxAnalyses) ? inputs.maxAnalyses : undefined,
    testsuiteUpdateMode: metadata?.testsuiteUpdateMode === 'append' ? 'append' : (document?.testsuiteUpdateMode === 'append' ? 'append' : 'write'),
    testsuiteText: String(testsuite?.text ?? document?.testsuiteText ?? ''),
    rulesText: String(rules?.text ?? document?.rulesText ?? ''),
    axiomsText: String(axioms?.text ?? document?.axiomsText ?? ''),
    testsuiteFilename: String(testsuite?.filename ?? document?.testsuiteFilename ?? ''),
    rulesFilename: String(rules?.filename ?? document?.rulesFilename ?? ''),
    axiomsFilename: String(axioms?.filename ?? document?.axiomsFilename ?? ''),
    testsuiteLoadedText: String(testsuite?.loadedText ?? document?.testsuiteLoadedText ?? testsuite?.text ?? document?.testsuiteText ?? ''),
    rulesLoadedText: String(rules?.loadedText ?? document?.rulesLoadedText ?? rules?.text ?? document?.rulesText ?? ''),
    axiomsLoadedText: String(axioms?.loadedText ?? document?.axiomsLoadedText ?? axioms?.text ?? document?.axiomsText ?? ''),
    pragmaticsRulesText: String(inputs?.pragmaticsRules ?? document?.pragmaticsRulesText ?? ''),
    ruleSetFiles: inputs?.ruleSetFiles && typeof inputs.ruleSetFiles === 'object'
      ? { ...inputs.ruleSetFiles } : null,
    ruleSetOrigin: ['default', 'grammar', 'selected'].includes(inputs?.ruleSetOrigin) ? inputs.ruleSetOrigin : null,
    ruleSetExcluded: Array.isArray(inputs?.ruleSetExcluded)
      ? inputs.ruleSetExcluded.filter((path: unknown) => typeof path === 'string') : [],
    gswbPreferences: withSupportedGswbProver({ ...(inputs?.gswbPreferences ?? document?.gswbPreferences ?? base.gswbPreferences) }),
    vampirePreferences: { ...(inputs?.vampirePreferences ?? document?.vampirePreferences ?? base.vampirePreferences) },
    sentenceMap: { ...(system?.sentenceMap ?? document?.sentenceMap ?? {}) },
    regressionTestItems: Array.isArray(system?.regressionTestItems ?? document?.regressionTestItems) ? (system?.regressionTestItems ?? document?.regressionTestItems) : [],
    regressionTestResults: Array.isArray(system?.regressionTestResults ?? document?.regressionTestResults) ? (system?.regressionTestResults ?? document?.regressionTestResults).map((result: RegressionParseResult) => cloneRegressionParseResult(result)) : [],
    inferenceResults: Array.isArray(system?.inferenceResults ?? document?.inferenceResults) ? (system?.inferenceResults ?? document?.inferenceResults).map((result: RegressionInferenceResult) => cloneRegressionInferenceResult(result)) : [],
    analysisDocuments: regressionDocumentsFrom(analysis, String(metadata?.id ?? base.id)),
    selectedSolutionIdsBySentence: { ...(human?.selectedSolutionIdsBySentence ?? document?.selectedSolutionIdsBySentence ?? {}) },
    selectedScopeIdsBySentence: { ...(human?.selectedScopeIdsBySentence ?? document?.selectedScopeIdsBySentence ?? {}) },
    selectedMcIdsBySentence: { ...(human?.selectedMcIdsBySentence ?? document?.selectedMcIdsBySentence ?? {}) },
    hiddenSolutionIdsBySentence: { ...(human?.hiddenSolutionIdsBySentence ?? {}) },
    lastGswbOutputs: saveState?.lastGswbOutputs ?? document?.lastGswbOutputs ?? null,
    lastAnnotations: saveState?.lastAnnotations ?? document?.lastAnnotations ?? null,
    lastVampireResults: saveState?.lastVampireResults ?? document?.lastVampireResults ?? null,
    lastLogicType: saveState?.lastLogicType === 'tff' ? 'tff' : (document?.lastLogicType === 'tff' ? 'tff' : 'fof'),
    lastVampireScopeIdsBySentence: { ...(saveState?.lastVampireScopeIdsBySentence ?? document?.lastVampireScopeIdsBySentence ?? {}) },
    lastVampireMcIdsBySentence: { ...(saveState?.lastVampireMcIdsBySentence ?? document?.lastVampireMcIdsBySentence ?? {}) },
    lastVampireSolutionIdsBySentence: { ...(saveState?.lastVampireSolutionIdsBySentence ?? document?.lastVampireSolutionIdsBySentence ?? {}) },
    sortedMCmap: { ...(saveState?.sortedMCmap ?? document?.sortedMCmap ?? {}) },
    hasRunVampire: Boolean(metadata?.hasRunVampire ?? document?.hasRunVampire),
    enableInference: metadata?.enableInference ?? document?.enableInference ?? true,
    report: analysis?.report ?? base.report,
  };
}

/** The key a regression session has until it is saved under a name ("session-" and its
 *  creation time, below). Inference banks are the named ones; Save As refuses this shape so
 *  the two never mix. Mirrors Redis/redis_store.py's DEFAULT_SESSION_KEY. */
export const DEFAULT_SESSION_KEY = /^session-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}-\d{3}Z$/;

/** What a store cleanup deleted (or, on a dry run, would delete). */
export interface RegressionStoreCleanupReport {
  dryRun: boolean;
  /** Unnamed sessions removed with their results and progress. */
  sessions: string[];
  /** Vampire results and progress records left without a session. */
  results: string[];
  progress: string[];
  /** Index entries whose session no longer existed. */
  indexEntries: string[];
  bytes: number;
}

export function isDefaultSessionKey(sessionKey: string | null | undefined): boolean {
  return DEFAULT_SESSION_KEY.test(String(sessionKey ?? ''));
}

export function createRegressionTestingSession(): RegressionTestingSession {
  const createdAt = new Date().toISOString();
  const sessionId = `session-${createdAt.replace(/[:.]/g, '-').replace('T', '_')}`;

  return {
    id: sessionId,
    redisSessionKey: sessionId,
    createdAt,
    updatedAt: createdAt,
    grammarPath: '',
    testsuiteUpdateMode: 'write',
    testsuiteText: '',
    rulesText: '',
    axiomsText: '',
    testsuiteFilename: '',
    rulesFilename: '',
    axiomsFilename: '',
    testsuiteLoadedText: '',
    rulesLoadedText: '',
    axiomsLoadedText: '',
    pragmaticsRulesText: '',
    ruleSetFiles: null,
    ruleSetOrigin: null,
    ruleSetExcluded: [],
    gswbPreferences: {
      prover: 1,
      debugging: false,
      // LFGxDRT, as APP_DEFAULTS.gswb.preferences (it used to be Prolog DRT, 4, here alone).
      outputstyle: 5,
      parseSem: false,
      betaReduce: true,
      resolveDrs: true,
      glueOnly: false,
      meaningOnly: false,
      explainFail: false,
      naturalDeductionStyle: 0,
    },
    vampirePreferences: {
      logic_type: 0,
      model_building: true,
      max_duration: 10,
      allow_fallback: true,
      reading_selection: { criteria: ['surface'], filters: [], k: null },
      anaphora_rankers: ['mlm-pronoun-product'],
      anaphora_averager: 'borda',
    },
    sentenceMap: {},
    regressionTestItems: [],
    regressionTestResults: [],
    inferenceResults: [],
    analysisDocuments: {},
    selectedSolutionIdsBySentence: {},
    selectedScopeIdsBySentence: {},
    selectedMcIdsBySentence: {},
    hiddenSolutionIdsBySentence: {},
    lastGswbOutputs: null,
    lastAnnotations: null,
    lastVampireResults: null,
    lastLogicType: 'fof',
    lastVampireScopeIdsBySentence: {},
    lastVampireMcIdsBySentence: {},
    lastVampireSolutionIdsBySentence: {},
    sortedMCmap: {},
    hasRunVampire: false,
    enableInference: true,
    report: emptyRunReport(),
  };
}

/** GSWB's provers: 0 Hepple, 1 Lev. Lev also proves staged input, so the former multistage
 *  prover (2, merged into Lev 2026-11-07) is read as Lev in settings saved before. */
export const GSWB_PROVER_HEPPLE = 0;
export const GSWB_PROVER_LEV = 1;
const FORMER_MULTISTAGE_PROVER = 2;

export function supportedGswbProver(prover: unknown): number {
  return Number(prover) === FORMER_MULTISTAGE_PROVER ? GSWB_PROVER_LEV : Number(prover);
}

export function withSupportedGswbProver<T extends { prover?: unknown }>(prefs: T): T {
  return prefs && prefs.prover !== undefined ? { ...prefs, prover: supportedGswbProver(prefs.prover) } : prefs;
}

export interface GswbPreferences {
  prover: number;
  debugging: boolean;
  outputstyle: number;
  parseSem: boolean;
  betaReduce: boolean;
  resolveDrs: boolean;
  glueOnly: boolean;
  meaningOnly: boolean;
  explainFail: boolean;
  naturalDeductionStyle: number;
}

export interface VampirePreferences {
  logic_type: number;
  model_building: boolean;
  max_duration: number;
  /** Model building: a check finite model building leaves undecided runs again with casc.
   *  Absent (sessions stored before it existed) means on. */
  allow_fallback: boolean;
  /** Which readings of a discourse the NEXT Vampire run sends to Vampire, unless the discourse
   *  has its own selection (N4 6d): the global order by the checked criteria, the filtered
   *  readings removed, the first k places (`selectedReadingIds`). Absent: the default, every
   *  reading. Recorded on the run's ReasoningUpdates. */
  reading_selection?: ReadingSelection;
  /** The anaphora rankers to run, selected ones only, in priority order; and the averager that
   *  fuses them. Absent (sessions saved before): APP_DEFAULTS.anaphoraRanking. */
  anaphora_rankers?: string[];
  anaphora_averager?: string;
}

export interface GrammarList {
  grammarList: string[];
}

/** A node of LiGER's /list_grammars1 listing, as LiGER sends it: Jackson names its
 *  `isDirectory()` getter `directory`. Mapped to FileTree by LigerFileSource. */
export interface LigerFileNode {
  name: string;
  path: string;
  directory: boolean;
  children?: LigerFileNode[];
}

export interface FileTree {
  name: string;        // The name of the file or directory
  path: string;        // The full path of the file or directory
  isDirectory: boolean; // Whether the node is a directory (true) or a file (false)
  children: FileTree[]; // A list of children nodes (only populated if it's a directory)
}

export interface GrammarString {
  grammar: string;
  isDir: boolean;
}

export interface PathString {
  grammar: string;
  isDir: boolean;
}

export interface vampireRequest {
  text: string;
  context?: context[];
  axioms?: string;
  /** The rules' axioms, untranslated; encoded by Vampire for the request's logic type. */
  grammar_axioms?: GrammarAxioms;
  hypothesis?: string;
  active_indices?: number[];
  vampire_preferences?: VampirePreferences;
  tptp_checks?: VampireCheckBundle[];
  // Lets the Vampire adapter group this conversation's tmp/debug files under one session
  // directory, one subfolder per chat turn, instead of an unrelated fresh directory per call.
  session_key?: string;
  turn_index?: number;
}

/** One reading's four checks as sent to Vampire (run_vampire reads `checks`, `contextTptp`
 *  and `assignmentId`; the verdict echoes `assignment_id` back). Regression sends exactly
 *  these fields; chat forwards its whole ReadingAssignment, which carries them too. */
export interface VampireCheckBundle {
  checks: Record<string, ReasoningCheck>;
  /** The prior alone, emitted as `fof(context, axiom, ...)`. */
  contextTptp?: string;
  assignmentId?: string;
  pairId?: string;
  mappingId?: string;
}

export interface vampireMultipleRequest {
  nli_items: { [key: string]: nliItem };
  vampire_preferences?: VampirePreferences;
  session_key?: string;
  /** Names the run on its progress record and in cancel requests. */
  run_id?: string;
}

export interface nliItem {
  premises: string[];
  hypothesis: string[];
  /** The background axiom files' TPTP, as loaded (already encoded). */
  axioms: string;
  /** The rules' axioms, untranslated; encoded by Vampire for the run's logic type. */
  grammar_axioms?: GrammarAxioms;
  premise_sentence_ids?: string[];
  hypothesis_sentence_ids?: string[];
  tptp_checks?: VampireCheckBundle[];
}

export interface vampireResponse {
  context: context[];
  active_indices: number[];
  context_checks_mapping: {[key: number]: check };
}

export interface vampireMultipleResponse {
  results: { [key: string]: check[] };
}

export interface VampireSessionSummary {
  item_count: number;
  proof_count: number;
}

/** GET /vampire_progress/{session_key} -- the live, per-request progress record
 *  (`inference/run_vampire.py`'s `_update_vampire_progress`), distinct from
 *  `VampireSessionSummary`: the summary is cumulative across every run ever merged into
 *  a session key, while this record's counts reset to 0 at the start of each
 *  `/vampire_multiple_request` call, so it is the source for a moving progress bar
 *  rather than for the session's overall result totals. */
export interface VampireProgress {
  sessionKey: string;
  /** The run this record describes. */
  runId: string | null;
  /** The run the inference service is executing for the session right now, or null. Added
   *  by the service on read; the authority on whether a cancelled run has stopped. */
  activeRunId?: string | null;
  /** `failed` means the run died server-side. Without it a dead run kept its last
   *  `running` snapshot forever and the client polled it indefinitely, so a crash
   *  presented as a run that had merely stopped progressing. */
  state: 'idle' | 'running' | 'cancel_requested' | 'cancelled' | 'completed' | 'failed';
  cancelRequested: boolean;
  activeItemId: string | null;
  completedItemIds: string[];
  changedItemIds: string[];
  /** Per item, how many check bundles have finished -- a count, not the results. The
   *  results live in `last_session`; copying them here made every per-branch snapshot
   *  rewrite the whole run's output. */
  itemResults: { [key: string]: number };
  /** Per completed item: milliseconds from its start to its last check. */
  itemTimingsMs?: { [key: string]: number };
  itemCount: number;
  proofCount: number;
  totalItemCount: number;
  updatedAt?: string;
  /** Set when `state` is `failed`: what went wrong, for the user rather than the log. */
  failure?: string;
}

export interface check {
  glyph: string;
  /** null when not computed: see ReasoningVerdict.informative. */
  informative: boolean | null;
  /** null when Vampire could not read a consistency check's problem. */
  consistent: boolean | null;
  relevant: boolean;
  consistency_evidence?: string;
  informativity_evidence?: string;
  proof_files?: string[];
  /** Echoed back by the Vampire adapter from the submitted tptp_checks bundle, so a
   *  verdict can be matched to its ReasoningAssignment by id instead of by array
   *  position. Snake_case to match the rest of this wire type. */
  assignment_id?: string;
}

export interface context {
  original: string;
  prolog_drs: string;
  prolog_fol: string;
  tptp: string;
  box: string;
  semantic?: string;
  semanticGraph?: LigerStructure;
  syntax?: LigerStructure;
  semanticAnalysis?: SemanticAnalysis;
  synSemMapping?: SynSemMapping;
  /** Sentence.id/Sequence.id in the chat's XlePlusGlueDocument this context entry
   *  corresponds to -- lets the next turn build a composite Sequence id from it. */
  elementId?: string;
  /** The PCDRS reading this entry stands for (chat, N4 6d): its DRS with A: and P:, which the
   *  next turn's readings must agree with on the earlier sentences. */
  discourseReading?: { id: string; drsString: string };
}

/** One reading's proof files as Vampire ran them: info_pos, info_neg, cons_pos, cons_neg
 *  (PROOF_CHECKS in proof-files.component), each the .p file with its run summary block.
 *  The strings are the verdict's own `proof_files`, not copies. */
export interface ProofReading {
  label: string;
  files: string[];
}

export interface ChatMessage {
  text: string;
  sender: 'User' | 'Bot';
  timestamp: string;
  //optional glyph
  glyph?: string;
   showGlyph?: false
   /** The .p files Vampire ran for each reading this turn sent (TPTP pill). */
   proofReadings?: ProofReading[];
   semanticText?: string;
   showDetail?: boolean;

   glyphs?: string[];        // raw svg strings (optional to keep)
   safeGlyphs?: SafeHtml[];
   glyphGridSize?: number;

   /** This turn's reasoning branches, one entry per bundle sent to Vampire -- accepted
    *  and rejected alike. Distinct from the carried-forward context: that is one entry
    *  per surviving reading, so it can never describe what was actually checked.
    *  Paged one at a time by app-sem-vis rather than rendered as 72 SVGs at once. */
   branchSolutions?: GswbSolution[];
   /** Per-branch caption, index-aligned with branchSolutions: mapping id + verdict. */
   branchLabels?: string[];
   /** Per-branch ranking table, index-aligned with branchSolutions; derived, not stored. */
   branchRankings?: (AnaphoraRankingTable | null)[];

 }
