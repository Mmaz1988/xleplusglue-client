import { provideZoneChangeDetection } from '@angular/core';
import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';

import { AppModule } from './app/app.module';
import { SERVICE_CONFIG, loadServiceConfig } from './app/service-addresses';


loadServiceConfig()
  .then(config => platformBrowserDynamic().bootstrapModule(AppModule, {
    applicationProviders: [provideZoneChangeDetection(), { provide: SERVICE_CONFIG, useValue: config }],
  }))
  .catch(err => console.error(err));
