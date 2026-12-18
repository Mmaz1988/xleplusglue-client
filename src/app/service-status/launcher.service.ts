import { HttpClient, HttpHeaders, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { SERVICE_CONFIG } from '../service-addresses';

/** The settings the page offers (xleplusglue launcher/settings.py). */
export interface LauncherSettings {
  javaMemoryMb: number;
  logLevel: string;
  keepProofFiles: boolean;
}

export interface LauncherProgram {
  name: string;
  services: string[];
  state: 'waiting' | 'starting' | 'running' | 'failed';
  message: string | null;
}

/** An optional download, LM or Stanza (xleplusglue launcher/components.py). */
export interface LauncherComponent {
  name: string;
  /** `outdated`: installed for another version of XLE+Glue, and not running. */
  state: 'absent' | 'outdated' | 'downloading' | 'unpacking' | 'starting' | 'removing' | 'installed';
  /** Of the present step: bytes while downloading, files while unpacking. */
  done: number;
  total: number;
  /** Bytes that installing it would download now. */
  download: number;
  /** Bytes it takes on the disk. */
  size: number;
  error: string | null;
}

export interface LauncherState {
  programs: LauncherProgram[];
  /** Empty where none are offered for the system. */
  components: LauncherComponent[];
  /** As saved, for the next start. */
  settings: LauncherSettings;
  /** What the running services were started with. */
  applied: LauncherSettings;
  choices: { logLevel: string[]; javaMemoryMb: [number, number] };
  /** A back-up to be restored at the next start; the database this start replaced, if it did. */
  restore: { waiting: boolean; replaced: string | null };
  dataFolder: string;
  dataFolderBytes: number;
}

export interface LauncherLog {
  text: string;
  path: string;
  /** Whether only the end of the file is in `text`. */
  cut: boolean;
}

/** The launcher of an installation (xleplusglue launcher/api.py), which serves this page too. There is
 *  none under Docker or `ng serve`. */
@Injectable({ providedIn: 'root' })
export class LauncherService {
  private readonly http = inject(HttpClient);
  private readonly token = inject(SERVICE_CONFIG).launcherToken;
  readonly available = !!this.token;

  state(): Observable<LauncherState> {
    return this.http.get<LauncherState>('/launcher/state', this.options);
  }

  log(name: string): Observable<LauncherLog> {
    return this.http.get<LauncherLog>('/launcher/log', { ...this.options, params: { name } });
  }

  save(settings: LauncherSettings): Observable<LauncherState> {
    return this.http.put<LauncherState>('/launcher/settings', settings, this.options);
  }

  install(name: string): Observable<LauncherState> {
    return this.http.post<LauncherState>('/launcher/install', null, { ...this.options, params: { name } });
  }

  /** Cancels the installation that is going on. */
  cancelInstall(): Observable<LauncherState> {
    return this.http.post<LauncherState>('/launcher/cancel', null, this.options);
  }

  remove(name: string): Observable<LauncherState> {
    return this.http.post<LauncherState>('/launcher/remove', null, { ...this.options, params: { name } });
  }

  /** The database as a file, with the name the launcher gives it. */
  backup(): Observable<HttpResponse<Blob>> {
    return this.http.get('/launcher/backup', { ...this.options, observe: 'response', responseType: 'blob' });
  }

  /** A back-up, restored at the next start. */
  restore(file: Blob): Observable<LauncherState> {
    return this.http.put<LauncherState>('/launcher/restore', file, this.options);
  }

  forgetRestore(): Observable<LauncherState> {
    return this.http.post<LauncherState>('/launcher/forget-restore', null, this.options);
  }

  quit(): Observable<unknown> {
    return this.http.post('/launcher/quit', null, this.options);
  }

  private get options(): { headers: HttpHeaders } {
    return { headers: new HttpHeaders({ 'X-Launcher-Token': this.token ?? '' }) };
  }
}
