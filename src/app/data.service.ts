import { SERVICE_CONFIG, ServiceId } from './service-addresses';
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, concatMap, from, map, of, reduce, switchMap, throwError, timeout } from 'rxjs';

/** JSON bodies from this size on are sent gzipped (Content-Encoding: gzip), which the Redis
 *  API and Vampire decompress (xleplusglue Redis/http_compression.py). A stress-test item's
 *  document is 92 MB of JSON and ~1.7 MB gzipped; transfers that size preceded Docker
 *  Desktop's VM network stalls. Responses come back gzipped by the same services, and the
 *  browser decodes them by itself. */
export const GZIP_REQUEST_MIN_LENGTH = 64 * 1024;

/** A JSON body as sent: gzipped from GZIP_REQUEST_MIN_LENGTH on (where the browser can),
 *  else the JSON text. `payload` may already be serialized. */
export function jsonRequestBody(payload: unknown): Observable<{ body: string | Blob; headers: Record<string, string> }> {
  const json = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (json.length < GZIP_REQUEST_MIN_LENGTH || typeof CompressionStream === 'undefined') {
    return of({ body: json, headers });
  }
  const gzipped = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
  return from(new Response(gzipped).blob()).pipe(
    map(body => ({ body, headers: { ...headers, 'Content-Encoding': 'gzip' } })));
}
import {
  AnaphoraRanking,
  RegressionStoreCleanupReport,
  GswbRenderPcdrsRequest,
  LmRankAnaphoraRequest,
  GswbRequest,
  GswbMultipleRequest,
  LigerBatchParsingAnalysis,
  LigerRuleAnnotation
    ,
  LigerRuleSet,
  LigerConfigTree,
  GrammarStoreContent,
  GrammarStoreManifest,
  GrammarStoreSummary,
  GrammarStoreWriteResult,
  GrammarUploadRequest,
  GrammarUploadResult,
  LigerStoredGrammar,
  LigerStoredGrammarRequest,
  LigerLexicalEdges,
  LigerHealth, LigerLexicalEdgesRequest,
  ServiceHealth, XleCheck,
  LigerMergeResponse,
  LigerStructure,
  LigerStructureMergeRequest,
  LigerStructureUploadRequest,
  LigerStructureRuleRequest,
  LigerStructureQueryRequest,
  LigerStructureQueryResponse,
  LigerRuleAnnotationResponse,
  GrammarList,
  GrammarString,
  FileTree,
  PathString,
  vampireRequest,
  vampireResponse,
  GswbBatchOutput,
  GswbPcdrsOutput,
  GswbPcdrsRequest,
  GswbCollapseAnaphoraRequest,
  GswbCollapseAndTptpBatchRequest,
  GswbCollapseAndTptpBatchOutput,
  GswbSequenceMergeRequest,
  GswbSolution,
  GswbReasoningCheckAstsOutput,
  GswbReasoningCheckAstsRequest,
  LigerSolutionAnnotationResponse,
  LigerSequenceRequest,
  vampireMultipleRequest, vampireMultipleResponse,
  VampireSessionSummary,
  VampireProgress,
  RegressionSessionSummary,
  RegressionSessionDocument,
  XlePlusGlueDocument,
  LigerUdModelList
, LigerFileNode } from './models/models';
import { ParseNotSent, ParserRulesMismatch, parserRulesMismatch } from './syntax-source/parser-rules-match';
import { ShownGrammarService } from './syntax-source/shown-grammar.service';
import { SyntaxSourceService } from './syntax-source/syntax-source.service';
import { describeGrammar, formatStoreRef, grammarCandidates, grammarMains, storeRefOfCopy, udFolders } from './liger-workspace/grammar-store-ref';

@Injectable({
  providedIn: 'root'
})
export class DataService {
  private readonly defaultRedisSessionKey = 'last_session';

