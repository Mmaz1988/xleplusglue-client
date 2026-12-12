import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { GrammarModule } from 'xle-grammar-explorer';
import { FileTreeModule } from '../utilities/file-tree/file-tree.module';

import { GrammarExplorerViewComponent } from './grammar-explorer-view.component';

/**
 * Loaded lazily (app-routing.module.ts): the explorer and CodeMirror 6 are a chunk of their
 * own, so the other views do not pay for them on start-up.
 */
@NgModule({
  declarations: [GrammarExplorerViewComponent],
  imports: [
    CommonModule,
    FormsModule,
    GrammarModule,
    FileTreeModule,
    RouterModule.forChild([{
      path: '', component: GrammarExplorerViewComponent,
      // Leaving the view would throw unsaved explorer edits away: ask first.
      canDeactivate: [(view: GrammarExplorerViewComponent) => view.confirmDiscard()],
    }]),
  ],
})
export class GrammarExplorerViewModule {}
