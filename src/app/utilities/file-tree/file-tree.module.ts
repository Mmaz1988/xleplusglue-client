import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatTreeModule } from '@angular/material/tree';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';

import { FileTreeComponent } from './file-tree.component';

/** The file tree, in a module of its own so lazily loaded views (the grammar explorer) can
 *  use the same tree as the rest of the app. */
@NgModule({
  declarations: [FileTreeComponent],
  imports: [CommonModule, MatTreeModule, MatIconModule, MatButtonModule],
  exports: [FileTreeComponent],
})
export class FileTreeModule {}