  /** Session/CRUD calls hit Redis through a thin proxy and should answer in
   *  milliseconds. Angular's HttpClient has no default timeout, and Docker's port proxy
   *  ACCEPTS the TCP connection even when the container behind it is down -- so a request
   *  to a dead service is not refused, it hangs forever. That is how one
   *  `saveRegressionSession` call held `saveOperationInProgress` true indefinitely and
   *  left the UI stuck "autosaving" with no visible cause (2026-08-21): `finalize` never
   *  ran, so the lock was never released and every later change queued behind a promise
   *  that would not settle.
   *
   *  Deliberately NOT applied to the long-running calls -- callVampire, batchVampire,
   *  gswbDeduce, ligerSequence and friends legitimately run for minutes, and capping them
   *  would turn slow work into failed work. */
  private readonly sessionRequestTimeoutMs = 20000;

  /** Loading a whole session or a completed run's results moves megabytes -- an 11 MB
   *  regression session is ordinary. Measured at ~1.7s once the proxy stopped
   *  deserializing it, so this is roughly 30x headroom rather than a guess; the point is
   *  that a large READ should not share a limit sized for a status poll. */
  private readonly largeReadTimeoutMs = 60000;

  private withSessionTimeout<T>(request: Observable<T>): Observable<T> {
    return request.pipe(timeout(this.sessionRequestTimeoutMs));
  }

  private withLargeReadTimeout<T>(request: Observable<T>): Observable<T> {
    return request.pipe(timeout(this.largeReadTimeoutMs));
  }

  /** From config.json (service-addresses.ts). Stanza's parses go through LiGER; only its health
   *  is asked directly. */
  readonly serviceAddresses = inject(SERVICE_CONFIG).addresses;
  private readonly vampirepage = this.serviceAddresses.vampire;
  private readonly redispage = this.serviceAddresses.storage;
  private readonly gswbpage = this.serviceAddresses.gswb;
  private readonly ligerpage = this.serviceAddresses.liger;
  private readonly lmpage = this.serviceAddresses.lm;

  constructor(private http: HttpClient, private syntaxSource: SyntaxSourceService,
              private shownGrammar: ShownGrammarService) { }

  /** A parse request with the session's parser: the UD model, or XLE with its analysis limit. */
  private withParser<T extends object>(request: T): T {
    return { ...request, parser: this.syntaxSource.parserSelection() };
  }

  /** Posts a parse request, unless its rules are the other parser's: then nothing is sent. */
  private parse<T>(path: string, request: { ruleString?: string | null }): Observable<T> {
    const mismatch = parserRulesMismatch(request.ruleString, this.syntaxSource.isUd);
    return mismatch
      ? throwError(() => new ParserRulesMismatch(mismatch))
      : this.withShownGrammar(() => this.http.post<T>(`${this.ligerpage}/${path}`, this.withParser(request)));
  }

  /** Before an XLE parse: LiGER has the grammar this view shows, or it is loaded again. Another
   *  tab or a script may have loaded a different one, or LiGER may have none after a restart. */
  private withShownGrammar<T>(parse: () => Observable<T>): Observable<T> {
    const shown = this.shownGrammar.current;
    if (this.syntaxSource.isUd || !shown) {
      return parse();
    }
    const name = formatStoreRef(shown);
    return this.ligerHealth().pipe(
      catchError(() => of(null)),  // a LiGER that is down is reported by the parse itself
      switchMap(health => {
        const loaded = storeRefOfCopy(health?.grammar);
        if (!health || health.grammar === undefined || (loaded && formatStoreRef(loaded) === name)) {
          return of(null);
        }
        console.info(`LiGER had ${describeGrammar(health.grammar) || 'no grammar'} loaded; loading ${name} again.`);
        return this.useStoredGrammar(shown).pipe(catchError(error => throwError(() => new ParseNotSent(
          `Not parsed: LiGER has ${health.grammar ? `another grammar loaded (${describeGrammar(health.grammar)})` : 'no grammar loaded'}, `
          + `and ${describeGrammar(name)} could not be loaded again${error?.error?.error ? `: ${error.error.error}` : '.'}`))));
      }),
      switchMap(() => parse()));
  }

  /** Multistage extraction reads XLE's own output: there is none for a UD parse. */
  private xleOnly<T>(feature: string, call: () => Observable<T>): Observable<T> {
    return this.syntaxSource.isUd
      ? throwError(() => new Error(`${feature} needs XLE; this session parses with UD.`))
      : call();
  }

