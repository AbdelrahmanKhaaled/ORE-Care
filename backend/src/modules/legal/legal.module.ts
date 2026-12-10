import type { Router } from 'express';

import { loadLegalBundles } from './legal.content.js';
import { createLegalRoutes } from './legal.routes.js';
import { LegalService } from './legal.service.js';

export interface LegalModule {
  router: Router;
  service: LegalService;
}

/** Public, read-only policies shared by the website and the mobile app. Needs no database. */
export function createLegalModule(service: LegalService = new LegalService(loadLegalBundles())): LegalModule {
  return { router: createLegalRoutes(service), service };
}
