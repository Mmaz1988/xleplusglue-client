import {
  agreesWithPrior,
  choiceKey,
  compositeAnalysisId,
  emptyMovePart,
  isEmptyMovePart,
  pcdrsChoices,
  findElementById,
  inferenceResultsFromDocument,
  majorityVerdict,
  majorityVote,
  majorityVoteOf,
  reasoningVerdictOf,
  vampireFailed,
  verdictMarks,
  nliLabelFromVerdicts,
  parseReasoningAssignmentId,
  readingOf,
  reasoningAssignmentId,
  reasoningUpdateId,
  resolveElement,
  selectedSentenceSemantics,
  selectedSentenceSyntax,
  semVisDisplay,
  validateAnalysisDocument,
  validateSentenceAnalysis,
  validateSequenceAnalysis,
  synSemMappingOf,
  reasoningAssignmentOf,
  writeReasoningUpdate,
} from './analysis-model';
import {
  ReasoningCheckSet,
  ReasoningVerdict,
  RegressionTestingSession,
  SentenceAnalysis,
  SequenceAnalysis,
  XlePlusGlueDocument,
  createRegressionTestingSession,
  createRegressionAnalysisDocument,
  regressionDocumentToSession,
  regressionSessionToDocument,
  ReasoningUpdate,
  sameReasoningUpdate,
  storageFingerprint,
  storageJson,
} from './models/models';

