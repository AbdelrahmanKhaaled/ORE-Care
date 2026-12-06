import type { Router } from 'express';

import type { PrismaClient } from '../../database/prisma.js';
import { CatalogController } from './catalog.controller.js';
import { CatalogRepository } from './catalog.repository.js';
import { createCatalogRoutes, createFlashDealsRoutes } from './catalog.routes.js';
import { CatalogService } from './catalog.service.js';

export interface CatalogModuleDependencies {
  database: PrismaClient;
}

export interface CatalogModule {
  router: Router;
  /** `/products` routes (flash deals). */
  productRouter: Router;
  service: CatalogService;
  repository: CatalogRepository;
  controller: CatalogController;
}

/**
 * Initializes and wires the Catalog Feature Module.
 */
export function createCatalogModule({ database }: CatalogModuleDependencies): CatalogModule {
  const repository = new CatalogRepository(database);
  const service = new CatalogService(repository);
  const controller = new CatalogController(service);
  const router = createCatalogRoutes(controller);

  return {
    router,
    productRouter: createFlashDealsRoutes(controller),
    service,
    repository,
    controller,
  };
}