  //gswb models

  gswbDeduce(gswbRequest): Observable<any> {
    return this.http.post<GswbRequest>(`${this.gswbpage}/deduce`, gswbRequest);
  }

  gswbBatchDeduce(gswbBatchRequest): Observable<any> {
    return this.http.post<GswbMultipleRequest>(`${this.gswbpage}/gswb_batch_proof`,gswbBatchRequest);
  }

  gswbGeneratePcdrs(request: GswbPcdrsRequest): Observable<GswbPcdrsOutput> {
    return this.http.post<GswbPcdrsOutput>(`${this.gswbpage}/generate_pcdrs`, request);
  }

  lmRankAnaphora(request: LmRankAnaphoraRequest): Observable<AnaphoraRanking> {
    return this.http.post<AnaphoraRanking>(`${this.lmpage}/rank_anaphora`, request);
  }

  gswbRenderPcdrs(request: GswbRenderPcdrsRequest): Observable<GswbPcdrsOutput> {
    return this.http.post<GswbPcdrsOutput>(`${this.gswbpage}/render_pcdrs`, request);
  }

    gswbCollapseAnaphora(request: GswbCollapseAnaphoraRequest): Observable<GswbSolution> {
    return this.http.post<GswbSolution>(`${this.gswbpage}/collapse_anaphora`, request);
  }

  gswbMergeSequenceSemantics(request: GswbSequenceMergeRequest): Observable<GswbSolution> {
    return this.http.post<GswbSolution>(`${this.gswbpage}/merge_sequence_semantics`, request);
  }

  gswbCollapseAndTptpBatch(request: GswbCollapseAndTptpBatchRequest): Observable<GswbCollapseAndTptpBatchOutput> {
    return this.http.post<GswbCollapseAndTptpBatchOutput>(`${this.gswbpage}/collapse_and_tptp_batch`, request);
  }

  gswbReasoningCheckAsts(request: GswbReasoningCheckAstsRequest): Observable<GswbReasoningCheckAstsOutput> {
    return this.http.post<GswbReasoningCheckAstsOutput>(`${this.gswbpage}/reasoning_check_asts`, request);
  }

  getLastGswbSession(sessionKey: string = this.defaultRedisSessionKey): Observable<GswbBatchOutput> {
    return this.http.get<GswbBatchOutput>(`${this.gswbpage}/gswb_batch_session/${sessionKey}`);
  }

  resetLastGswbSession(sessionKey: string = this.defaultRedisSessionKey): Observable<any> {
    return this.http.delete(`${this.gswbpage}/gswb_batch_session/${sessionKey}`);
  }

  //Liger models

  //Currently used for parse and rewrite
  ligerAnnotate(ligerRequest): Observable<LigerSolutionAnnotationResponse> {
    return this.parse<LigerSolutionAnnotationResponse>('apply_rules_xle', ligerRequest);
  }

  //currently used for multistage
  ligerMulti(ligerRequest): Observable<LigerSolutionAnnotationResponse> {
    return this.xleOnly('Multistage parsing', () => this.withShownGrammar(() =>
      this.http.post<LigerSolutionAnnotationResponse>(`${this.ligerpage}/parse_xle`, ligerRequest)));
  }

  ligerSequence(request: LigerSequenceRequest): Observable<LigerSolutionAnnotationResponse> {
    return this.parse<LigerSolutionAnnotationResponse>('apply_rules_xle_sequence', request);
  }

  ligerRenderStructure(uploadRequest: LigerStructureUploadRequest): Observable<LigerRuleAnnotation> {
    return this.http.post<LigerRuleAnnotation>(`${this.ligerpage}/render_graph`, uploadRequest);
  }

  ligerApplyRulesToStructure(ruleRequest: LigerStructureRuleRequest): Observable<LigerRuleAnnotationResponse> {
    return this.http.post<LigerRuleAnnotationResponse>(`${this.ligerpage}/apply_rules_uploaded_structure`, ruleRequest);
  }

