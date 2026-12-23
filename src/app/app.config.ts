import { provideHttpClient, withXhr } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';

import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    // AEMET serves its JSON as ISO-8859-15. XHR honours that charset, while Angular's default
    // fetch backend always decodes JSON as UTF-8, which would break the accents.
    provideHttpClient(withXhr()),
  ],
};
