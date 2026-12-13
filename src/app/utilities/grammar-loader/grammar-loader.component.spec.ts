import { NO_ERRORS_SCHEMA } from '@angular/core';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { FormsModule } from '@angular/forms';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { GrammarLoaderComponent } from './grammar-loader.component';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

describe('GrammarLoaderComponent', () => {
  let component: GrammarLoaderComponent;
  let fixture: ComponentFixture<GrammarLoaderComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
    declarations: [GrammarLoaderComponent],
    // Shallow: the child components are not under test here.
    schemas: [NO_ERRORS_SCHEMA],
    imports: [FormsModule],
    providers: [provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting()]
});
    fixture = TestBed.createComponent(GrammarLoaderComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
