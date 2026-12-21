import { ParserReadinessService } from '../syntax-source/parser-readiness.service';
import { Component, ViewChild, EventEmitter, ElementRef, AfterViewInit, Input, OnInit } from '@angular/core';
import { first } from 'rxjs/operators';
import { AnalysisLink } from '../analysis-link';
import {RuleListComponent} from "./rule-list/rule-list.component";
import {GraphVisComponent} from "./liger-graph-vis/graph-vis.component";
import {GrammarLoaderComponent} from "../utilities/grammar-loader/grammar-loader.component";
import { proofInputsFrom } from '../document-builder/proof-inputs';
import { DataService } from '../data.service';
import { GswbProofInput, LigerSolutionAnnotation, LigerStructure, SentenceAnalysis, SequenceAnalysis, analysisLimitNote } from '../models/models';
import { AnalysisWorkspaceStateService, LigerWorkspaceState } from '../analysis-workspace-state.service';
import { LigerWorkspaceService } from '../liger-workspace/liger-workspace.service';
import { APP_DEFAULTS } from "../app-defaults";
import { GrammarMemoryService, SHARED_GRAMMAR } from '../utilities/grammar-loader/grammar-memory.service';
import { NO_REPRESENTATIONS, Representations, SentenceSyntax, sentencesOfSequence } from '../representation-view/representations';
import { XlePrologStore } from '../representation-view/xle-prolog-store.service';
import { parseErrorText } from '../syntax-source/parser-rules-match';
import { formatStoreRef, isUdPath, parseStoreRef } from '../liger-workspace/grammar-store-ref';

/** A store grammar without its revision; any other path as it is. */
function latest(path: string): string {
  const ref = parseStoreRef(path);
  return ref ? formatStoreRef({ ...ref, revision: null }) : path;
}

@Component({
    selector: 'app-liger-vis',
    templateUrl: './liger-vis.component.html',
    styleUrls: ['./liger-vis.component.css'],
    standalone: false
})
export class LigerVisComponent implements OnInit, AfterViewInit {

  @Input() semanticSolutionReady = false;

  constructor(private dataService: DataService, private workspaceState: AnalysisWorkspaceStateService,
              private ligerWorkspace: LigerWorkspaceService, private grammarMemory: GrammarMemoryService,
              private xleProlog: XlePrologStore,
              private readiness: ParserReadinessService) {
    this.sharedGrammar = this.grammarMemory.get(SHARED_GRAMMAR) ?? APP_DEFAULTS.grammar.ligerPath;
    const saved = this.workspaceState.getState().liger?.grammarLoadedPath;
    if (saved && isUdPath(saved)) {
      this.loadedGrammarPath = latest(saved);
    } else if (saved && latest(saved) === this.sharedGrammar) {
      // The grammar the view had, at the store's latest revision; the rule set stays.
      this.loadedGrammarPath = this.sharedGrammar;
    }
    // Otherwise (first shown, or another grammar picked in the explorer) the loader loads
    // the shared grammar with its config. Sentences already parsed stay as they are.
  }

  /** A sentence to parse with a grammar as soon as that is loaded (the page was opened for it).
   *  Not once the page has an analysis: coming back to it must not replace that. */
  @Input() link: AnalysisLink | null = null;
  private linked = false;

  ngOnInit(): void {
    if (!this.link || this.workspaceState.getState().liger) return;
    this.linked = true;
    this.defaultValue = this.link.sentence;
    this.sharedGrammar = latest(this.link.grammar);
    this.grammarMemory.set(SHARED_GRAMMAR, this.sharedGrammar);
  }

  onGrammarSettled(loaded: boolean): void {
    if (!loaded) this.linked = false; // the loader says why; another grammar is the user's choice
  }

