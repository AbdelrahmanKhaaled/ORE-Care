import { z } from 'zod';

import { syntheticProfileSchema } from '../skin-routine/routine.validation.js';
import { recommendationConfigSchema, SECTIONS } from './recommendation-settings.js';

const slugField = (label: string) =>
  z
    .string({ message: `${label} must be a string` })
    .trim()
    .min(1, `${label} cannot be empty`)
    .max(120, `${label} cannot exceed 120 characters`)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, `${label} must be a valid slug`);

export const recommendationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1, 'Limit must be at least 1')
    .max(50, 'Limit cannot exceed 50')
    .default(20),
  category: slugField('Category').optional(),
  brand: slugField('Brand').optional(),
});

export type RecommendationsQueryInput = z.infer<typeof recommendationsQuerySchema>;

// ---- sections, events and feedback ----

const uuid = z.uuid({ message: 'Must be a valid ID' });

export const productIdParamSchema = z.object({ productId: uuid });
export const sectionParamSchema = z.object({ section: z.enum(SECTIONS, { message: 'Unknown section' }) });
export const sectionsQuerySchema = z.object({ limit: z.coerce.number().int().min(1, 'At least 1').max(20, 'At most 20').optional() });
export const sectionQuerySchema = sectionsQuerySchema.extend({ productId: uuid.optional() });

/** More than a busy page produces between two reports. */
export const MAX_EVENTS = 50;
const contextId = z.string().min(20).max(1000).regex(/^[A-Za-z0-9_-]+$/, 'Invalid context');
/**
 * What an app may report. Anything the server already knows (purchases, carts, wishlists, ratings) is not here, and there is
 * no field for a search term or anything about the customer's skin: strict objects refuse them.
 */
export const recommendationEventSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('PRODUCT_VIEW'),
    productId: uuid,
    /** SEARCH when the customer opened it from search results. The search itself is never sent. */
    source: z.enum(['SEARCH', 'OTHER']).default('OTHER'),
    /** For views reported later; the last 24 hours only. */
    occurredAt: z.iso.datetime({ offset: true, message: 'Must be a date and time' }).transform((value) => new Date(value)).optional(),
  }),
  z.strictObject({ type: z.literal('IMPRESSION'), contextId }),
  z.strictObject({ type: z.literal('CLICK'), contextId, productId: uuid }),
]);
export const recommendationEventsSchema = z.strictObject({
  events: z.array(recommendationEventSchema).min(1, 'Send at least one event').max(MAX_EVENTS, `At most ${MAX_EVENTS} events`),
});

// ---- administration ----

const unique = <T>(values: T[]) => new Set(values).size === values.length;
const idList = (max: number) => z.array(uuid).max(max).refine(unique, 'The same entry is listed twice').default([]);
/** A made-up customer. No real customer can be named here, so a preview never reads anyone's answers or activity. */
export const recommendationPreviewSchema = z.strictObject({
  /** Settings to try before saving them. */
  config: recommendationConfigSchema.optional(),
  /** A guest has neither answers nor history; whatever is sent with it is ignored. */
  viewer: z.enum(['CUSTOMER', 'GUEST']).default('CUSTOMER'),
  profile: syntheticProfileSchema.nullable().default(null),
  activity: z.strictObject({ viewed: idList(20), wishlisted: idList(20), purchased: idList(20), notInterested: idList(20) }).default({ viewed: [], wishlisted: [], purchased: [], notInterested: [] }),
});

export type ProductIdParam = z.infer<typeof productIdParamSchema>;
export type SectionParam = z.infer<typeof sectionParamSchema>;
export type SectionsQuery = z.infer<typeof sectionsQuerySchema>;
export type SectionQuery = z.infer<typeof sectionQuerySchema>;
export type RecommendationEventInput = z.infer<typeof recommendationEventSchema>;
export type RecommendationEventsInput = z.infer<typeof recommendationEventsSchema>;
export type RecommendationPreviewInput = z.infer<typeof recommendationPreviewSchema>;
