import { HttpClient, HttpHeaders } from '@angular/common/http';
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

export interface LauncherState {
  programs: LauncherProgram[];
  /** As saved, for the next start. */
  settings: LauncherSettings;
  /** What the running services were started with. */
  applied: LauncherSettings;
  choices: { logLevel: string[]; javaMemoryMb: [number, number] };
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

  quit(): Observable<unknown> {
    return this.http.post('/launcher/quit', null, this.options);
  }

  private get options(): { headers: HttpHeaders } {
    return { headers: new HttpHeaders({ 'X-Launcher-Token': this.token ?? '' }) };
  }
}