  /** The grammar is loaded and its rule set opening: parses the linked sentence, once. */
  parseLinked(): void {
    if (!this.linked) return;
    this.linked = false;
    this.ligerWorkspace.state$.pipe(first(state => !state.loading)).subscribe(() =>
      this.analyzeSentence(this.textarea.nativeElement.value, this.semanticsRules()));
  }

  /** The grammar shared with the explorer, without a revision: the latest is loaded. */
  sharedGrammar: string;

  defaultValue: string = APP_DEFAULTS.liger.sentence;
  sequenceSentences: string[] = [];
  sequenceSentenceIds: string[] = [];
  loadedGrammarPath = '';
  meaningConstructors: string;
  structureJson: LigerStructure | null = null;
  changeDetector: EventEmitter<any> = new EventEmitter();
  proofInputChange: EventEmitter<GswbProofInput[]> = new EventEmitter();
  /** Fires when a successful `analyzeSentence()` parse starts a brand new discourse (as
   *  opposed to `addSentence()`, which continues one). A discourse is not supposed to
   *  need an explicit "New discourse" action at all -- parsing a fresh first sentence
   *  IS starting one, per design intent (docs/plans/DOCUMENT_BUILDER_UNIFICATION_PLAN.md).
   *  Emitted before proofInputChange/changeDetector so the document is empty before the
   *  new sentence tries to register into it. */
  discourseReset: EventEmitter<void> = new EventEmitter();
  graphElements: any
  loading: boolean = false;
  solutions: LigerSolutionAnnotation[] = [];
  selectedSolutionIndex = 0;
  useAllResults = true;

  /** The sentences behind the graph shown. */
  sentenceSyntax: SentenceSyntax[] = [];
  /** Fires when the graph shown has become one of other sentences or of another parse. */
  readonly syntaxShown = new EventEmitter<SentenceSyntax[]>();
  /** What the representation view shows: the syntax above and, from the analysis page, the proof
   *  and semantics of a reading of it. */
  representations: Representations = NO_REPRESENTATIONS;

  @ViewChild('rl1') rulelist1: RuleListComponent;
  @ViewChild('cy1') cy1: GraphVisComponent;
  @ViewChild('grammarLoader') grammarLoader: GrammarLoaderComponent;
  @ViewChild('textareaElement') textarea: ElementRef;
  @ViewChild('errorhandle') errorhandle: ElementRef;

  private pendingState: LigerWorkspaceState | null = null;

  ngAfterViewInit(): void {
    this.applyPendingState();
  }



  /** Why no parse can start: no grammar loaded, or UD without Stanza (ParserReadinessService). */
  get parseBlockedReason(): string | null {
    return this.readiness.blockedReason;
  }

  analyzeSentence(inputValue: string, ruleString: string) {
    if (this.parseBlockedReason) return;
    this.loading = true;

    this.errorhandle.nativeElement.innerHTML = "";
    const sentence = inputValue;

    this.dataService.ligerSequence({ sentences: [sentence], sentenceIds: ['sentence-1'], ruleString }).subscribe(
      data => {
        this.loading = false;
        this.errorhandle.nativeElement.innerHTML = "";
        this.solutions = Array.isArray(data.solutions) ? data.solutions : [];
        console.info('[LiGER] parse succeeded', { solutionCount: this.solutions.length });
        if (this.solutions.length > 0) {
          this.sequenceSentences = [sentence];
          this.sequenceSentenceIds = ['sentence-1'];
        }
        this.selectedSolutionIndex = 0;

        if (this.solutions.length > 0) {
          // A fresh parse always starts a new discourse -- the document must be empty
          // before this sentence tries to register as 'sentence-1', or it collides with
          // whatever discourse was there before (see docs/plans/
          // DOCUMENT_BUILDER_UNIFICATION_PLAN.md's captured
          // analysis-document-sequence-not-reset-properly.json repro).
          this.discourseReset.emit();
          this.xleProlog.clear();
          this.xleProlog.put('sentence-1', data.xleProlog);
          this.renderSelectedSolution(0);
          this.displayMessage(`Parsing successful... ${this.solutions.length} solution(s) found`
            + analysisLimitNote(data), "green");
        } else {
          this.cy1.renderGraph([]);
          this.rulelist1.clearList();
          this.meaningConstructors = '';
          this.structureJson = null;
          this.graphElements = [];
          this.showSyntaxOf(undefined);
          this.displayMessage("Parsing failed...", "red")
        }


      },
      error => {
        this.loading = false;
        console.warn('[LiGER] parse failed', error);
        this.displayMessage(parseErrorText(error, "An error occurred while calling LiGER..."), "red");
      }
    );
  }

