import {Component, ViewChild, OnInit, AfterViewInit, OnDestroy} from '@angular/core';
import { GswbSettingsComponent } from "../gswb-vis/gswb-settings/gswb-settings.component";
import {context, persistedAnalysisDocument, XlePlusGlueDocument} from "../models/models";
import {ChatComponent} from "./chat/chat.component";
import {HistoryComponent} from "./history/history.component";
import {ChangeDetectorRef} from "@angular/core";
import {InferenceSettingsComponent} from "../utilities/inference-settings/inference-settings.component";
import { APP_DEFAULTS, INFERENCE_OUTPUT_STYLES } from '../app-defaults';
import { DataService } from '../data.service';
import { validateAnalysisDocument } from '../analysis-model';
import { DocumentBuilderService } from '../document-builder/document-builder.service';
import { LigerWorkspaceService } from '../liger-workspace/liger-workspace.service';
import { SyntaxSourceService } from '../syntax-source/syntax-source.service';
import { Subscription } from 'rxjs';

@Component({
  selector: 'app-inference-vis',
  templateUrl: './chat-interface.component.html',
  styleUrls: ['./chat-interface.component.css']
})
export class ChatInterfaceComponent implements OnInit, AfterViewInit, OnDestroy {

  history: context[][] = [];

  /** Chat always reasons, so it offers only the output styles inference can use. */
  readonly chatOutputStyles = INFERENCE_OUTPUT_STYLES;

  @ViewChild('gswbPrefs') gswbPreferences!: GswbSettingsComponent; // Ensures it is initialized later
  @ViewChild('vampirePrefs') vampirePreferences!: InferenceSettingsComponent; // Ensures it is initialized later
  @ViewChild('chat') chatComponent: ChatComponent;

  /** Settings never change during a turn: the panels are locked while the bot responds. */
  get settingsLocked(): boolean {
    return !!this.chatComponent?.loading;
  }
  @ViewChild('history') historyComponent: HistoryComponent;

  /** Axioms GSWB returned with this conversation's readings (shown in the Config tab). */
  derivedAxioms = '';

  selectedElements: number[] = []; // Stores selected box indices from history

  tabsInitialized = false;

  // Not private: read from the template for the discreet on-screen session-id display, and
  // passed down to ChatComponent so it can be threaded into Vampire requests.
  chatDocumentSessionKey = this.newChatSessionKey();
  chatDocument: XlePlusGlueDocument = this.newChatDocument();
  private pendingChatDocumentSave: XlePlusGlueDocument | null = null;
  private chatDocumentSaveInProgress = false;

  constructor(
    private cdRef: ChangeDetectorRef,
    private dataService: DataService,
    private documentBuilder: DocumentBuilderService,
    /** The rule set chat runs on: rules and axioms, edits included. Read by the template. */
    public workspace: LigerWorkspaceService,
    private syntaxSource: SyntaxSourceService,
  ) {}

  /** Switching between XLE and UD starts a new conversation: a document has one parser. */
  private parserSwitch?: Subscription;

  /** Opens the startup config unless one is open already (e.g. from the analysis page), so
   *  chat has rules before its Config tab is ever shown. */
  ngOnInit(): void {
    this.workspace.ensureOpen(APP_DEFAULTS.grammar.ligerRulesPath);
    this.parserSwitch = this.syntaxSource.switched$.subscribe(() => this.startNewConversation());
  }

  ngAfterViewInit() {

    this.cdRef.detectChanges();

    if (this.gswbPreferences) {
      this.gswbPreferences.gswbPreferences = { ...APP_DEFAULTS.gswb.preferences, resolveDrs: false };
      this.gswbPreferences.updateFormFromPreferences(this.gswbPreferences.gswbPreferences)
    } else {
      console.error("ERROR: `gswbPreferences` ViewChild not initialized!");
    }

    if (this.vampirePreferences) {
        this.vampirePreferences.vampirePreferences = { ...APP_DEFAULTS.vampire.chat };
        this.vampirePreferences.updateFormFromPreferences(this.vampirePreferences.vampirePreferences);
    } else {
      console.error("ERROR: `vampirePreferences` ViewChild not initialized!");
    }

    this.tabsInitialized = true;
    // The flag changed after this view was checked: check it again, or dev mode throws
    // ExpressionChangedAfterItHasBeenChecked.
    this.cdRef.detectChanges();
  }


  // This method is called automatically when historyChange emits
  updateHistory(newHistory: context[][]) {
    console.log("History updated:", newHistory);
    this.history = newHistory;  // Assign the updated history
  }

