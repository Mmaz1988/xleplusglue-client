import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import {GlueInterfaceComponent} from "./glue-interface/glue-interface.component";
import { ChatInterfaceComponent } from './chat-interface/chat-interface.component';
import {
  RegressionTestingInterfaceComponent
} from "./regression-testing-interface/regression-testing-interface.component";
import {NavigationComponent} from "./navigation/navigation.component";
import {HomeComponent} from "./home/home.component";
import {GswbVisComponent} from "./gswb-vis/gswb-vis.component";
import {GswbVisContainerComponent} from "./center-container/gswb-vis-container/gswb-vis-container.component";
import {LigerVisContainerComponent} from "./center-container/liger-vis-container/liger-vis-container.component";
import {RegressionDashboardComponent} from "./regression-dashboard/regression-dashboard.component";
import {ServiceStatusComponent} from "./service-status/service-status.component";
import {GraphInspectorComponent} from "./graph-inspector/graph-inspector.component";


const routes: Routes = [
  { path: '', redirectTo: 'home', pathMatch: 'full' },
  { path: 'demo', component: GlueInterfaceComponent },
  { path: 'regression-dashboard', component: RegressionDashboardComponent },
  { path: 'regression', component: RegressionTestingInterfaceComponent },
  {path: 'chat', component: ChatInterfaceComponent },
  {path: 'home', component: HomeComponent },
  {path: 'status', component: ServiceStatusComponent },
  {path: 'glue', component: GswbVisContainerComponent},
  {path: 'liger', component: LigerVisContainerComponent},
  {path: 'graph-inspector', component: GraphInspectorComponent},
  {path: 'grammar-explorer',
   loadChildren: () => import('./grammar-explorer-view/grammar-explorer-view.module').then(m => m.GrammarExplorerViewModule)}
  // Add more routes as needed
];

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})
export class AppRoutingModule { }