  /** Parses the next sentence of the discourse on its own, like `analyzeSentence`: the
   *  analysis view shows a sentence's own meaning constructors and derives its own readings,
   *  once per parse. Appending them to the discourse is the semantic merge's job
   *  (`DocumentBuilderService.appendSentence`), which places each reading in the sequence. */
  addSentence(inputValue: string, ruleString: string): void {
    if (this.parseBlockedReason) return;
    const sentence = inputValue.trim();
    if (!sentence || !this.canAppendSentence() || this.loading) {
      if (sentence && this.sequenceSentences.length && !this.canAppendSentence()) {
        this.displayMessage("Calculate and select a GSWB semantics solution before adding a sentence.", "red");
      }
      return;
    }

    const sentences = [...this.sequenceSentences, sentence];
    const sentenceIds = [...this.sequenceSentenceIds, `sentence-${sentences.length}`];
    const sentenceId = sentenceIds[sentenceIds.length - 1];
    this.loading = true;
    this.errorhandle.nativeElement.innerHTML = "";
    console.info('[Analysis] parsing appended sentence on its own', { sentenceId, sentence });

    this.dataService.ligerSequence({ sentences: [sentence], sentenceIds: [sentenceId], ruleString }).subscribe(
      data => {
        this.loading = false;
        const solutions = Array.isArray(data.solutions) ? data.solutions : [];
        const graphAvailable = solutions.some(solution =>
          Array.isArray(solution?.graph?.graphElements) && solution.graph.graphElements.length > 0);
        if (data.success === false || !solutions.length || !graphAvailable) {
          this.displayMessage(
            data.failureMessage || `Sentence ${sentences.length} could not be parsed; sequence unchanged.`,
            "red");
          return;
        }

        this.solutions = solutions;
        this.selectedSolutionIndex = 0;
        // Before rendering: rendering emits the meaning constructors, and glue-interface
        // reads the sequence length off that emission to capture the previous context.
        this.sequenceSentences = sentences;
        this.sequenceSentenceIds = sentenceIds;
        this.xleProlog.put(sentenceId, data.xleProlog);
        this.renderSelectedSolution(0);
        this.displayMessage(`Sentence parsed... ${this.solutions.length} solution(s) found`
          + analysisLimitNote(data), "green");
      },
      error => {
        this.loading = false;
        this.displayMessage(parseErrorText(error, "An error occurred while appending the sentence..."), "red");
        console.error('[LigerVis] request failed', error);
      }
    );
  }

  canAppendSentence(): boolean {
    const selectedSolution = this.solutions[this.selectedSolutionIndex];
    return this.sequenceSentences.length > 0
      && this.semanticSolutionReady
      && !!selectedSolution
      && typeof selectedSolution.meaningConstructors === 'string'
      && selectedSolution.meaningConstructors.trim().length > 0;
  }


