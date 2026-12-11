import {
  changedSettingsRows,
  DISCOURSE_STEPS, INFERENCE_PHASES, PARSE_PHASES, RegressionRunReport, addToPhase, formatDuration, reportMarkdown, reportSummary,
  reportTables, startPhase, timingStats, totalDurationMs,
} from './run-report';
import { createRegressionTestingSession, regressionDocumentToSession, regressionSessionToDocument } from '../models/models';

describe('run report', () => {
  const report = (): RegressionRunReport => ({
    parse: {
      startedAt: '2026-10-01T10:00:00.000Z', finishedAt: '2026-10-01T10:01:00.000Z', durationMs: 60000,
      phases: [
        { name: PARSE_PHASES.parsing, startedAt: '2026-10-01T10:00:00.000Z', durationMs: 40000 },
        { name: PARSE_PHASES.composition, startedAt: '2026-10-01T10:00:40.000Z', durationMs: 20000 },
      ],
      parsing: timingStats({ S0: 1000, S1: 3000 }),
      composition: timingStats({ S0: 200, S1: 400 }),
      sentences: { total: 3, successful: 2, failedIds: ['S2'] },
      items: { total: 2, discourse: 1, stopped: ['n1: S2 "x" -- no semantics derived'] },
    },
    inference: {
      startedAt: '2026-10-01T10:30:00.000Z', finishedAt: '2026-10-01T10:32:00.000Z', durationMs: 120000,
      phases: [
        { name: INFERENCE_PHASES.preparation, startedAt: '2026-10-01T10:30:00.000Z', durationMs: 30000 },
        { name: INFERENCE_PHASES.vampire, startedAt: '2026-10-01T10:30:30.000Z', durationMs: 90000 },
      ],
      runKind: 'initial', itemsInRun: 2, selected: false,
      preparation: timingStats({ n0: 30000 }),
      vampire: timingStats({ n0: 90000 }),
      results: { total: 2, correct: 1, wrong: 0, notParsed: 1, noVerdict: 0 },
      proofs: 8,
    },
  });

  it('computes average, fastest and slowest, skipping missing times', () => {
    const stats = timingStats({ a: 100, b: 300, c: undefined, d: 200 })!;
    expect(stats.count).toBe(3);
    expect(stats.averageMs).toBe(200);
    expect(stats.fastest).toEqual({ id: 'a', ms: 100 });
    expect(stats.slowest).toEqual({ id: 'b', ms: 300 });
    expect(timingStats({})).toBeNull();
  });

  it('totals parse and inference only, not the time between them', () => {
    // 10:01 to 10:30 is waiting/disambiguating: in neither step.
    expect(totalDurationMs(report())).toBe(180000);
    expect(reportSummary(report())).toBe('Parse 1m00s · Inference 2m00s · Total 3m00s · 1/2 correct · 1 not parsed');
  });

  it('says a step runs while it runs', () => {
    const running = report();
    running.inference!.durationMs = null;
    running.inference!.finishedAt = null;
    expect(reportSummary(running)).toBe('Parse 1m00s · Inference…');
  });

  it('lists the analysis limit and the sentences it cut among the parse outcomes', () => {
    const cut = report();
    cut.parse!.analysisLimit = 100;
    cut.parse!.cutAtLimit = ['S1: kept 100 of 812 analyses (limit 100)'];

    const { outcomes } = reportTables(cut);

    expect(outcomes).toContain(['Analysis limit', '100']);
    expect(outcomes).toContain(['Cut at the limit', 'S1: kept 100 of 812 analyses (limit 100)']);
    expect(reportTables(report()).outcomes.map(([label]) => label)).not.toContain('Analysis limit');
  });

  it('names the grammar LiGER parsed with, and flags one that is not the session\'s', () => {
    const parsed = report();
    parsed.parse!.grammar = './grammars/demo/fracas/main.lfg.glue';
    parsed.parse!.sessionGrammar = 'grammars/demo/fracas/main.lfg.glue';
    expect(reportTables(parsed).outcomes).toContain(['Grammar', './grammars/demo/fracas/main.lfg.glue']);
    expect(reportTables(parsed).outcomes.map(([label]) => label)).not.toContain('Not the session\'s grammar');

    parsed.parse!.grammar = './grammars/dev/lfgxdrt/main.lfg.glue';
    expect(reportTables(parsed).outcomes)
      .toContain(['Not the session\'s grammar', 'grammars/demo/fracas/main.lfg.glue']);
    // Reports from before LiGER said which grammar it used have no row at all.
    expect(reportTables(report()).outcomes.map(([label]) => label)).not.toContain('Grammar');
  });

  it('matches a store grammar with the copy LiGER parsed, and flags another revision', () => {
    const parsed = report();
    parsed.parse!.sessionGrammar = 'store:grammars/dev/g.lfg.glue@r79';
    parsed.parse!.grammar = '/srv/liger/./grammar_store_cache/grammars/r79/dev/g.lfg.glue';
    const labels = () => reportTables(parsed).outcomes.map(([label]) => label);
    expect(reportTables(parsed).outcomes).toContain(['Grammar', 'dev/g.lfg.glue (store grammars, r79)']);
    expect(labels()).not.toContain('Not the session\'s grammar');

    parsed.parse!.grammar = './grammar_store_cache/grammars/r85/dev/g.lfg.glue';
    expect(reportTables(parsed).outcomes)
      .toContain(['Not the session\'s grammar', 'dev/g.lfg.glue (store grammars, r79)']);
  });

  it('keeps a session\'s analysis limit across saving and loading', () => {
    const session = { ...createRegressionTestingSession(), maxAnalyses: 7 };
    expect(regressionDocumentToSession(regressionSessionToDocument(session)).maxAnalyses).toBe(7);
    expect(regressionDocumentToSession(regressionSessionToDocument(createRegressionTestingSession())).maxAnalyses)
      .toBeUndefined();
  });

  it('tabulates steps, phases with their per-sentence and per-item extremes, and the outcomes', () => {
    const { timings, outcomes } = reportTables(report());
    expect(timings.map(row => [row.label, row.phase, row.duration])).toEqual([
      ['Parse', false, '1m00s'],
      [PARSE_PHASES.parsing, true, '40.0s'],
      [PARSE_PHASES.composition, true, '20.0s'],
      ['Inference', false, '2m00s'],
      [INFERENCE_PHASES.preparation, true, '30.0s'],
      [INFERENCE_PHASES.vampire, true, '1m30s'],
      ['Total (parse + inference)', false, '3m00s'],
    ]);
    const parsing = timings[1];
    expect([parsing.per, parsing.count, parsing.average, parsing.fastest, parsing.slowest])
      .toEqual(['sentence', '2', '2.00s', { duration: '1.00s', id: 'S0' }, { duration: '3.00s', id: 'S1' }]);
    expect(timings[0].fastest).toBeNull();
    expect(outcomes).toContain(['Sentences with a semantics', '2 / 3']);
    expect(outcomes).toContain(['Without a semantics', 'S2']);
    expect(outcomes).toContain(['Correct', '1 / 2']);
    expect(outcomes).toContain(['Not parsed', '1']);
    expect(outcomes).toContain(['Reasoning branches checked', '8']);
  });

  it('tabulates the discourse phase per item, and its steps under it', () => {
    const withDiscourses = report();
    withDiscourses.parse!.phases.push({ name: PARSE_PHASES.discourses, startedAt: '2026-10-01T10:00:50.000Z', durationMs: 900 });
    withDiscourses.parse!.discourses = timingStats({ n0: 400, n1: 500 });
    withDiscourses.parse!.discourseSteps = {
      merge: timingStats({ n0: 100, n1: 200 }), rules: timingStats({ n0: 50, n1: 60 }), pcdrs: null,
    };
    const { timings } = reportTables(withDiscourses);
    const rows = timings.map(row => [row.label, !!row.part, row.duration, row.per, row.count]);
    const at = rows.findIndex(row => row[0] === PARSE_PHASES.discourses);
    expect(rows.slice(at, at + 3)).toEqual([
      [PARSE_PHASES.discourses, false, '900ms', 'item', '2'],
      [DISCOURSE_STEPS.merge, true, '300ms', 'item', '2'],
      [DISCOURSE_STEPS.rules, true, '110ms', 'item', '2'],
    ]);
    expect(rows[at + 3][0]).toBe('Inference');
  });

  it('shows the last rerun beside the main report', () => {
    const withRerun: RegressionRunReport = { ...report(), rerun: { parse: null, inference: {
      ...report().inference!, durationMs: 5000, itemsInRun: 1, selected: true,
      results: { total: 2, correct: 2, wrong: 0, notParsed: 0, noVerdict: 0 },
    } } };
    expect(reportSummary(withRerun)).toBe('Parse 1m00s · Inference 2m00s · Total 3m00s · 1/2 correct · 1 not parsed'
      + ' · last rerun: Inference 5.00s · 2/2 correct');
    const markdown = reportMarkdown(withRerun, { sessionKey: 's', settings: [], items: [], confusion: null });
    expect(markdown).toContain('## Timings');
    expect(markdown).toContain('## Last rerun: timings');
    expect(markdown).toContain('## Last rerun: outcomes');
  });

  it('sums a phase over its calls and keeps its first start', () => {
    const phases: any[] = [];
    addToPhase(phases, 'GSWB', Date.parse('2026-10-01T10:00:05.000Z'), 300);
    addToPhase(phases, 'GSWB', Date.parse('2026-10-01T10:00:01.000Z'), 200);
    expect(phases.length).toBe(1);
    expect(phases[0].durationMs).toBe(500);
    expect(phases[0].startedAt).toBe('2026-10-01T10:00:01.000Z');
  });

  it('ends a phase once', () => {
    const phases: any[] = [];
    const end = startPhase(phases, 'x');
    expect(phases[0].durationMs).toBeNull();
    end();
    const first = phases[0].durationMs;
    end();
    expect(phases[0].durationMs).toBe(first);
  });

  it('formats durations', () => {
    expect(formatDuration(450)).toBe('450ms');
    expect(formatDuration(1234)).toBe('1.23s');
    expect(formatDuration(75000)).toBe('1m15s');
    expect(formatDuration(null)).toBe('–');
  });

  it('is saved with the session and restored on load', () => {
    const session = { ...createRegressionTestingSession(), report: report() };
    const restored = regressionDocumentToSession(JSON.parse(JSON.stringify(regressionSessionToDocument(session))));
    expect(restored.report).toEqual(report());
  });

  it('loads a session saved before reports existed with an empty one', () => {
    const document: any = regressionSessionToDocument(createRegressionTestingSession());
    delete document.analysis.report;
    expect(regressionDocumentToSession(document).report).toEqual({ parse: null, inference: null, rerun: null });
  });
  it('says how many items have no verdict, so a missing verdict does not read as a wrong one', () => {
    const r = report();
    r.inference!.results = { total: 26, correct: 25, wrong: 0, notParsed: 0, noVerdict: 1 };
    expect(reportSummary(r)).toBe('Parse 1m00s · Inference 2m00s · Total 3m00s · 25/26 correct · 1 no verdict');
  });

  it('renders the report, settings, confusion matrix and items as Markdown, escaping table cells', () => {
    const markdown = reportMarkdown(report(), {
      sessionKey: 'bank-1',
      settings: [['Grammar', 'g.lfg']],
      items: [{ id: 'n0', gold: 'Entailment', predicted: 'Neutral', status: 'wrong', reason: '',
        premises: ['A | B', 'C'], hypothesis: 'D' }],
      confusion: { labels: ['1', '0'], names: { '1': 'Entailment', '0': 'Neutral' }, counts: [[0, 1], [0, 0]] },
    }, new Date('2026-10-01T11:00:00.000Z'));

    expect(markdown).toContain('# Regression report: bank-1');
    expect(markdown).toContain('| Grammar | g.lfg |');
    expect(markdown).toContain('| Entailment | 0 | 1 |');
    expect(markdown).toContain('| n0 | Entailment | Neutral | wrong | A \\| B<br>C | D |  |');
    expect(markdown).toContain('## Timings');
    expect(markdown).toContain('| Correct | 1 / 2 |');
  });

  it('names the settings changed since the runs of a report, and nothing when they are as recorded', () => {
    const report: any = {
      parse: { gswbPreferences: { outputstyle: 5, prover: 0 } },
      inference: { vampirePreferences: { logic_type: 0, reading_selection: { criteria: ['surface'], filters: [], k: null } } },
      rerun: null,
    };
    const asRecorded = { gswb: { prover: 0, outputstyle: 5 },
      vampire: { logic_type: 0, reading_selection: { criteria: ['surface'], filters: [], k: null } } };
    expect(changedSettingsRows(report, asRecorded)).toEqual([]);

    const changed = { gswb: { prover: 1, outputstyle: 5 },
      vampire: { logic_type: 0, reading_selection: { criteria: ['surface', 'lm'], filters: [], k: null }, anaphora_rankers: ['recency'] } };
    expect(changedSettingsRows(report, changed)).toEqual([
      ['GSWB settings changed since this parse', 'prover'],
      ['Inference settings changed since this run', 'anaphora_rankers, reading_selection'],
    ]);
    // Reports from before runs recorded their settings: nothing to compare.
    expect(changedSettingsRows({ parse: {}, inference: {}, rerun: null } as any, changed)).toEqual([]);
  });
});