  ligerQueryStructure(queryRequest: LigerStructureQueryRequest): Observable<LigerStructureQueryResponse> {
    return this.http.post<LigerStructureQueryResponse>(`${this.ligerpage}/query_uploaded_structure`, queryRequest);
  }

  ligerMergeStructure(mergeRequest: LigerStructureMergeRequest): Observable<LigerMergeResponse> {
    return this.http.post<LigerMergeResponse>(`${this.ligerpage}/merge_uploaded_structures`, mergeRequest);
  }

  ligerBatchAnnotate(ligerMultipleRequest): Observable<any> {
    return this.parse<LigerBatchParsingAnalysis>('apply_rules_to_batch', ligerMultipleRequest);
  }

  ligerBatchMultistage(ligerMultipleRequest): Observable<any> {
    return this.xleOnly('Multistage parsing', () => this.withShownGrammar(() =>
      this.http.post<LigerBatchParsingAnalysis>(`${this.ligerpage}/multistage_to_batch`, ligerMultipleRequest)));
  }

  //display and change grammars

  /*
  getGrammars(): Observable<GrammarList> {
    return this.http.get<GrammarList>(`${this.ligerpage}/list_grammars`);
  }
   */

  getFileTree(pathString): Observable<LigerFileNode> {
    return this.http.post<LigerFileNode>(`${this.ligerpage}/list_grammars1`, pathString);
  }


  changeGrammar(grammarString): Observable<any> {
    return this.http.post<GrammarString>(`${this.ligerpage}/change_grammar`, grammarString);
  }

  /** A LiGER config or a single rule file; also makes its lexica LiGER's active ones. */
  loadRules(path: { grammar: string }): Observable<LigerRuleSet> {
    return this.http.post<LigerRuleSet>(`${this.ligerpage}/load_rules`, path);
  }

  /** A file's text, for files that are not rules (testsuites, axioms). */
  loadFile(path: { grammar: string }): Observable<{ grammar: string }> {
    return this.http.post<{ grammar: string }>(`${this.ligerpage}/load_file`, path);
  }

  /** The files of a config or single rule file, per field; leaves LiGER's active lexica alone. */
  configTree(path: { grammar: string }): Observable<LigerConfigTree> {
    return this.http.post<LigerConfigTree>(`${this.ligerpage}/config_tree`, path);
  }

  /** The installed Stanza (UD) models; none, with the reason, when Stanza does not answer. */
  listUdModels(): Observable<LigerUdModelList> {
    return this.withSessionTimeout(this.http.get<LigerUdModelList>(`${this.ligerpage}/list_ud_models`));
  }

  /** The LiGER configs (*.liger.yaml) under a grammar's directory. */
  listConfigs(path: { grammar: string }): Observable<string[]> {
    return this.http.post<string[]>(`${this.ligerpage}/list_configs`, path);
  }

  /** Loads a grammar from a Redis grammar store: LiGER writes the revision to disk and
   *  changes to it. 410 when `revision` has left the store's history. */
  useStoredGrammar(request: LigerStoredGrammarRequest): Observable<LigerStoredGrammar> {
    return this.http.post<LigerStoredGrammar>(`${this.ligerpage}/use_stored_grammar`, request);
  }

  /** LiGER's copy of a store file or folder, without loading a grammar: a UD model's LiGER
   *  files, or a rule set after a save. Pins the revision as `useStoredGrammar` does. */
  copyStoredFiles(request: LigerStoredGrammarRequest): Observable<LigerStoredGrammar> {
    return this.http.post<LigerStoredGrammar>(`${this.ligerpage}/copy_stored_files`, request);
  }

  serviceHealth(service: ServiceId): Observable<ServiceHealth> {
    return this.http.get<ServiceHealth>(`${this.serviceAddresses[service]}/health`);
  }

  /** Starts XLE once, without a grammar, and says whether it runs. */
  checkXle(): Observable<XleCheck> {
    return this.http.post<XleCheck>(`${this.ligerpage}/check_xle`, null);
  }

  /** Whether LiGER is up and has an XLE to run. */
  ligerHealth(): Observable<LigerHealth> {
    return this.http.get<LigerHealth>(`${this.ligerpage}/health`);
  }