describe('analysis model helpers', () => {
  const structure = {
    constraints: [],
    annotations: [],
    choiceSpace: {},
  };

  const sentence = (): SentenceAnalysis => ({
    id: 'sentence-1',
    text: 'A sentence.',
    syntax: [{
      synId: 'syn-1',
      structure,
      graph: { graphElements: [] },
    }],
    semantics: [
      { syntacticOrigin: 'syn-1', semId: 'sem-1', semString: 'P', semType: 'lfgxdrt' },
      { syntacticOrigin: 'syn-1', semId: 'sem-2', semString: 'Q', semType: 'lfgxdrt' },
    ],
    synSemMapping: { 'syn-1': ['sem-1', 'sem-2'] },
  });

  const sequence = (): SequenceAnalysis => ({
    id: 'seq-1',
    text: 'A sentence. Another sentence.',
    sentenceIds: ['sentence-1'],
    syntax: [{
      synId: 'syn-1+syn-2',
      structure,
      graph: { graphElements: [] },
    }],
    semantics: [
      { syntacticOrigin: 'syn-1+syn-2', semId: 'sem-1+sem-3', semString: 'P & Q', semType: 'lfgxdrt' },
    ],
    synSemMapping: { 'syn-1+syn-2': ['sem-1+sem-3'] },
  });

  const document = (): XlePlusGlueDocument => ({
    id: 'doc-1',
    semanticType: 'lfgxdrt',
    sentences: [sentence()],
    sequences: [sequence()],
    elements: [
      { kind: 'sentence', id: 'sentence-1' },
      { kind: 'sequence', id: 'seq-1' },
    ],
  });

  it('creates ordered composite IDs', () => {
    expect(compositeAnalysisId(['syn-1', 'syn-4'])).toBe('syn-1+syn-4');
  });

  it('refuses a part without an ID rather than dropping it, as GSWB does', () => {
    // Dropped, `syn-1 + blank + syn-4` was the id of the two-part `syn-1+syn-4`.
    expect(() => compositeAnalysisId(['syn-1', '', 'syn-4'])).toThrowError(/part 2 of 3 has no ID/);
    expect(() => compositeAnalysisId(['syn-1', '  '])).toThrowError(/part 2 of 2/);
    expect(() => compositeAnalysisId([])).toThrowError(/without parent IDs/);
  });

  it('uses only selected sentence semantics without deleting alternatives', () => {
    const value = sentence();
    value.selectedSemanticIds = ['sem-2'];

    expect(selectedSentenceSemantics(value).map(semantic => semantic.semId)).toEqual(['sem-2']);
    expect(value.semantics.map(semantic => semantic.semId)).toEqual(['sem-1', 'sem-2']);
  });

  it('validates syntax origins and semantic mappings', () => {
    expect(() => validateSentenceAnalysis(sentence())).not.toThrow();
    const invalid = sentence();
    invalid.semantics[0].syntacticOrigin = 'missing-syntax';
    expect(() => validateSentenceAnalysis(invalid)).toThrow();
  });

  describe('validateSequenceAnalysis', () => {
    it('accepts a sequence whose syntax origins and sentenceIds all resolve', () => {
      expect(() => validateSequenceAnalysis(document(), sequence())).not.toThrow();
    });

    it('rejects a sequence with an unknown syntactic origin', () => {
      const invalid = sequence();
      invalid.semantics[0].syntacticOrigin = 'missing-syntax';
      expect(() => validateSequenceAnalysis(document(), invalid)).toThrow();
    });

    it('rejects a sequence referencing a sentence id absent from SENTENCES', () => {
      const invalid = sequence();
      invalid.sentenceIds = ['sentence-1', 'ghost-sentence'];
      expect(() => validateSequenceAnalysis(document(), invalid)).toThrow();
    });

    it('rejects a sequence referencing the same sentence id twice', () => {
      // Regression for the captured reset-corruption bug (see
      // docs/plans/DOCUMENT_BUILDER_UNIFICATION_PLAN.md,
      // misc/analysis-document-1787160588928.json): a sequence with
      // sentenceIds ['sentence-1', 'sentence-2', 'sentence-2'] previously passed
      // validation even though a discourse never merges an existing sentence with
      // itself.
      const doc = document();
      doc.sentences.push({ ...sentence(), id: 'sentence-2', synSemMapping: {}, semantics: [], syntax: [] });
      const invalid = sequence();
      invalid.sentenceIds = ['sentence-1', 'sentence-2', 'sentence-2'];
      expect(() => validateSequenceAnalysis(doc, invalid)).toThrowError(/more than once/);
    });
  });

  describe('resolveElement / findElementById', () => {
    it('resolves a sentence ref against SENTENCES', () => {
      const doc = document();
      expect(resolveElement(doc, { kind: 'sentence', id: 'sentence-1' })).toBe(doc.sentences[0]);
    });

    it('resolves a sequence ref against SEQUENCES', () => {
      const doc = document();
      expect(resolveElement(doc, { kind: 'sequence', id: 'seq-1' })).toBe(doc.sequences[0]);
    });

    it('returns undefined for a ref that resolves against neither registry', () => {
      const doc = document();
      expect(resolveElement(doc, { kind: 'sentence', id: 'ghost' })).toBeUndefined();
      expect(findElementById(doc, 'ghost')).toBeUndefined();
    });

    it('finds either kind by id alone', () => {
      const doc = document();
      expect(findElementById(doc, 'sentence-1')).toBe(doc.sentences[0]);
      expect(findElementById(doc, 'seq-1')).toBe(doc.sequences[0]);
    });
  });

  describe('validateAnalysisDocument', () => {
    it('accepts a well-formed document', () => {
      expect(() => validateAnalysisDocument(document())).not.toThrow();
    });

    it('throws when an elements ref does not resolve against sentences/sequences', () => {
      const doc = document();
      doc.elements.push({ kind: 'sentence', id: 'ghost' });
      expect(() => validateAnalysisDocument(doc)).toThrow();
    });
  });

  describe('reasoning layer', () => {
    const checks = (): ReasoningCheckSet => ({
      info_pos_check: { tptp: 'fof(a).' },
      info_neg_check: { tptp: 'fof(b).' },
      cons_pos_check: { tptp: 'fof(c).' },
      cons_neg_check: { tptp: 'fof(d).' },
    });

    const verdict = (consistent: boolean, informative: boolean | null): ReasoningVerdict =>
      ({ consistent, informative, relevant: true });

    /** sentence-1 is the premise, seq-1 the hypothesis -- an N+M pair rather than the
     *  1+1 chat case, so the positional side alignment is actually exercised. */
    const reasoningDocument = (): XlePlusGlueDocument => {
      const doc = document();
      doc.discourseUpdates = [{
        id: 'du-seq-1',
        sourceElementId: 'seq-1',
        sourceElementKind: 'sequence',
        discourse: [{
          id: 'mapping-7',
          semanticOrigin: 'sem-1+sem-3',
          drsString: 'P & Q',
          ruleBranch: 1,
          anaphoraMapping: { relations: [] },
          collapsed: true,
        }],
        semDiscourseMapping: { 'sem-1+sem-3': ['mapping-7'] },
      }];
      const updateId = reasoningUpdateId(['sentence-1'], ['seq-1']);
      doc.reasoningUpdates = [{
        id: updateId,
        premiseElementIds: ['sentence-1'],
        hypothesisElementIds: ['seq-1'],
        logicType: 'fof',
        assignments: [{
          id: reasoningAssignmentId({
            updateId,
            premiseSemanticIds: ['sem-1'],
            hypothesisSemanticIds: ['sem-1+sem-3'],
            ruleBranchIndex: 1,
            anaphoraBranchId: 'mapping-7',
          }),
          premiseSemanticIds: ['sem-1'],
          hypothesisSemanticIds: ['sem-1+sem-3'],
          ruleBranchIndex: 1,
          discourseUpdateId: 'du-seq-1',
          discourseId: 'mapping-7',
          contextTptp: 'fof(context).',
          checks: checks(),
        }],
      }];
      return doc;
    };

    it('round-trips an assignment id through every component', () => {
      const id = reasoningAssignmentId({
        updateId: 'ru-n0',
        premiseSemanticIds: ['sem-1', 'sem-2'],
        hypothesisSemanticIds: ['sem-4'],
        ruleBranchIndex: 2,
        anaphoraBranchId: 'sem-1+sem-4-pcdrs-3',
      });

      expect(id).toBe('ru-n0/P[sem-1,sem-2]/H[sem-4]/r2/msem-1+sem-4-pcdrs-3');
      expect(parseReasoningAssignmentId(id)).toEqual({
        updateId: 'ru-n0',
        premiseSemanticIds: ['sem-1', 'sem-2'],
        hypothesisSemanticIds: ['sem-4'],
        ruleBranchIndex: 2,
        anaphoraBranchId: 'sem-1+sem-4-pcdrs-3',
      });
    });

    it('keeps ids parseable when a mapping id contains the separators', () => {
      const id = reasoningAssignmentId({
        updateId: 'ru-n0',
        premiseSemanticIds: ['sem-1'],
        hypothesisSemanticIds: ['sem-2'],
        ruleBranchIndex: 0,
        anaphoraBranchId: 'branch/with/slashes+and+pluses',
      });

      expect(parseReasoningAssignmentId(id).anaphoraBranchId).toBe('branch/with/slashes+and+pluses');
      expect(parseReasoningAssignmentId(id).updateId).toBe('ru-n0');
    });

    it('prefers an explicit item id for the update id and falls back to element scope', () => {
      expect(reasoningUpdateId(['sentence-1'], ['sentence-2'], 'n0')).toBe('ru-n0');
      expect(reasoningUpdateId(['sentence-1', 'sentence-2'], ['sentence-3']))
        .toBe('ru-sentence-1+sentence-2=>sentence-3');
    });

    it('rejects a malformed assignment id', () => {
      expect(() => parseReasoningAssignmentId('ru-n0/nonsense')).toThrow();
    });

    it('accepts a well-formed reasoning update', () => {
      expect(() => validateAnalysisDocument(reasoningDocument())).not.toThrow();
    });

    it('throws when the four check names are not exactly present', () => {
      const doc = reasoningDocument();
      delete (doc.reasoningUpdates![0].assignments[0].checks as any).cons_neg_check;
      expect(() => validateAnalysisDocument(doc)).toThrowError(/must carry exactly the checks/);
    });

    it('allows a failed assignment to omit its checks', () => {
      const doc = reasoningDocument();
      doc.reasoningUpdates![0].assignments[0].checks = {} as ReasoningCheckSet;
      doc.reasoningUpdates![0].assignments[0].failure = 'collapse failed';
      expect(() => validateAnalysisDocument(doc)).not.toThrow();
    });

    it('throws when the discourse pointer does not resolve', () => {
      const doc = reasoningDocument();
      doc.reasoningUpdates![0].assignments[0].discourseId = 'ghost-mapping';
      expect(() => validateAnalysisDocument(doc)).toThrowError(/unknown discourse analysis/);
    });

    it('throws when only one half of the discourse pointer is set', () => {
      const doc = reasoningDocument();
      delete doc.reasoningUpdates![0].assignments[0].discourseUpdateId;
      expect(() => validateAnalysisDocument(doc)).toThrowError(/both discourseUpdateId and discourseId/);
    });

    it('throws when a premise element id does not resolve', () => {
      const doc = reasoningDocument();
      doc.reasoningUpdates![0].premiseElementIds = ['ghost'];
      expect(() => validateAnalysisDocument(doc)).toThrowError(/unknown premise element/);
    });

    it('throws when semantic ids are not positionally aligned with their elements', () => {
      const doc = reasoningDocument();
      doc.reasoningUpdates![0].assignments[0].premiseSemanticIds = ['sem-1', 'sem-2'];
      expect(() => validateAnalysisDocument(doc)).toThrowError(/semantic ids for/);
    });

    it('throws when a semantic id is not a reading of the element at its position', () => {
      const doc = reasoningDocument();
      doc.reasoningUpdates![0].assignments[0].premiseSemanticIds = ['sem-1+sem-3'];
      expect(() => validateAnalysisDocument(doc)).toThrowError(/not a reading of sentence-1/);
    });

    it('throws when an assignment id does not belong to its update', () => {
      const doc = reasoningDocument();
      doc.reasoningUpdates![0].assignments[0].id =
        doc.reasoningUpdates![0].assignments[0].id.replace('ru-', 'ru-other-');
      expect(() => validateAnalysisDocument(doc)).toThrowError(/does not belong to reasoning update/);
    });

    it('throws on duplicate assignment ids', () => {
      const doc = reasoningDocument();
      const update = doc.reasoningUpdates![0];
      update.assignments.push({ ...update.assignments[0] });
      expect(() => validateAnalysisDocument(doc)).toThrowError(/duplicate assignment id/);
    });

    it('votes by strict majority, resolving ties to false', () => {
      expect(majorityVote([true, true, false])).toBe(true);
      expect(majorityVote([true, false])).toBe(false);
      expect(majorityVote([true])).toBe(true);
      expect(majorityVote([])).toBe(false);
    });

    it('derives the NLI label -- consistent but uninformative means entailment', () => {
      expect(nliLabelFromVerdicts(true, false)).toBe('1');
      expect(nliLabelFromVerdicts(true, true)).toBe('0');
      expect(nliLabelFromVerdicts(false, true)).toBe('-1');
      expect(nliLabelFromVerdicts(false, false)).toBe('-1');
    });

    it('aggregates assignment verdicts and ignores unscored assignments', () => {
      const base = reasoningDocument().reasoningUpdates![0].assignments[0];
      const aggregated = majorityVerdict([
        { ...base, id: 'a', verdict: verdict(true, false) },
        { ...base, id: 'b', verdict: verdict(true, false) },
        { ...base, id: 'c', verdict: verdict(false, true) },
        { ...base, id: 'd' },
      ]);

      expect(aggregated?.label).toBe('1');
      expect(aggregated?.consistent).toBe(true);
      expect(aggregated?.informative).toBe(false);
      expect(aggregated?.assignmentIds).toEqual(['a', 'b', 'c']);
    });

    it('returns no aggregate verdict when nothing has been scored', () => {
      expect(majorityVerdict([])).toBeUndefined();
    });

    it('gives an inconsistent reading\'s uncomputed informativity no vote', () => {
      expect(majorityVoteOf([true, null, null, undefined])).toBeTrue();
      expect(majorityVoteOf([true, false, null])).toBeFalse();
      expect(majorityVoteOf([null])).toBeFalse();

      // Three consistent readings, two of them informative, and two inconsistent ones:
      // neutral. Counting the two nulls as uninformative would make it an entailment.
      const base = reasoningDocument().reasoningUpdates![0].assignments[0];
      const aggregated = majorityVerdict([
        { ...base, id: 'a', verdict: verdict(true, true) },
        { ...base, id: 'b', verdict: verdict(true, true) },
        { ...base, id: 'c', verdict: verdict(true, false) },
        { ...base, id: 'd', verdict: verdict(false, null) },
        { ...base, id: 'e', verdict: verdict(false, null) },
      ]);
      expect(aggregated?.consistent).toBeTrue();
      expect(aggregated?.informative).toBeTrue();
      expect(aggregated?.label).toBe('0');
    });

    it('gives a reading Vampire could not read no verdict and no vote', () => {
      const failed = reasoningVerdictOf({
        glyph: '', consistent: null, informative: null, relevant: false,
        consistency_evidence: 'error', informativity_evidence: 'error',
      }, 't');
      expect(failed.consistent).toBeNull();
      expect(vampireFailed(failed)).toBeTrue();
      expect(vampireFailed({ consistent: true, informativity_evidence: 'error' })).toBeTrue();
      expect(vampireFailed(verdict(true, false))).toBeFalse();
      expect(verdictMarks(failed)).toContain('Vampire error');

      const base = reasoningDocument().reasoningUpdates![0].assignments[0];
      const aggregated = majorityVerdict([
        { ...base, id: 'a', verdict: verdict(true, false) },
        { ...base, id: 'b', verdict: failed },
        { ...base, id: 'c', verdict: failed },
      ]);
      expect(aggregated?.label).toBe('1');
      expect(aggregated?.assignmentIds).toEqual(['a']);
      expect(majorityVerdict([{ ...base, id: 'b', verdict: failed }])).toBeUndefined();
    });

    it('stores a Vampire check\'s verdict with its evidence and an uncomputed informativity', () => {
      const stored = reasoningVerdictOf({
        glyph: '<svg/>', consistent: false, informative: null, relevant: false,
        consistency_evidence: 'refuted', informativity_evidence: 'skipped', proof_files: ['a', 'b', 'c', 'd'],
      }, 't');
      expect(stored).toEqual({
        consistent: false, informative: null, relevant: false,
        consistencyEvidence: 'refuted', informativityEvidence: 'skipped',
        glyph: '<svg/>', proofFiles: ['a', 'b', 'c', 'd'], computedAt: 't',
      });
      // A verdict from before the evidence fields keeps its booleans.
      expect(reasoningVerdictOf({ glyph: '', consistent: true, informative: false, relevant: false }, 't').informative)
        .toBeFalse();
      expect(verdictMarks(stored)).toBe('inconsistent, informativity not checked, irrelevant');
    });
  });

  describe('regression v3 session shape', () => {
    const checks = (): ReasoningCheckSet => ({
      info_pos_check: { tptp: 'fof(a).' },
      info_neg_check: { tptp: 'fof(b).' },
      cons_pos_check: { tptp: 'fof(c).' },
      cons_neg_check: { tptp: 'fof(d).' },
    });

    /** One NLI item's reasoning update, keyed by the item id the way regression mints it. */
    const regressionDocument = (label: boolean): XlePlusGlueDocument => {
      const doc = document();
      const updateId = reasoningUpdateId(['S1'], ['S2'], 'n3');
      const assignment = (suffix: string, verdictValue: ReasoningVerdict) => ({
        id: reasoningAssignmentId({
          updateId,
          premiseSemanticIds: ['sem-1'],
          hypothesisSemanticIds: ['sem-2'],
          ruleBranchIndex: 1,
          anaphoraBranchId: suffix,
        }),
        premiseSemanticIds: ['sem-1'],
        hypothesisSemanticIds: ['sem-2'],
        ruleBranchIndex: 1,
        contextTptp: 'fof(context).',
        checks: checks(),
        verdict: verdictValue,
      });
      doc.reasoningUpdates = [{
        id: updateId,
        premiseElementIds: ['S1'],
        hypothesisElementIds: ['S2'],
        itemId: 'n3',
        logicType: 'fof',
        assignments: [
          assignment('m1', { consistent: true, informative: label, relevant: true, glyph: 'g1' }),
          assignment('m2', { consistent: true, informative: label, relevant: true, glyph: 'g2' }),
        ],
      }];
      return doc;
    };

    it('mints a regression update id from the item id, not the element pair', () => {
      expect(reasoningUpdateId(['S1'], ['S2'], 'n3')).toBe('ru-n3');
    });

    it('derives inference results from the document reasoning updates', () => {
      const results = inferenceResultsFromDocument(
        regressionDocument(false),
        [{ id: 'n3', gold_label: '1' }],
        { S1: 'A man walks.', S2: 'Someone walks.' });

      // consistent and NOT informative -> the conclusion follows: entailment.
      expect(results['n3'].predictedLabel).toBe('1');
      expect(results['n3'].mismatch).toBeFalse();
      expect(results['n3'].premises).toEqual(['A man walks.']);
      expect(results['n3'].conclusion).toBe('Someone walks.');
      expect(results['n3'].glyphs).toEqual(['g1', 'g2']);
    });

    it('yields nothing for an item with no reasoning update', () => {
      const results = inferenceResultsFromDocument(
        regressionDocument(false), [{ id: 'n9', gold_label: '1' }], {});

      expect(results['n9']).toBeUndefined();
    });

    it('round-trips one document per NLI item through the v4 session shape', () => {
      const session: RegressionTestingSession = {
        ...createRegressionTestingSession(),
        analysisDocuments: { n3: regressionDocument(true) },
      };

      const stored = regressionSessionToDocument(session);
      expect(stored.schemaVersion).toBe(6);
      expect(stored.analysis.documents['n3'].reasoningUpdates!.length).toBe(1);

      const restored = regressionDocumentToSession(stored);
      expect(restored.analysisDocuments['n3'].reasoningUpdates![0].id).toBe('ru-n3');
      expect(restored.analysisDocuments['n3'].reasoningUpdates![0].assignments.length).toBe(2);
    });

    describe('stored readings', () => {
      const choice = (point: string, target: string) => ({
        kind: 'PRESUPPOSITION', point, pointLabel: 'the board', resolution: 'ACCOMMODATED', target,
        targetLabel: target, id: `PRESUPPOSITION@${point}=${target}`, direct: true, site: null, siteLabel: null, name: null,
      } as any);
      const withDiscourse = (): XlePlusGlueDocument => {
        const doc = regressionDocument(true);
        doc.discourseUpdates = [{
          id: 'du-1', sourceElementId: 'S1', sourceElementKind: 'sentence', semDiscourseMapping: {},
          discourse: [
            { id: 'r1', semanticOrigin: 's0', drsString: 'a', ruleBranch: 1, anaphoraMapping: { relations: [] }, collapsed: false,
              choices: [choice('3-12', 'GLOBAL'), choice('22-32', 'LOCAL')] },
            { id: 'r2', semanticOrigin: 's0', drsString: 'b', ruleBranch: 1, anaphoraMapping: { relations: [] }, collapsed: false,
              choices: [choice('3-12', 'LOCAL'), choice('22-32', 'LOCAL')] },
            { id: 'r3', semanticOrigin: 's0', drsString: 'c', ruleBranch: 1, anaphoraMapping: { relations: [] }, collapsed: false },
          ],
          pragmaticSelection: { choiceIds: ['PRESUPPOSITION@3-12=LOCAL'], hiddenReadingIds: ['r3'] },
        } as any];
        return doc;
      };

      it('stores each choice once, the readings pointing into the table, and reads them back', () => {
        const session: RegressionTestingSession = { ...createRegressionTestingSession(), analysisDocuments: { n3: withDiscourse() } };
        const stored: any = regressionSessionToDocument(session);
        const update = stored.analysis.documents['n3'].discourseUpdates[0];
        expect(update.choiceTable.map((entry: any) => entry.id))
          .toEqual(['PRESUPPOSITION@3-12=GLOBAL', 'PRESUPPOSITION@22-32=LOCAL', 'PRESUPPOSITION@3-12=LOCAL']);
        expect(update.discourse.map((reading: any) => reading.choices)).toEqual([[0, 1], [2, 1], undefined]);

        const restored = regressionDocumentToSession(JSON.parse(JSON.stringify(stored)));
        expect(restored.analysisDocuments['n3'].discourseUpdates).toEqual(session.analysisDocuments['n3'].discourseUpdates);
      });

      it('stores the selections apart from the document, and an older session\'s inline ones still load', () => {
        const session: RegressionTestingSession = { ...createRegressionTestingSession(), analysisDocuments: { n3: withDiscourse() } };
        const stored: any = regressionSessionToDocument(session);
        expect(stored.analysis.documents['n3'].discourseUpdates[0].pragmaticSelection).toBeUndefined();
        expect(stored.analysis.documentSelections).toEqual({
          n3: { 'du-1': { pragmaticSelection: { choiceIds: ['PRESUPPOSITION@3-12=LOCAL'], hiddenReadingIds: ['r3'] } } },
        });

        const older = JSON.parse(JSON.stringify(stored));
        delete older.analysis.documentSelections;
        older.analysis.documents['n3'].discourseUpdates[0].pragmaticSelection = { choiceIds: [], hiddenReadingIds: ['r1'] };
        expect(regressionDocumentToSession(older).analysisDocuments['n3'].discourseUpdates[0].pragmaticSelection)
          .toEqual({ choiceIds: [], hiddenReadingIds: ['r1'] });
      });

      it('serializes as JSON.stringify does, reusing the readings\' text', () => {
        const session: RegressionTestingSession = { ...createRegressionTestingSession(), analysisDocuments: { n3: withDiscourse() } };
        const stored = regressionSessionToDocument(session);
        expect(storageJson(stored)).toBe(JSON.stringify(stored));
        expect(storageJson(regressionSessionToDocument(session))).toBe(JSON.stringify(stored));
        expect(storageJson(undefined)).toBe('null');
      });

      it('fingerprints a stored session without keeping its text: equal for equal JSON, different for a change', () => {
        const session: RegressionTestingSession = { ...createRegressionTestingSession(), analysisDocuments: { n3: withDiscourse() } };
        const stored: any = regressionSessionToDocument(session);
        expect(storageFingerprint(stored)).toBe(storageFingerprint(regressionSessionToDocument(session)));
        const changed = JSON.parse(JSON.stringify(stored));
        changed.analysis.documents.n3.discourseUpdates[0].discourse[0].drsString += ' ';
        expect(storageFingerprint(changed)).not.toBe(storageFingerprint(stored));
        expect(storageFingerprint({ a: 1 })).not.toBe(storageFingerprint({ a: 2 }));
        expect(storageFingerprint(undefined)).toBe(storageFingerprint(null));
      });
    });

    it('keeps each item\'s document separate, so one item cannot see another\'s readings', () => {
      const session: RegressionTestingSession = {
        ...createRegressionTestingSession(),
        analysisDocuments: { n3: regressionDocument(true), n4: regressionDocument(true) },
      };

      const stored = regressionSessionToDocument(session);
      const restored = regressionDocumentToSession(stored);

      expect(Object.keys(restored.analysisDocuments).sort()).toEqual(['n3', 'n4']);
      expect(restored.analysisDocuments['n3']).not.toBe(restored.analysisDocuments['n4']);
      expect(restored.analysisDocuments['n3'].sentences)
        .not.toBe(restored.analysisDocuments['n4'].sentences);
    });

    it('does not persist check graphs, which is what makes autosave unmanageable', () => {
      const session: RegressionTestingSession = {
        ...createRegressionTestingSession(),
        analysisDocuments: { n3: regressionDocument(true) },
      };
      const heavy = session.analysisDocuments['n3'].reasoningUpdates![0].assignments[0].checks;
      (heavy.info_pos_check as any).graph = structure;
      (heavy.info_pos_check as any).semanticSvg = '<svg/>';

      const stored = regressionSessionToDocument(session);
      const persisted = stored.analysis.documents['n3'].reasoningUpdates![0].assignments[0].checks;
      expect(persisted.info_pos_check.tptp).toBe(heavy.info_pos_check.tptp);
      expect(persisted.info_pos_check.graph).toBeUndefined();
      expect(persisted.info_pos_check.semanticSvg).toBeUndefined();
    });

    it('treats a rebuilt update as unchanged when only its timestamps moved', () => {
      const base = regressionDocument(true).reasoningUpdates![0];
      const rebuilt: ReasoningUpdate = JSON.parse(JSON.stringify(base));
      rebuilt.createdAt = '2030-01-01T00:00:00.000Z';
      rebuilt.updatedAt = '2030-01-01T00:00:00.000Z';
      rebuilt.assignments.forEach(assignment => {
        if (assignment.verdict) (assignment.verdict as any).computedAt = '2030-01-01T00:00:00.000Z';
      });

      // Regression rebuilds every update on each 15s results poll. If a rebuild that says
      // exactly the same thing counts as a change, the autosave re-uploads every item's
      // document each poll -- which is what these three fields alone used to force.
      expect(sameReasoningUpdate(base, rebuilt)).toBeTrue();
    });

    it('treats a rebuilt update as changed when anything substantive moved', () => {
      const base = regressionDocument(true).reasoningUpdates![0];

      const extraAssignment: ReasoningUpdate = JSON.parse(JSON.stringify(base));
      extraAssignment.assignments.push({
        ...JSON.parse(JSON.stringify(base.assignments[0])), id: `${base.assignments[0].id}-second`,
      });
      expect(sameReasoningUpdate(base, extraAssignment)).toBeFalse();

      const flippedVerdict: ReasoningUpdate = JSON.parse(JSON.stringify(base));
      const verdict = flippedVerdict.assignments[0].verdict;
      if (verdict) verdict.consistent = !verdict.consistent;
      expect(sameReasoningUpdate(base, flippedVerdict)).toBeFalse();

      const newFailure: ReasoningUpdate = JSON.parse(JSON.stringify(base));
      newFailure.failure = 'a branch failed to prepare';
      expect(sameReasoningUpdate(base, newFailure)).toBeFalse();
    });

    it('does not persist syntax graphs, which no stored document is ever read back for', () => {
      const session: RegressionTestingSession = {
        ...createRegressionTestingSession(),
        analysisDocuments: { n3: regressionDocument(true) },
      };
      const doc = session.analysisDocuments['n3'];
      doc.sentences.forEach(sentence =>
        sentence.syntax.forEach(syntax => (syntax as any).graph = { graphElements: [{ data: { id: 'n' } }] }));
      (doc.sequences ?? []).forEach(sequence =>
        sequence.syntax.forEach(syntax => (syntax as any).graph = { graphElements: [{ data: { id: 'n' } }] }));

      const stored = regressionSessionToDocument(session).analysis.documents['n3'];

      // The graph is a rendering companion LiGER builds from the very structure stored
      // beside it, and nothing reads it back: chat/analysis documents are never rehydrated
      // (data.service has no GET for them), and regression's only renderer of one is
      // called from glue-vis against the live document.
      stored.sentences.forEach(sentence => sentence.syntax.forEach(syntax => {
        expect((syntax as any).graph).toBeUndefined();
        expect(syntax.structure).toBeTruthy();
      }));
      (stored.sequences ?? []).forEach(sequence => sequence.syntax.forEach(syntax => {
        expect((syntax as any).graph).toBeUndefined();
        expect(syntax.structure).toBeTruthy();
      }));

      // Narrowing the STORED copy only -- the in-memory document still renders.
      expect((session.analysisDocuments['n3'].sentences[0].syntax[0] as any).graph).toBeTruthy();
    });

    it('reads a v2 session, which has no documents, as an empty map', () => {
      const v2 = {
        schemaVersion: 2,
        metadata: { id: 'session-1', redisSessionKey: 'session-1' },
        inputs: {},
        analysis: { system: {}, human: {}, save_state: {} },
      };

      const restored = regressionDocumentToSession(v2);
      expect(restored.analysisDocuments).toEqual({});
    });

    it('ignores a legacy v3 single document instead of guessing at a partition', () => {
      // v2/v3 sessions are refused by the store, so this shape never reaches the client.
      // If one somehow did, inventing a partition here would guess at item membership.
      const v3 = {
        schemaVersion: 3,
        metadata: { id: 'session-1', redisSessionKey: 'session-1' },
        inputs: {},
        analysis: { system: {}, human: {}, save_state: {}, document: regressionDocument(true) },
      };

      const restored = regressionDocumentToSession(v3);
      expect(restored.analysisDocuments).toEqual({});
    });
  });

  describe('selectedSentenceSyntax', () => {
    const sentence = (selected?: string[]): any => ({
      id: 'sentence-1', text: 'ambiguous',
      syntax: [{ synId: 'S0' }, { synId: 'S1' }, { synId: 'S2' }],
      semantics: [
        { semId: 'a', syntacticOrigin: 'S0' }, { semId: 'b', syntacticOrigin: 'S0' },
        { semId: 'c', syntacticOrigin: 'S1' },
        { semId: 'd', syntacticOrigin: 'S2' },
      ],
      synSemMapping: { S0: ['a', 'b'], S1: ['c'], S2: ['d'] },
      ...(selected ? { selectedSemanticIds: selected } : {}),
    });

    /** The point of SYNSEM_MAPPING being a disjoint partition: disambiguating semantically
     *  tells you exactly which syntactic analyses no longer have a reading. */
    it('drops syntax whose readings were all deselected', () => {
      const surviving = selectedSentenceSyntax(sentence(['c']));
      expect(surviving.map(s => s.synId)).toEqual(['S1']);
    });

    it('keeps a syntax that retains at least one selected reading', () => {
      const surviving = selectedSentenceSyntax(sentence(['b', 'd']));
      expect(surviving.map(s => s.synId)).toEqual(['S0', 'S2']);
    });

    it('narrows an explicit selection only -- never invents one', () => {
      expect(selectedSentenceSyntax(sentence()).map(s => s.synId)).toEqual(['S0', 'S1', 'S2']);
    });

    it('leaves a sentence whose readings are not derived yet untouched', () => {
      // Normal for an appended sentence: its syntax is registered, its readings live in
      // the sequence.
      const notYetDerived: any = {
        id: 'sentence-2', text: 'the woman smiled',
        syntax: [{ synId: 'S0' }], semantics: [], synSemMapping: {},
        selectedSemanticIds: [],
      };
      expect(selectedSentenceSyntax(notYetDerived).map((s: any) => s.synId)).toEqual(['S0']);
    });

    it('does not strip everything when a selection matches nothing', () => {
      // Better to over-supply than to hand LiGER an empty parsedSentences entry.
      expect(selectedSentenceSyntax(sentence(['nonexistent'])).map(s => s.synId))
        .toEqual(['S0', 'S1', 'S2']);
    });
  });

  describe('derived readings on the wire', () => {
    const reading = { syntacticOrigin: 'S0', semId: 's1', semString: '([x1],[dog(x1)])', semType: 'lfgxdrt' };

    it('are read from semanticAnalysis, and a solution without one is refused', () => {
      expect(readingOf({ id: 's1', semanticAnalysis: reading })).toBe(reading);
      expect(() => readingOf({ id: 'pcdrs-1', solution: '<svg></svg>', semantic: 'drs' }))
        .toThrowError(/pcdrs-1 carries no semanticAnalysis/);
    });

    it('show their SVG, or their text where GSWB renders none; a PCDRS reading shows its own fields', () => {
      expect(semVisDisplay({ id: 's1', semanticAnalysis: { ...reading, svg: '<svg>s1</svg>' } }))
        .toEqual({ solution: '<svg>s1</svg>', semantic: '([x1],[dog(x1)])' });
      expect(semVisDisplay({ id: 's1', semanticAnalysis: { ...reading, semString: '', semType: 'prolog-drt', prologRender: 'drs' } }))
        .toEqual({ solution: 'drs', semantic: undefined });
      expect(semVisDisplay({ id: 'pcdrs-1', solution: '<svg>p</svg>', semantic: 'A:[]' }))
        .toEqual({ solution: '<svg>p</svg>', semantic: 'A:[]' });
    });
  });

  describe('a PCDRS\'s choices (N4 6d)', () => {
    const prior = 'drs([x1],[man(x1)]),A:[a(s3:y1,x1),a(s5:y2,x1)],P:[p(s3,s3),p(s5,s0)]';

    it('reads the A: and P: entries, keyed by pronoun and p-box', () => {
      expect(pcdrsChoices(prior)).toEqual(['A a(s3:y1,x1)', 'A a(s5:y2,x1)', 'P p(s3,s3)', 'P p(s5,s0)']);
      expect(pcdrsChoices(prior).map(choiceKey)).toEqual(['A s3:y1', 'A s5:y2', 'P s3', 'P s5']);
      expect(pcdrsChoices('drs([x1],[man(x1)])')).toEqual([]);
    });

    it('keeps a reading that makes the prior\'s choices and new ones of its own', () => {
      expect(agreesWithPrior('drs(...),A:[a(s3:y1,x1),a(s5:y2,x1),a(s7:x2,/)],P:[p(s3,s3),p(s5,s0)]', prior)).toBeTrue();
    });

    it('drops a reading that binds an earlier pronoun or places an earlier p-box otherwise', () => {
      expect(agreesWithPrior('drs(...),A:[a(s3:y1,x1),a(s5:y2,x2)],P:[p(s3,s3),p(s5,s0)]', prior)).toBeFalse();
      expect(agreesWithPrior('drs(...),A:[a(s3:y1,x1),a(s5:y2,x1)],P:[p(s3,s0),p(s5,s0)]', prior)).toBeFalse();
    });

    it('marks an empty move\'s part', () => {
      expect(emptyMovePart('sentence-3')).toBe('sentence-3~empty');
      expect(isEmptyMovePart('sentence-3~empty')).toBeTrue();
      expect(isEmptyMovePart('sentence-3-s0')).toBeFalse();
    });
  });

  describe('synSemMappingOf', () => {
    const reading = (id: string, origin: string, mapping?: Record<string, string[]>) => ({
      id, synSemMapping: mapping,
      semanticAnalysis: { semId: id, syntacticOrigin: origin, semString: 'P', semType: 'lfgxdrt' },
    } as any);

    it('unions the mappings GSWB sends with its readings', () => {
      expect(synSemMappingOf([
        reading('r1', 'S0', { S0: ['r1'] }), reading('r2', 'S0', { S0: ['r2'] }), reading('r3', 'S1', { S1: ['r3'] }),
      ])).toEqual({ S0: ['r1', 'r2'], S1: ['r3'] });
    });

    it('does not make one up when GSWB sends none, or maps a reading from another syntax', () => {
      expect(() => synSemMappingOf([reading('r1', 'S0')])).toThrowError(/does not map reading r1/);
      expect(() => synSemMappingOf([reading('m', 'S0+S1', { 'S0+S2': ['m'] })])).toThrowError(/does not map reading m/);
    });
  });
});

