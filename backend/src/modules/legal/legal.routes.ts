import { Router, type Request, type Response } from 'express';
import { z } from 'zod';

import { getValidated, validate } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { LegalService } from './legal.service.js';
import { LEGAL_LANGUAGES } from './legal.types.js';

const languageQuerySchema = z.object({
  language: z.enum(LEGAL_LANGUAGES, { message: `language must be one of: ${LEGAL_LANGUAGES.join(', ')}` }).default('ar'),
});
const slugParamSchema = z.object({ slug: z.string().trim().min(1).max(40) });

export function createLegalRoutes(service: LegalService): Router {
  const router = Router();
  const cache = (res: Response, language: string) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Content-Language', language);
  };

  /**
   * @openapi
   * /legal:
   *   get:
   *     summary: List the legal policies (public)
   *     description: >
   *       Policies are served from the draft document docs/legal/ORE_Care_Policies_KSA.docx and are marked
   *       DRAFT_PENDING_LEGAL_REVIEW. Only Arabic exists; language=en falls back to Arabic with explicit metadata.
   *     tags: [Legal]
   *     parameters:
   *       - { in: query, name: language, schema: { type: string, enum: [ar, en], default: ar } }
   *     responses:
   *       200: { description: Policy index }
   *       422: { description: Invalid language (validation error) }
   */
  router.get('/', validate({ query: languageQuerySchema }), (req: Request, res: Response) => {
    const { language } = getValidated<z.infer<typeof languageQuerySchema>>(req, 'query');
    const data = service.list(language);
    cache(res, data.policies[0]?.language ?? 'ar');
    sendSuccess(res, data, 'Legal policies retrieved');
  });

  /**
   * @openapi
   * /legal/{slug}:
   *   get:
   *     summary: One legal policy (public)
   *     description: >
   *       slug is one of privacy, terms, cookies, refund, cancellation, payment, shipping. `cookies` is the cookie
   *       section (2.8) of the privacy policy. Unresolved placeholders of the draft are listed in unresolvedPlaceholders.
   *     tags: [Legal]
   *     parameters:
   *       - { in: path, name: slug, required: true, schema: { type: string, enum: [privacy, terms, cookies, refund, cancellation, payment, shipping] } }
   *       - { in: query, name: language, schema: { type: string, enum: [ar, en], default: ar } }
   *     responses:
   *       200: { description: "{ slug, title, language, requestedLanguage, translationAvailable, version, lastUpdated, status, content, sections, unresolvedPlaceholders, source }" }
   *       422: { description: Invalid language (validation error) }
   *       404: { description: Unknown policy }
   */
  router.get('/:slug', validate({ params: slugParamSchema, query: languageQuerySchema }), (req: Request, res: Response) => {
    const { slug } = getValidated<z.infer<typeof slugParamSchema>>(req, 'params');
    const { language } = getValidated<z.infer<typeof languageQuerySchema>>(req, 'query');
    const data = service.get(slug, language);
    cache(res, data.language);
    sendSuccess(res, data, 'Legal policy retrieved');
  });

  return router;
}