  //Used for multistage parsing button
  parseSentence(inputValue: string, ruleString: string) {
    if (this.parseBlockedReason) return;
    const sentence = inputValue;
    this.errorhandle.nativeElement.innerHTML = "";
    this.loading = true;

    const ligerRequest = {sentence: sentence, ruleString: ""};


    this.dataService.ligerMulti(ligerRequest).subscribe(
      data => {
        this.loading = false;
        this.solutions = Array.isArray(data.solutions) ? data.solutions : [];
        this.selectedSolutionIndex = 0;

        if (this.solutions.length > 0) {
          this.xleProlog.put(this.currentSentenceId(), data.xleProlog);
          this.renderSelectedSolution(0);
          this.displayMessage(`Parsing successful... ${this.solutions.length} solution(s) found`, "green");
        } else {
        this.cy1.renderGraph([]);
        this.rulelist1.clearList();
        this.meaningConstructors = '';
        this.structureJson = null;
        this.graphElements = [];
        this.showSyntaxOf(undefined);
        this.displayMessage("Parsing failed...", "red");
        }


      },
      error => {
        console.error('[LigerVis] request failed', error);
        this.displayMessage("An error occurred...", "red");
        this.loading = false;
      }
    );
  }



  calculateFromRuleList(event: any) {

    let newRules = [];

    for (let i = 0; i <= event.index; i++) {
      newRules.push(this.rulelist1.elements[i].rule);
    }

    // map each element of newRules to its rule property and join with newline
    let ruleString = newRules.map((element) => element["rule"]).join("\n");

    ruleString = "--replace(true);\n" + ruleString;


    this.analyzeSentence(this.textarea.nativeElement.value, ruleString);
  }

  showDialog(){
    this.cy1.subgraphDialog.setContent(this.graphElements)
    this.cy1.subgraphDialog.showDialog()
  }

  selectSolution(index: number): void {
    if (index < 0 || index >= this.solutions.length) {
      return;
    }

    this.selectedSolutionIndex = index;
    this.renderSelectedSolution(index);
  }

  previousSolution(): void {
    if (!this.solutions.length) return;
    this.selectSolution((this.selectedSolutionIndex - 1 + this.solutions.length) % this.solutions.length);
  }

  nextSolution(): void {
    if (!this.solutions.length) return;
    this.selectSolution((this.selectedSolutionIndex + 1) % this.solutions.length);
  }

  displaySequenceAnalysis(sequence: SequenceAnalysis, sentences: SentenceAnalysis[], synId?: string): void {
    const syntax = synId ? sequence.syntax.find(item => item.synId === synId) : sequence?.syntax?.[0];
    if (!syntax) {
      return;
    }
    this.structureJson = syntax.structure;
    this.graphElements = syntax.graph?.graphElements ?? [];
    this.cy1.renderGraph(this.graphElements);
    this.setSyntaxShown(sentencesOfSequence(sequence, syntax.synId, sentences));
    console.info('[Analysis] displaying merged sequence syntax', {
      sequenceId: sequence.id,
      sentenceCount: sequence.sentenceIds.length,
      graphElements: this.graphElements.length,
    });
  }

  collectAllMeaningConstructors(): void {
    this.useAllResults = true;
    const selected = this.solutions[this.selectedSolutionIndex];
    const selectedMeaningConstructors = selected?.meaningConstructors ?? '';
    this.meaningConstructors = selectedMeaningConstructors;
    this.changeDetector.emit(selectedMeaningConstructors);
    const proofInputs = this.proofInputsFor(this.solutions);
    this.proofInputChange.emit(proofInputs);
  }

  toggleResultScope(): void {
    this.useAllResults = !this.useAllResults;
    if (this.useAllResults) {
      this.collectAllMeaningConstructors();
      return;
    }
    this.renderSelectedSolution(this.selectedSolutionIndex);
  }

  /** The current sentence's own parses, one proof each, with the sentence's id: GSWB names
   *  its readings after it, so two sentences' readings never share an id. A one-sentence
   *  sequence names each parse twice -- the solution `sequence-<n>-S<k>`, the sentence's
   *  syntax `S<k>` -- and the proof takes the syntax id, so every reading GSWB stamps names
   *  the parse it is registered under (gswb-vis `updateSentenceAnalyses`). */
  private proofInputsFor(solutions: LigerSolutionAnnotation[]): GswbProofInput[] {
    return proofInputsFrom(
      solutions.map(solution => ({
        ...solution,
        solutionKey: this.synIdOf(solution),
      })),
      { sentenceId: this.sequenceSentenceIds[this.sequenceSentenceIds.length - 1] });
  }

