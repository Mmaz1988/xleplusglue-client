import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { DataService } from '../data.service';
import { FileTree, GrammarStoreWriteResult, LigerConfigTree, LigerFileNode, LigerRuleSet, LigerStoredGrammar } from '../models/models';

/** Where the workspace's files come from: the seam between the workspace and LiGER's REST
 *  endpoints. It mirrors the grammar explorer's GrammarSource {listFiles, readFile}, so an
 *  explorer-backed (CodeMirror 6) implementation can replace this one later. LiGER's side is
 *  read-only: a rule file is saved to the grammar store, and LiGER copies it from there. */
@Injectable({ providedIn: 'root' })
export class LigerFileSource {

  constructor(private dataService: DataService) {}

  /** /load_rules: the assembled text of each field. Also makes the rule set's lexica
   *  LiGER's active ones. */
  loadRuleSet(path: string): Observable<LigerRuleSet> {
    return this.dataService.loadRules({ grammar: path });
  }

  listConfig(path: string): Observable<LigerConfigTree> {
    return this.dataService.configTree({ grammar: path });
  }

  read(path: string): Observable<string> {
    return this.dataService.loadFile({ grammar: path }).pipe(map(response => response.grammar));
  }

  /** The store's current revision, copied by LiGER; `grammar` is `path` in that copy. */
  copyFromStore(store: string, path: string): Observable<LigerStoredGrammar> {
    return this.dataService.copyStoredFiles({ store, path, revision: null });
  }

  /** A store text file now, or at a revision of the store's history; null when it has none. */
  readStored(store: string, path: string, revision: number | null = null): Observable<{ text: string; sha256: string } | null> {
    return this.dataService.readGrammarStore(store, [path], revision).pipe(map(({ files }) => {
      const file = files?.[path];
      return file && 'text' in file ? { text: file.text, sha256: file.sha256 } : null;
    }));
  }

  writeStored(store: string, path: string, text: string, baseSha256: string | null): Observable<GrammarStoreWriteResult> {
    return this.dataService.writeGrammarStoreFile(store, path, text, baseSha256, 'liger-workspace');
  }

  listConfigsForGrammar(grammarPath: string): Observable<string[]> {
    return this.dataService.listConfigs({ grammar: grammarPath });
  }

  /** A directory's files and folders, for picking a config or rule file to open. */
  browse(directory: string): Observable<FileTree[]> {
    return this.dataService.getFileTree({ grammar: directory }).pipe(
      map(root => toFileTree(root?.children ?? [])));
  }
}

/** LiGER's file listing as the client's FileTree. The one place it is translated: the grammar,
 *  file and workspace loaders all browse through LigerFileSource. */
export function toFileTree(nodes: LigerFileNode[]): FileTree[] {
  return nodes.map(node => ({
    name: node.name,
    path: node.path,
    isDirectory: node.directory,
    children: toFileTree(node.children ?? []),
  }));
}
