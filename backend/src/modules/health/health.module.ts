import type { Router } from 'express';

import { HealthController } from './health.controller.js';
import { HealthRepository } from './health.repository.js';
import { createHealthRoutes } from './health.routes.js';
import { HealthService } from './health.service.js';
import type { HealthModuleDependencies } from './health.types.js';

export interface HealthModule {
  router: Router;
  service: HealthService;
}

/** Composition root of the health module: repository -> service -> controller -> routes. */
export function createHealthModule({ database, options }: HealthModuleDependencies): HealthModule {
  const repository = new HealthRepository(database);
  const service = new HealthService(repository, options);
  const controller = new HealthController(service);

  return {
    router: createHealthRoutes(controller),
    service,
  };
}
