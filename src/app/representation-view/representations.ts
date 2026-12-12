import { GswbDerivation, GswbProofNode, GswbSolution, LigerStructure, SemanticAnalysis, SentenceAnalysis, SequenceAnalysis } from '../models/models';

/** One sentence's syntactic analysis, as the representation view draws it. */
export interface SentenceSyntax {
  sentenceId: string;
  synId: string;
  structure: LigerStructure | null;
}

/** What the representation view draws; null: not there (yet). */
export interface Representations {
  /** The sentences of the graph shown: one, or those of a merged sequence. */
  sentences: SentenceSyntax[];
  /** The reading's proof, or the partial proofs of a parse without a reading. */
  proofs: GswbProofNode[] | null;
  /** The reading's (PC)DRS: GSWB's SVG, or text for the other output styles. */
  semantics: string | null;
}

export const NO_REPRESENTATIONS: Representations = { sentences: [], proofs: null, semantics: null };

/** The sentences of a merged sequence with the analysis each has in its `synId`, which names them
 *  in order (S0+S2, in older documents sequence-1-S0+S2). Empty if the id does not fit. */
export function sentencesOfSequence(sequence: SequenceAnalysis, synId: string, known: SentenceAnalysis[]): SentenceSyntax[] {
  const parts = synId.replace(/^sequence-\d+-/, '').split('+');
  if (parts.length !== sequence.sentenceIds.length) return [];
  return sequence.sentenceIds.map((sentenceId, index) => ({
    sentenceId,
    synId: parts[index],
    structure: known.find(sentence => sentence.id === sentenceId)
      ?.syntax.find(syntax => syntax.synId === parts[index])?.structure ?? null,
  }));
}

/** The sentences, each with the parse, a reading was derived from. Empty for what is no reading
 *  (GSWB's "no solutions" note) or names no analysis. */
export function sentencesOfReading(reading: GswbSolution | null | undefined, known: SentenceAnalysis[]): SentenceSyntax[] {
  const synId = reading?.semanticAnalysis?.syntacticOrigin;
  if (!synId) return [];
  if (reading.sequenceAnalysis) return sentencesOfSequence(reading.sequenceAnalysis, synId, known);
  const sentence = reading.sentenceAnalysis;
  return sentence
    ? [{ sentenceId: sentence.id, synId, structure: sentence.syntax.find(syntax => syntax.synId === synId)?.structure ?? null }]
    : [];
}

export function sameSyntax(a: SentenceSyntax[], b: SentenceSyntax[]): boolean {
  return a.length === b.length && a.every((item, i) => item.sentenceId === b[i].sentenceId && item.synId === b[i].synId);
}

/** The first reading the document has of these parses. */
export function firstReadingOf(sentences: SentenceSyntax[], document: { sentences: SentenceAnalysis[]; sequences?: SequenceAnalysis[] }): SemanticAnalysis | null {
  if (sentences.length === 1) {
    return document.sentences.find(sentence => sentence.id === sentences[0].sentenceId)
      ?.semantics.find(semantic => semantic.syntacticOrigin === sentences[0].synId) ?? null;
  }
  for (const sequence of sentences.length ? document.sequences ?? [] : []) {
    const reading = sequence.semantics.find(semantic =>
      sameSyntax(sentencesOfSequence(sequence, semantic.syntacticOrigin, []), sentences));
    if (reading) return reading;
  }
  return null;
}

/** How a reading of one sentence was composed; without a reading, the partial proofs of its parse.
 *  Null if GSWB sent none, and for a sequence: merging is no proof. */
export function proofsOf(derivations: GswbDerivation[], sentences: SentenceSyntax[], reading: SemanticAnalysis | null): GswbProofNode[] | null {
  if (sentences.length !== 1) return null;
  if (reading) {
    const proof = derivations.map(derivation => derivation.proofTrees?.[reading.semId]).find(tree => !!tree);
    return proof ? [proof] : null;
  }
  const partial = derivations
    .filter(derivation => derivation.solutionKey === sentences[0].synId && !derivation.solutionIds.length)
    .flatMap(derivation => derivation.partialProofTrees ?? []);
  return partial.length ? partial : null;
}

/** `next`, but with the parts of `previous` that did not change, so that their views keep their
 *  folds and zoom; `previous` itself if nothing changed. Every discourse has a sentence-1 with a
 *  parse S0, so the structures have to be the same ones too. */
export function updated(previous: Representations, next: Representations): Representations {
  const sameProofs = previous.proofs?.length === next.proofs?.length
    && (next.proofs ?? []).every((proof, i) => proof === previous.proofs![i]);
  const sameSentences = sameSyntax(previous.sentences, next.sentences)
    && next.sentences.every((sentence, i) => sentence.structure === previous.sentences[i].structure);
  const result = {
    sentences: sameSentences ? previous.sentences : next.sentences,
    proofs: sameProofs ? previous.proofs : next.proofs,
    semantics: next.semantics,
  };
  return result.sentences === previous.sentences && sameProofs && result.semantics === previous.semantics ? previous : result;
}