  private synIdOf(solution: LigerSolutionAnnotation): string {
    return solution.sequenceAnalysis?.sentences?.[0]?.syntax?.[0]?.synId ?? solution.solutionKey;
  }

  /** The sentence parsed last, which the solutions are of. */
  private currentSentenceId(): string {
    return this.sequenceSentenceIds[this.sequenceSentenceIds.length - 1] ?? 'sentence-1';
  }

  private showSyntaxOf(solution: LigerSolutionAnnotation | undefined): void {
    this.setSyntaxShown(solution
      ? [{
        sentenceId: this.currentSentenceId(), synId: this.synIdOf(solution),
        // The sentence's own structure, as parsed; `structureJson` is the one-sentence sequence.
        structure: solution.sequenceAnalysis?.sentences?.[0]?.syntax?.[0]?.structure ?? solution.structureJson ?? null,
      }]
      : []);
  }

  private setSyntaxShown(sentences: SentenceSyntax[]): void {
    this.sentenceSyntax = sentences;
    this.representations = { ...NO_REPRESENTATIONS, sentences };
    this.syntaxShown.emit(sentences);
  }

  /** Shows the parse a reading came from, if it is one of the current sentence's solutions. Only
   *  what is displayed changes: the meaning constructors and proofs stay as they are. */
  showParse({ sentenceId, synId }: SentenceSyntax): void {
    const index = sentenceId === this.currentSentenceId()
      ? this.solutions.findIndex(solution => this.synIdOf(solution) === synId) : -1;
    if (index < 0) return;
    this.selectedSolutionIndex = index;
    this.drawSolution(this.solutions[index]);
  }

  private renderSelectedSolution(index: number): void {
    const solution = this.solutions[index];
    if (!solution) {
      return;
    }

    this.drawSolution(solution);
    this.changeDetector.emit(this.meaningConstructors);
    const proofInputs = this.useAllResults ? this.proofInputsFor(this.solutions) : this.proofInputsFor([solution]);
    this.proofInputChange.emit(proofInputs);
  }

  private drawSolution(solution: LigerSolutionAnnotation): void {
    const graphElements = solution.graph?.graphElements ?? [];
    this.graphElements = graphElements;
    this.structureJson = solution.structureJson ?? null;

    this.cy1.renderGraph(graphElements);
    this.showSyntaxOf(solution);

    this.rulelist1.clearList();
    for (let i = 0; i < (solution.appliedRules?.length ?? 0); i++) {
      this.rulelist1.addElement({rule: solution.appliedRules[i], index: i});
    }

    this.meaningConstructors = solution.meaningConstructors ?? '';
  }

  displayMessage(message: string, color: string) {
    this.errorhandle.nativeElement.style.color = color;
    this.errorhandle.nativeElement.innerHTML = "[" + new Date().toLocaleTimeString() + "] " + message;
  }

  /** The rule set's semantics rules, in-memory edits included; empty while none is loaded. */
  semanticsRules(): string {
    return this.ligerWorkspace.semantics ?? '';
  }

  onGrammarLoaded(path: string): void {
    this.loadedGrammarPath = path;
    const loaded = latest(path);
    if (parseStoreRef(loaded) && !isUdPath(loaded) && loaded !== this.sharedGrammar) {
      this.sharedGrammar = loaded;
      this.grammarMemory.set(SHARED_GRAMMAR, loaded);
    }
  }

