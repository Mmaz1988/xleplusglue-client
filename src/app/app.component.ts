import { Component, HostListener } from '@angular/core';
import { LigerWorkspaceService } from './liger-workspace/liger-workspace.service';

@Component({
    selector: 'app-root',
    templateUrl: './app.component.html',
    styleUrls: ['./app.component.css'],
    standalone: false
})
export class AppComponent {
  title = 'gswb-client';

  constructor(private ligerWorkspace: LigerWorkspaceService) {}

  /** Closing or reloading the tab loses in-memory LiGER rule set edits: the browser asks
   *  first (its own wording; no browser shows a page's message any more). Unsaved grammar
   *  explorer edits are asked about by the explorer itself. */
  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (!this.ligerWorkspace.hasEdits) return;
    event.preventDefault();
    event.returnValue = '';
  }
}
