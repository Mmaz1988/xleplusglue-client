import { Injectable } from '@angular/core';
import { skip } from 'rxjs';
import { SentenceAnalysis } from './models/models';
import { SentenceSyntax } from './representation-view/representations';
import { SyntaxSourceService } from './syntax-source/syntax-source.service';

export interface LigerWorkspaceState {
  sentence: string;
  sequenceSentences?: string[];
  sequenceSentenceIds?: string[];
  grammarLoadedPath: string;
  grammarSelectedPath: string;
  structureJson: any;
  graphElements: any[];
  solutions: any[];
  selectedSolutionIndex: number;
  meaningConstructors: string;
  /** The sentences behind the graph shown. */
  sentenceSyntax?: SentenceSyntax[];
}

export interface GswbWorkspaceState {
  meaningConstructors: string;
  editorText: string;
  logText: string;
  gswbPreferences: any;
  semvis: any;
}

export interface AnalysisWorkspaceState {
  liger: LigerWorkspaceState | null;
  gswb: GswbWorkspaceState | null;
  /** The discourse's sentences: the readings and sequences above name them only by id. */
  sentences?: SentenceAnalysis[];
}

@Injectable({
  providedIn: 'root'
})
export class AnalysisWorkspaceStateService {
  private state: AnalysisWorkspaceState = {
    liger: null,
    gswb: null,
  };

  /** The saved analysis was parsed with one parser: another one starts afresh. */
  constructor(syntaxSource: SyntaxSourceService) {
    syntaxSource.kind$.pipe(skip(1)).subscribe(() => this.clear());
  }

  saveLiger(state: LigerWorkspaceState): void {
    this.state = {
      ...this.state,
      liger: this.clone(state),
    };
  }

  saveGswb(state: GswbWorkspaceState): void {
    this.state = {
      ...this.state,
      gswb: this.clone(state),
    };
  }

  saveSentences(sentences: SentenceAnalysis[]): void {
    this.state = { ...this.state, sentences: this.clone(sentences) };
  }

  getState(): AnalysisWorkspaceState {
    return this.clone(this.state);
  }

  clear(): void {
    this.state = {
      liger: null,
      gswb: null,
    };
  }

  private clone<T>(value: T): T {
    if (value === null || value === undefined) {
      return value;
    }

    if (typeof structuredClone === 'function') {
      return structuredClone(value);
    }

    return JSON.parse(JSON.stringify(value));
  }
}