  /** Clears every piece of in-flight parse/sequence state a discourse accumulates, so
   *  the next sentence starts a genuinely new sequence instead of appending onto the
   *  previous discourse's sentence-1/2/... ids (see
   *  docs/plans/DOCUMENT_BUILDER_UNIFICATION_PLAN.md, "starting a new discourse does not
   *  reset the document"). Does not touch the grammar/rules selection -- those are
   *  workspace settings, not discourse state. */
  resetForNewDiscourse(): void {
    this.sequenceSentences = [];
    this.sequenceSentenceIds = [];
    this.structureJson = null;
    this.graphElements = [];
    this.solutions = [];
    this.selectedSolutionIndex = 0;
    this.meaningConstructors = '';
    // The graph is drawn, not bound: clearing graphElements leaves the old drawing.
    this.cy1?.renderGraph([]);
    this.xleProlog.clear();
    this.showSyntaxOf(undefined);
    if (this.textarea) {
      this.textarea.nativeElement.value = this.defaultValue;
    }
    if (this.errorhandle) {
      this.errorhandle.nativeElement.innerHTML = '';
    }
    // Clears gswb-vis's proofInputs and glue's editor content -- both already subscribe
    // to these for the normal parse flow, so reset reuses the same path rather than
    // reaching into gswb-vis directly.
    this.proofInputChange.emit([]);
    this.changeDetector.emit('');
  }

  captureState(): LigerWorkspaceState | null {
    if (!this.textarea) {
      return this.pendingState;
    }

    return {
      sentence: this.textarea.nativeElement.value ?? this.defaultValue,
      sequenceSentences: [...this.sequenceSentences],
      sequenceSentenceIds: [...this.sequenceSentenceIds],
      grammarLoadedPath: this.loadedGrammarPath ?? '',
      grammarSelectedPath: this.grammarLoader?.selectedPath ?? this.loadedGrammarPath ?? '',
      structureJson: this.structureJson,
      graphElements: Array.isArray(this.graphElements)
        ? this.graphElements.map(element => ({
          ...element,
          data: element?.data ? { ...element.data } : element?.data,
        }))
        : [],
      solutions: Array.isArray(this.solutions)
        ? this.solutions.map(solution => ({ ...solution }))
        : [],
      selectedSolutionIndex: this.selectedSolutionIndex,
      meaningConstructors: this.meaningConstructors ?? '',
      sentenceSyntax: this.sentenceSyntax,
    };
  }

  restoreState(state: LigerWorkspaceState | null): void {
    this.pendingState = state;
    this.applyPendingState();
  }

  private applyPendingState(): void {
    const state = this.pendingState;
    if (!state || !this.textarea || !this.cy1) {
      return;
    }

    this.defaultValue = state.sentence || this.defaultValue;
    this.sequenceSentences = Array.isArray(state.sequenceSentences) && state.sequenceSentences.length
      ? [...state.sequenceSentences]
      : (state.sentence ? [state.sentence] : []);
    this.sequenceSentenceIds = Array.isArray(state.sequenceSentenceIds)
      && state.sequenceSentenceIds.length === this.sequenceSentences.length
      ? [...state.sequenceSentenceIds]
      : this.sequenceSentences.map((_, index) => `sentence-${index + 1}`);
    this.textarea.nativeElement.value = this.defaultValue;
    // Not the grammar: the constructor chose it, and the loader is loading it.
    this.structureJson = state.structureJson ?? null;
    this.graphElements = Array.isArray(state.graphElements) ? state.graphElements : [];
    this.solutions = Array.isArray(state.solutions) ? state.solutions : [];
    this.selectedSolutionIndex = Math.min(
      Math.max(state.selectedSolutionIndex ?? 0, 0),
      Math.max(this.solutions.length - 1, 0)
    );
    this.meaningConstructors = state.meaningConstructors ?? '';

    this.cy1.renderGraph(this.graphElements);
    this.setSyntaxShown(state.sentenceSyntax ?? []);
    this.pendingState = null;
  }

}