  /** XLE's lexical edges for a sentence, with a store grammar LiGER need not have loaded.
   *  Pins no revision and leaves LiGER's loaded grammar alone. */
  xleLexicalEdges(request: LigerLexicalEdgesRequest): Observable<LigerLexicalEdges> {
    return this.http.post<LigerLexicalEdges>(`${this.ligerpage}/xle_lexical_edges`, request);
  }

  // grammar store (Redis API; xleplusglue docs/plans/GRAMMAR_STORE_PLAN.md)

  grammarStores(): Observable<{ stores: GrammarStoreSummary[] }> {
    return this.http.get<{ stores: GrammarStoreSummary[] }>(`${this.redispage}/grammar_stores`);
  }

  grammarStoreManifest(store: string): Observable<GrammarStoreManifest> {
    return this.http.get<GrammarStoreManifest>(
      `${this.redispage}/grammar_store/${encodeURIComponent(store)}/manifest`);
  }

  /** `revision`: one of the store's history (410 when it left it); none: the store now. */
  readGrammarStore(store: string, paths: string[], revision: number | null = null): Observable<{ files: Record<string, GrammarStoreContent> }> {
    return jsonRequestBody(revision === null ? { paths } : { paths, revision }).pipe(switchMap(({ body, headers }) =>
      this.http.post<{ files: Record<string, GrammarStoreContent> }>(
        `${this.redispage}/grammar_store/${encodeURIComponent(store)}/read`, body, { headers })));
  }

  /** The store's grammars (main files with a CONFIG section), for the pickers: the manifest
   *  names the candidates, their text says which are grammars. */
  storeGrammars(store: string): Observable<{ revision: number; paths: string[]; udFolders?: string[] }> {
    return this.grammarStoreManifest(store).pipe(switchMap(manifest => {
      const candidates = grammarCandidates(manifest);
      const ud = udFolders(manifest);
      return candidates.length
        ? this.readGrammarStore(store, candidates).pipe(
            map(({ files }) => ({ revision: manifest.revision, paths: grammarMains(files ?? {}), udFolders: ud })))
        : of({ revision: manifest.revision, paths: [], udFolders: ud });
    }));
  }

  /** Conditional on `baseSha256` (null: the file must not exist yet); 409 otherwise. */
  writeGrammarStoreFile(store: string, path: string, text: string, baseSha256: string | null,
                        updatedBy = 'explorer'): Observable<GrammarStoreWriteResult> {
    return jsonRequestBody({ path, text, baseSha256, updatedBy }).pipe(switchMap(({ body, headers }) =>
      this.http.put<GrammarStoreWriteResult>(
        `${this.redispage}/grammar_store/${encodeURIComponent(store)}/file`, body, { headers })));
  }

  deleteGrammarStoreFile(store: string, path: string, baseSha256: string): Observable<{ path: string; revision: number }> {
    return this.http.post<{ path: string; revision: number }>(
      `${this.redispage}/grammar_store/${encodeURIComponent(store)}/delete`,
      { path, baseSha256, updatedBy: 'explorer' });
  }

  renameGrammarStoreFile(store: string, source: string, target: string, baseSha256: string): Observable<{ revision: number }> {
    return this.http.post<{ revision: number }>(
      `${this.redispage}/grammar_store/${encodeURIComponent(store)}/rename`,
      { source, target, baseSha256, updatedBy: 'explorer' });
  }

  /** Syncs a store folder to an uploaded local folder; with `dryRun` it only plans. */
  uploadGrammarFolder(store: string, request: GrammarUploadRequest): Observable<GrammarUploadResult> {
    return jsonRequestBody({ ...request, updatedBy: 'upload' }).pipe(switchMap(({ body, headers }) =>
      this.http.post<GrammarUploadResult>(
        `${this.redispage}/grammar_store/${encodeURIComponent(store)}/upload`, body, { headers })));
  }

  //calls to vampire
callVampire(vampireRequest: vampireRequest){
    return this.http.post<vampireResponse>(`${this.vampirepage}/vampire_request`,vampireRequest);
}

