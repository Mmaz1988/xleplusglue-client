import { NgModule } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';

import { AppComponent } from './app.component';
import { GswbVisComponent } from './gswb-vis/gswb-vis.component';
import { EditorComponent } from './editor/editor.component';
import { ReactiveFormsModule } from '@angular/forms';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { LigerVisComponent } from './liger-vis/liger-vis.component';
import { GraphInspectorComponent } from './graph-inspector/graph-inspector.component';
import { GlueInterfaceComponent } from './glue-interface/glue-interface.component';
import { RuleListComponent } from './liger-vis/rule-list/rule-list.component';
import { RuleListElementComponent } from './liger-vis/rule-list-element/rule-list-element.component';
import { FormsModule } from '@angular/forms';
import { GraphVisComponent } from './liger-vis/liger-graph-vis/graph-vis.component';
import {CommonModule} from "@angular/common";
import { GswbGraphVisComponent } from './gswb-vis/gswb-graph-vis/gswb-graph-vis.component';
import { DerivationContainerComponent } from './gswb-vis/derivation-container/derivation-container.component';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { DialogComponent } from './utilities/dialog/dialog.component';
import { SubGraphDialogComponent } from './sub-graph-dialog/sub-graph-dialog.component';
import { SubGraphComponent } from './sub-graph/sub-graph.component';
import { NavigationComponent } from './navigation/navigation.component';
import { RegressionTestingInterfaceComponent } from './regression-testing-interface/regression-testing-interface.component';
import {AppRoutingModule} from "./app-routing.module";
import { AppliedRulesGraphComponent } from './regression-testing-interface/applied-rules-graph/applied-rules-graph.component';
import { HomeComponent } from './home/home.component';
import { ServiceStatusComponent } from './service-status/service-status.component';
import { QueryDemoComponent } from './home/query-demo/query-demo.component';
import { RegressionDashboardComponent } from './regression-dashboard/regression-dashboard.component';
import { ToggleDisplayComponent } from './utilities/toggle-display/toggle-display.component';
import { GswbSettingsComponent } from './gswb-vis/gswb-settings/gswb-settings.component';
import { GrammarLoaderComponent } from './utilities/grammar-loader/grammar-loader.component';
import { LigerConfigLoaderComponent } from './liger-workspace/liger-config-loader.component';
import { FileTreeModule } from './utilities/file-tree/file-tree.module';
import { LigerWorkspaceComponent } from './liger-workspace/liger-workspace.component';

import { MatTreeModule } from '@angular/material/tree';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { ChatInterfaceComponent } from './chat-interface/chat-interface.component';
import {MatTabsModule} from "@angular/material/tabs";
import { ChatComponent } from './chat-interface/chat/chat.component';
import { HistoryComponent } from './chat-interface/history/history.component';
import { TestResultComponent } from './regression-testing-interface/parse-result/test-result.component';
import { InferenceSettingsComponent } from './utilities/inference-settings/inference-settings.component';
import { GswbVisContainerComponent } from './center-container/gswb-vis-container/gswb-vis-container.component';
import { CenterContainerComponent } from './center-container/center-container/center-container.component';
import { LigerVisContainerComponent } from './center-container/liger-vis-container/liger-vis-container.component';
import { TestItemComponent } from './regression-testing-interface/test-item/test-item.component';
import { InferenceResultComponent } from './regression-testing-interface/inference-result/inference-result.component';
import { FileLoaderComponent } from './utilities/file-loader/file-loader.component';
import { SemVisComponent } from './sem-vis/sem-vis.component';
import { PillComponent } from './utilities/pill/pill.component';
import { AnalysisLimitComponent } from './utilities/analysis-limit/analysis-limit.component';
import { ProofFilesComponent } from './utilities/proof-files/proof-files.component';
import {HoverSidebarComponent} from "./utilities/hover-sidebar/hover-sidebar.component";
import {OverlayModule} from "@angular/cdk/overlay";
import { ScrollingModule } from '@angular/cdk/scrolling';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { AnaphoraRankerSettingsComponent } from './reasoning/anaphora-ranker-settings/anaphora-ranker-settings.component';
import { UsedReadingsSettingsComponent } from './reasoning/used-readings-settings/used-readings-settings.component';
import { SemvisDialogComponent } from './utilities/semvis-dialog/semvis-dialog.component';

import { GraphRepresentationsComponent } from './representation-view/graph-representations.component';
import { NdProofComponent } from './representation-view/nd-proof/nd-proof.component';

@NgModule({
  declarations: [
    AppComponent,
    GswbVisComponent,
    EditorComponent,
    LigerVisComponent,
    GraphInspectorComponent,
    GlueInterfaceComponent,
    RuleListComponent,
    RuleListElementComponent,
    GraphVisComponent,
    GswbGraphVisComponent,
    DerivationContainerComponent,
    DialogComponent,
    SubGraphDialogComponent,
    SubGraphComponent,
    NavigationComponent,
    RegressionTestingInterfaceComponent,
    RegressionDashboardComponent,
    AppliedRulesGraphComponent,
    HomeComponent,
    ServiceStatusComponent,
    QueryDemoComponent,
    ToggleDisplayComponent,
    GswbSettingsComponent,
    GrammarLoaderComponent,
    LigerConfigLoaderComponent,
    LigerWorkspaceComponent,
    ChatInterfaceComponent,
    ChatComponent,
    HistoryComponent,
    TestResultComponent,
    InferenceSettingsComponent,
    AnaphoraRankerSettingsComponent,
    UsedReadingsSettingsComponent,
    GswbVisContainerComponent,
    CenterContainerComponent,
    LigerVisContainerComponent,
    TestItemComponent,
    InferenceResultComponent,
    FileLoaderComponent,
    SemVisComponent,
    PillComponent,
    AnalysisLimitComponent,
    ProofFilesComponent,
    SemvisDialogComponent,
    HoverSidebarComponent
  ],
  imports: [
    BrowserModule,
    ReactiveFormsModule,
    FormsModule,
    CommonModule,
    AppRoutingModule,
    MatTreeModule,
    FileTreeModule,
    MatIconModule,
    MatButtonModule,
    MatTabsModule,
    BrowserAnimationsModule,
    OverlayModule,
    ScrollingModule,
    DragDropModule,
    NdProofComponent,
    GraphRepresentationsComponent],
  providers: [provideHttpClient(withInterceptorsFromDi())],
  bootstrap: [AppComponent],
})
export class AppModule { }