  onSelectionChanged(selectedIndices: number[]): void {
    this.selectedElements = selectedIndices;
    console.log("Selected elements updated in parent:", this.selectedElements);
  }

  onClearSelection(): void {
    this.selectedElements = [];  // Reset selection in parent
    if (this.historyComponent) {
      this.historyComponent.clearSelection();  // Call method in HistoryComponent
    }
    console.log("Called onClearSelection in parent component");
  }

  // Readable, time-of-initiation-based id (matches the `session-<iso>` format already used
  // elsewhere in this app for regression sessions) so a tmp/log dir on disk can be matched
  // back to the chat conversation that produced it just by reading the name.
  private newChatSessionKey(): string {
    const iso = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_');
    const random = Math.random().toString(36).slice(2, 8);
    return `chat-${iso}-${random}`;
  }

  private newChatDocument(): XlePlusGlueDocument {
    return this.documentBuilder.newDocument(this.chatDocumentSessionKey, 'lfgxdrt');
  }

  updateChatDocument(document: XlePlusGlueDocument): void {
    this.chatDocument = document;
    this.persistChatDocument();
  }

  /** Resets the whole chat session: clears the old volatile Redis document, mints a fresh
   *  session key/document, and resets the chat component's in-memory conversation state. */
  startNewConversation(): void {
    this.dataService.clearChatDocument(this.chatDocumentSessionKey).subscribe({
      error: error => console.warn('[Chat] could not clear volatile chat document', error),
    });
    this.chatDocumentSessionKey = this.newChatSessionKey();
    this.chatDocument = this.newChatDocument();
    this.history = [];
    this.chatComponent?.resetConversationState();
    // Selection indices are positional into the old, now-discarded history -- stale
    // otherwise (docs/plans/DOCUMENT_BUILDER_UNIFICATION_PLAN.md, "starting a new
    // discourse does not reset the document").
    this.selectedElements = [];
    this.historyComponent?.clearSelection();
  }

  /**
   * Dumps the current chat XlePlusGlueDocument (sentences, sequences, elements,
   * discourseUpdates) as a downloaded JSON file, alongside its current
   * validateAnalysisDocument() status -- mirrors GlueInterfaceComponent's
   * downloadDataModelSnapshot() so the chat document can be inspected the same way,
   * independent of the Redis persistence path.
   */
  downloadChatDocumentSnapshot(): void {
    let validationError: string | null = null;
    try {
      validateAnalysisDocument(this.chatDocument);
    } catch (error) {
      validationError = error instanceof Error ? error.message : String(error);
    }
    const snapshot = {
      capturedAt: new Date().toISOString(),
      sessionKey: this.chatDocumentSessionKey,
      valid: validationError === null,
      validationError,
      document: this.chatDocument,
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `chat-document-${Date.now()}.json`;
    link.click();
    setTimeout(() => window.URL.revokeObjectURL(url), 10000);
  }

  private persistChatDocument(): void {
    this.pendingChatDocumentSave = JSON.parse(JSON.stringify(this.chatDocument));
    if (this.chatDocumentSaveInProgress) return;
    this.saveNextChatDocument();
  }

  private saveNextChatDocument(): void {
    if (!this.pendingChatDocumentSave) return;
    const document = this.pendingChatDocumentSave;
    this.pendingChatDocumentSave = null;
    this.chatDocumentSaveInProgress = true;
    // Narrowed the same way analysis and regression narrow theirs, so the three surfaces
    // keep producing one stored shape.
    this.dataService.saveChatDocument(this.chatDocumentSessionKey, persistedAnalysisDocument(document)).subscribe({
      next: response => {
        this.chatDocument.revision = response.document.revision;
        this.chatDocument.createdAt = response.document.createdAt;
        this.chatDocument.updatedAt = response.document.updatedAt;
      },
      error: error => {
        console.warn('[Chat] could not persist volatile chat document', error);
        this.chatDocumentSaveInProgress = false;
        if (this.pendingChatDocumentSave) this.saveNextChatDocument();
      },
      complete: () => {
        this.chatDocumentSaveInProgress = false;
        if (this.pendingChatDocumentSave) this.saveNextChatDocument();
      },
    });
  }

  ngOnDestroy(): void {
    this.parserSwitch?.unsubscribe();
    this.dataService.clearChatDocument(this.chatDocumentSessionKey).subscribe({
      error: error => console.warn('[Chat] could not clear volatile chat document on destroy', error),
    });
  }

}
