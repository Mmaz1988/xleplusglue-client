/**
 * Uploading a local grammar folder into a grammar store (GRAMMAR_STORE_PLAN.md Stage 6).
 *
 * The folder is picked with `<input type="file" webkitdirectory>`, which every current
 * browser supports; it can only be read, so store edits come back as a zip file (grammar-folder.ts)
 * or, in a checkout, with tools/grammar_sync.py. The Redis API decides per
 * file what the upload does (which files are stored, text or binary, three-way against the
 * last upload); this side reads the folder, remembers that last upload, and guesses where
 * in the store the folder belongs.
 */

/** A picked folder: its name and its files, by path relative to it, as base64. */
export interface PickedFolder {
  name: string;
  files: Record<string, string>;
}

/** Folders a store never keeps, skipped before sending (the API ignores them anyway). */
function skipped(relative: string): boolean {
  return relative.split('/').some(part => part.startsWith('.') || part.endsWith('.fileindexdir'));
}

export function base64Of(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Reads a webkitdirectory pick: every file under the one folder picked. */
export async function readPickedFolder(files: ArrayLike<File>): Promise<PickedFolder> {
  const list = Array.from(files);
  const name = (list[0] as File & { webkitRelativePath?: string })?.webkitRelativePath?.split('/')[0] ?? '';
  const out: Record<string, string> = {};
  for (const file of list) {
    const relative = ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name)
      .split('/').slice(1).join('/');
    if (!relative || skipped(relative)) continue;
    out[relative] = base64Of(await file.arrayBuffer());
  }
  return { name, files: out };
}

/** Where a folder named `name` goes: the store folder of that name if there is exactly
 *  one ("lfgxdrt_inference_grammar" -> "dev/lfgxdrt_inference_grammar"), else a new
 *  top-level folder of that name. `files`: the folder's, relative to it. `udModel`: the one the
 *  session parses with. '' where only the user can say. */
export function guessDestination(name: string, storePaths: string[], files: string[] = [], udModel = ''): string {
  if (isRulesFolder(files)) {
    // Its name ("liger") says nothing of whose rules they are; the same config in the store does.
    const configs = files.filter(path => CONFIG_AT_TOP.test(path));
    const known = new Set(storePaths.filter(path => configs.some(config => path.endsWith(`/${name}/${config}`)))
      .map(path => path.slice(0, path.lastIndexOf('/'))));
    if (known.size === 1) return [...known][0];
    return udModel ? `ud/${udModel}/liger` : '';
  }
  const folders = new Set<string>();
  for (const path of storePaths) {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) {
      if (parts[i - 1] === name) folders.add(parts.slice(0, i).join('/'));
    }
  }
  if (folders.size === 1) return [...folders][0];
  // LiGER rules without a grammar, in a folder named for a language: a UD model's, whose place is
  // ud/<model>.
  const isUdModel = /^[a-z]{2,3}(-[a-z]+)?$/i.test(name) && files.some(path => /^liger\/[^/]+\.liger\.ya?ml$/i.test(path))
    && !files.some(path => /\.lfg(\.glue)?$/.test(path));
  return isUdModel ? `ud/${name}` : name;
}

const CONFIG_AT_TOP = /^[^/]+\.liger\.ya?ml$/i;

/** Whether the folder is a grammar's or a UD model's liger/ folder by itself: a LiGER config at its
 *  top, and no grammar. */
export function isRulesFolder(files: string[]): boolean {
  return files.some(path => CONFIG_AT_TOP.test(path)) && !files.some(path => /\.lfg(\.glue)?$/.test(path));
}

/** A store folder as the API accepts it: relative, `/`-separated, no `.`/`..`; '' if not. */
export function normalizeFolder(folder: string): string {
  const spelled = folder.trim().replace(/\\/g, '/');
  const parts = spelled.split('/').filter(part => part !== '' && part !== '.');
  return parts.includes('..') || spelled.startsWith('/') ? '' : parts.join('/');
}

const BASE_KEY = 'xleplusglue.grammar-upload';

/** The folder's {path: sha256} as this browser last uploaded it, for the three-way check. */
export function uploadBase(store: string, folder: string): Record<string, string> | null {
  try {
    const all = JSON.parse(localStorage.getItem(BASE_KEY) ?? '{}') ?? {};
    return all[`${store}/${folder}`] ?? null;
  } catch {
    return null;
  }
}

export function rememberUploadBase(store: string, folder: string, base: Record<string, string>): void {
  try {
    const all = JSON.parse(localStorage.getItem(BASE_KEY) ?? '{}') ?? {};
    all[`${store}/${folder}`] = base;
    localStorage.setItem(BASE_KEY, JSON.stringify(all));
  } catch {
    // Private browsing: the next upload of this folder treats every difference as a conflict.
  }
}

/** Deleted files leave every remembered upload: uploading them again is then no conflict with
 *  their deletion. */
export function forgetUploaded(store: string, paths: string[]): void {
  try {
    const all = JSON.parse(localStorage.getItem(BASE_KEY) ?? '{}') ?? {};
    for (const key of Object.keys(all)) {
      if (!key.startsWith(`${store}/`)) continue;
      for (const path of paths) delete all[key][path];
      if (!Object.keys(all[key]).length) delete all[key];
    }
    localStorage.setItem(BASE_KEY, JSON.stringify(all));
  } catch {
    // Private browsing: nothing was remembered.
  }
}

/** A store folder as an upload would send it: its files relative to it, in base64. For a copy. */
export function storeFolderAsPicked(folder: string, files: Record<string, { text: string } | { base64: string }>): PickedFolder {
  const out: Record<string, string> = {};
  for (const [path, content] of Object.entries(files)) {
    if (!path.startsWith(`${folder}/`)) continue;
    out[path.slice(folder.length + 1)] = 'base64' in content ? content.base64
      : base64Of(new TextEncoder().encode(content.text).buffer as ArrayBuffer);
  }
  return { name: folder.slice(folder.lastIndexOf('/') + 1), files: out };
}

/** A name for a copy of `folder` that no live store file uses: folder-copy, folder-copy-2, ... */
export function copyName(folder: string, storePaths: string[]): string {
  const taken = (name: string) => storePaths.some(path => path.startsWith(`${name}/`));
  let name = `${folder}-copy`;
  for (let n = 2; taken(name); n++) name = `${folder}-copy-${n}`;
  return name;
}
