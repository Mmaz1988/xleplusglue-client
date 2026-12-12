import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AppComponent } from './app.component';
import { LigerWorkspaceService } from './liger-workspace/liger-workspace.service';

describe('AppComponent', () => {
  const workspace = { hasEdits: false };

  beforeEach(() => TestBed.configureTestingModule({
    declarations: [AppComponent],
    providers: [{ provide: LigerWorkspaceService, useValue: workspace }],
    // Shallow: the navigation shell is not under test here.
    schemas: [NO_ERRORS_SCHEMA],
  }));

  afterEach(() => workspace.hasEdits = false);

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance).toBeTruthy();
  });

  // The handler is called directly: a real `beforeunload` on Karma's window would ask.
  it('asks before the tab closes only while the LiGER rule set has unsaved edits', () => {
    const app = TestBed.createComponent(AppComponent).componentInstance;
    const unload = () => {
      const event = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
      app.onBeforeUnload(event);
      return event.defaultPrevented;
    };

    expect(unload()).toBeFalse();
    workspace.hasEdits = true;
    expect(unload()).toBeTrue();
  });
});