/** The reasoning records chat and regression write after Vampire (clean-up D3). */
describe('reasoning records', () => {
  const checks = { info_pos_check: { tptp: 'a' }, info_neg_check: { tptp: 'b' }, cons_pos_check: { tptp: 'c' }, cons_neg_check: { tptp: 'd' } } as any;
  const bundle = (mappingId: string) => ({ pairId: 'p', mappingId, ruleBranchIndex: 1, checks, contextTptp: '',
    assignmentId: reasoningAssignmentId({ updateId: 'ru-S0=>S1', premiseSemanticIds: ['S0-s0'], hypothesisSemanticIds: ['S1-s0'],
      ruleBranchIndex: 1, anaphoraBranchId: mappingId }) }) as any;
  const sentence = (id: string) => ({
    id, text: id, syntax: [{ synId: `${id}-syn`, structure: {} }],
    semantics: [{ syntacticOrigin: `${id}-syn`, semId: `${id}-s0`, semString: 'P', semType: 'lfgxdrt' }],
    synSemMapping: { [`${id}-syn`]: [`${id}-s0`] },
  });
  const document = (): any => ({
    ...createRegressionAnalysisDocument('doc'),
    sentences: [sentence('S0'), sentence('S1')],
    sequences: [{ id: 'S0+S1', text: '', sentenceIds: ['S0', 'S1'], syntax: [{ synId: 'seq-syn', structure: {} }],
      semantics: [{ syntacticOrigin: 'seq-syn', semId: 'sem-a', semString: 'P', semType: 'lfgxdrt' }], synSemMapping: { 'seq-syn': ['sem-a'] } }],
    elements: [{ kind: 'sentence', id: 'S0' }, { kind: 'sentence', id: 'S1' }, { kind: 'sequence', id: 'S0+S1' }],
    discourseUpdates: [{ id: 'du-S0+S1', sourceElementId: 'S0+S1', sourceElementKind: 'sequence', semDiscourseMapping: { 'sem-a': ['pcdrs-a'] },
      discourse: [{ id: 'pcdrs-a', semanticOrigin: 'sem-a', drsString: 'drs', ruleBranch: 1, collapsed: true, anaphoraMapping: { relations: [] } }] }],
  });
  const assignment = (doc: any, mappingId: string, consistent: boolean) => reasoningAssignmentOf(doc, bundle(mappingId), {
    premiseSemanticIds: ['S0-s0'], hypothesisSemanticIds: ['S1-s0'], discourseUpdateId: 'du-S0+S1',
    verdict: { consistent, informative: true, relevant: true } as any, computedAt: 'T',
  });
  const update = (doc: any, consistent = true): any => ({
    id: 'ru-S0=>S1', premiseElementIds: ['S0'], hypothesisElementIds: ['S1'], sourceElementId: 'S0+S1', sourceElementKind: 'sequence',
    logicType: 'fof', assignments: [assignment(doc, 'pcdrs-a', consistent)],
  });

  it('points an assignment at its discourse reading only when the document holds it', () => {
    const doc = document();
    expect(assignment(doc, 'pcdrs-a', true).discourseId).toBe('pcdrs-a');
    const unstored = assignment(doc, 'pcdrs-gone', true);
    expect(unstored.discourseUpdateId).toBeUndefined();
    expect(unstored.discourseId).toBeUndefined();
    expect(reasoningAssignmentOf(undefined, bundle('pcdrs-a'), { premiseSemanticIds: [], hypothesisSemanticIds: [], discourseUpdateId: 'du-S0+S1', computedAt: 'T' }).discourseId).toBeUndefined();
  });

  it('appends a record once and never rewrites it (chat: the records are the history)', () => {
    const doc = document();
    const first = writeReasoningUpdate(doc, update(doc), 'append', '2026-12-10T10:00:00Z');
    expect(first.status).toBe('written');
    doc.reasoningUpdates = (first as any).reasoningUpdates;
    expect(doc.reasoningUpdates[0].createdAt).toBe('2026-12-10T10:00:00Z');
    expect(doc.reasoningUpdates[0].verdict).toBeDefined();

    const again = writeReasoningUpdate(doc, update(doc, false), 'append', '2026-12-10T11:00:00Z');
    expect(again.status).toBe('refused');
    expect(doc.reasoningUpdates.length).toBe(1);
  });

  it("lets a run rewrite its own record in place, and replaces an earlier run's", () => {
    const doc = document();
    doc.reasoningUpdates = [{ ...update(doc), id: 'ru-other' }];
    doc.reasoningUpdates = (writeReasoningUpdate(doc, update(doc), 'replace', '2026-12-10T10:00:00Z', '2026-12-10T09:59:00Z') as any).reasoningUpdates;

    expect(writeReasoningUpdate(doc, update(doc), 'replace', '2026-12-10T10:01:00Z', '2026-12-10T09:59:00Z').status).toBe('unchanged');

    const polled = writeReasoningUpdate(doc, update(doc, false), 'replace', '2026-12-10T10:02:00Z', '2026-12-10T09:59:00Z') as any;
    expect(polled.reasoningUpdates.map((record: any) => record.id)).toEqual(['ru-other', 'ru-S0=>S1']);
    expect(polled.reasoningUpdates[1].createdAt).toBe('2026-12-10T10:00:00Z');
    expect(polled.reasoningUpdates[1].updatedAt).toBe('2026-12-10T10:02:00Z');
    doc.reasoningUpdates = polled.reasoningUpdates;

    const rerun = writeReasoningUpdate(doc, update(doc, true), 'replace', '2026-12-10T12:00:00Z', '2026-12-10T11:59:00Z') as any;
    expect(rerun.reasoningUpdates[1].createdAt).toBe('2026-12-10T12:00:00Z');
  });

  it('refuses a record the document invariants reject, leaving the document as it was', () => {
    const doc = document();
    const broken = { ...update(doc), premiseElementIds: ['S9'] };
    expect(writeReasoningUpdate(doc, broken, 'replace', 'T').status).toBe('refused');
    expect(doc.reasoningUpdates ?? []).toEqual([]);
  });
});