  callBatchVampire(vampireRequest: vampireMultipleRequest): Observable<any> {
    return this.http.post<{ status: string }>(`${this.vampirepage}/vampire_multiple_request`,vampireRequest);
  }

  getLastSession(sessionKey: string = this.defaultRedisSessionKey): Observable<vampireMultipleResponse> {
    return this.withLargeReadTimeout(this.http.get<vampireMultipleResponse>(`${this.vampirepage}/last_session/${sessionKey}`));
  }

  getLastSessionSummary(sessionKey: string = this.defaultRedisSessionKey): Observable<VampireSessionSummary> {
    return this.withSessionTimeout(this.http.get<VampireSessionSummary>(`${this.vampirepage}/last_session/${sessionKey}/summary`));
  }

  resetLastSession(sessionKey: string = this.defaultRedisSessionKey): Observable<any> {
    return this.withSessionTimeout(this.http.delete(`${this.vampirepage}/last_session/${sessionKey}`));
  }

  /** Cancels the session's active Vampire run -- only if it is `runId`, when given -- and
   *  kills its Vampire process. The run is gone once progress reports another `activeRunId`. */
  requestVampireCancel(sessionKey: string = this.defaultRedisSessionKey, runId: string | null = null): Observable<{
    cancelledRunId: string | null; activeRunId: string | null;
  }> {
    const query = runId ? `?run_id=${encodeURIComponent(runId)}` : '';
    return this.withSessionTimeout(this.http.post<{ cancelledRunId: string | null; activeRunId: string | null }>(
      `${this.vampirepage}/vampire_progress/${sessionKey}/cancel${query}`, {}));
  }

  getVampireProgress(sessionKey: string = this.defaultRedisSessionKey): Observable<VampireProgress> {
    return this.withSessionTimeout(this.http.get<VampireProgress>(`${this.vampirepage}/vampire_progress/${sessionKey}`));
  }

  /** Drops a finished run's progress record. The backend only clears it on cancel, so
   *  after a normal run it lingers describing a COMPLETED run -- and the first poll of
   *  the NEXT run reads it before the service has written its own "running" snapshot,
   *  showing a full bar for a second or two. Call this before submitting a run. */
  clearVampireProgress(sessionKey: string = this.defaultRedisSessionKey): Observable<any> {
    return this.withSessionTimeout(this.http.delete(`${this.vampirepage}/vampire_progress/${sessionKey}`));
  }

  listRegressionSessions(): Observable<RegressionSessionSummary[]> {
    return this.withSessionTimeout(this.http.get<RegressionSessionSummary[]>(`${this.vampirepage}/regression_sessions`));
  }

  /** A stored session, read as its skeleton and then document by document, one request after
   *  another: a bank's documents together pass Chrome's string limit (2^29 - 24 characters,
   *  ~537 MB; lilt-bank-auto is 619 MB), so one body could not be parsed at all, and the
   *  services building it ran out of memory. Each document is parsed on its own. */
  loadRegressionSession(sessionKey: string): Observable<RegressionSessionDocument> {
    const base = `${this.vampirepage}/regression_session/${encodeURIComponent(sessionKey)}`;
    return this.withLargeReadTimeout(
      this.http.get<{ session: RegressionSessionDocument; documentIds: string[] }>(`${base}/skeleton`),
    ).pipe(switchMap(({ session, documentIds }) => {
      if (!documentIds?.length) return of(session);
      return from(documentIds).pipe(
        concatMap(id => this.withLargeReadTimeout(
          this.http.get<any>(`${base}/document/${encodeURIComponent(id)}`)).pipe(map(document => [id, document] as const))),
        reduce((documents, [id, document]) => ({ ...documents, [id]: document }), {} as Record<string, any>),
        map(documents => {
          const analysis = (session as any).analysis ?? ((session as any).analysis = {});
          analysis.documents = documents;
          return session;
        }),
      );
    }));
  }

