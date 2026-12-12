import { LigerStructure, SentenceAnalysis, SequenceAnalysis } from '../models/models';

/** One sentence's syntactic analysis, as the representation view draws it. */
export interface SentenceSyntax {
  sentenceId: string;
  synId: string;
  structure: LigerStructure | null;
}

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