  /** `payload` may be a pre-serialized JSON string. Autosave already stringifies the
   *  snapshot to fingerprint it, and a multi-megabyte session is expensive enough that
   *  doing it a second time here is worth avoiding -- HttpClient sends a string body
   *  as-is once the content type says JSON. */
  saveRegressionSession(sessionKey: string, payload: RegressionSessionDocument | string): Observable<any> {
    return this.withLargeReadTimeout(jsonRequestBody(payload).pipe(switchMap(({ body, headers }) =>
      this.http.put(`${this.vampirepage}/regression_session/${sessionKey}`, body, { headers }))));
  }

  /** Replace only the named paths of a stored session.
   *
   *  `payload` is a pre-serialized `{"paths": {"<dotted.path>": value, ...}}`. Autosave
   *  during a run used to rewrite the whole 8-12 MB session every few seconds; the parse
   *  phase inside it (`lastAnnotations` alone is ~5 MB) is immutable once parsing is done,
   *  so re-sending it was most of the write volume. */
  patchRegressionSession(sessionKey: string, payload: string): Observable<any> {
    return this.withLargeReadTimeout(jsonRequestBody(payload).pipe(switchMap(({ body, headers }) =>
      this.http.patch(`${this.vampirepage}/regression_session/${sessionKey}/patch`, body, { headers }))));
  }

  /** Marks a regression session as open in this tab (renew every couple of minutes; it lapses
   *  after ten), so the store cleanup leaves it alone. */
  holdSessionLease(sessionKey: string, holderId: string): Observable<unknown> {
    return this.withSessionTimeout(this.http.post(this.sessionLeaseUrl(sessionKey, holderId), {}));
  }

  releaseSessionLease(sessionKey: string, holderId: string): Observable<unknown> {
    return this.withSessionTimeout(this.http.post(`${this.sessionLeaseUrl(sessionKey, holderId)}/release`, {}));
  }

  /** For a release sent while the page unloads, where HttpClient requests are cancelled. */
  sessionLeaseReleaseUrl(sessionKey: string, holderId: string): string {
    return `${this.sessionLeaseUrl(sessionKey, holderId)}/release`;
  }

  private sessionLeaseUrl(sessionKey: string, holderId: string): string {
    return `${this.redispage}/session_lease/${encodeURIComponent(sessionKey)}/${encodeURIComponent(holderId)}`;
  }

  /** Sweeps unnamed sessions no browser holds open and results/progress records left without a
   *  session (Redis/redis_store.py cleanup_regression_store). `keep`: sessions open here. */
  cleanupRegressionSessions(keep: string[], dryRun = false): Observable<RegressionStoreCleanupReport> {
    return this.withSessionTimeout(this.http.post<RegressionStoreCleanupReport>(
      `${this.vampirepage}/regression_sessions/cleanup`, { keep, dryRun }));
  }

  /** Deletes several banks in one call -- their sessions, results and progress records --
   *  so the store updates its index once instead of once per bank. */
  deleteRegressionSessions(sessionKeys: string[]): Observable<{ status: string; deleted: string[] }> {
    return this.withSessionTimeout(this.http.post<{ status: string; deleted: string[] }>(
      `${this.vampirepage}/regression_sessions/delete`, { sessionKeys }));
  }

  saveAnalysisDocument(sessionKey: string, document: XlePlusGlueDocument): Observable<{ status: string; document: XlePlusGlueDocument }> {
    return jsonRequestBody(document).pipe(switchMap(({ body, headers }) =>
      this.http.put<{ status: string; document: XlePlusGlueDocument }>(
        `${this.redispage}/analysis_document/${sessionKey}`, body, { headers })));
  }

  clearAnalysisDocument(sessionKey: string): Observable<any> {
    return this.withSessionTimeout(this.http.delete(`${this.redispage}/analysis_document/${sessionKey}`));
  }

  saveChatDocument(sessionKey: string, document: XlePlusGlueDocument): Observable<{ status: string; document: XlePlusGlueDocument }> {
    return jsonRequestBody(document).pipe(switchMap(({ body, headers }) =>
      this.http.put<{ status: string; document: XlePlusGlueDocument }>(
        `${this.redispage}/chat_document/${sessionKey}`, body, { headers })));
  }

  clearChatDocument(sessionKey: string): Observable<any> {
    return this.http.delete(`${this.redispage}/chat_document/${sessionKey}`);
  }




}
