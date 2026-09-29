import { z } from 'zod';

export const MIN_RATING = 1;
export const MAX_RATING = 5;
export const MAX_COMMENT_LENGTH = 2000;

const uuidField = (label: string) =>
  z
    .string({ message: `${label} is required` })
    .trim()
    .pipe(z.uuid({ message: `${label} must be a valid UUID` }));

const ratingField = z
  .number({ message: 'Rating must be a number' })
  .int('Rating must be a whole number')
  .min(MIN_RATING, `Rating must be between ${MIN_RATING} and ${MAX_RATING}`)
  .max(MAX_RATING, `Rating must be between ${MIN_RATING} and ${MAX_RATING}`);

const commentField = z
  .string({ message: 'Comment must be a string' })
  .trim()
  .min(3, 'Comment must be at least 3 characters')
  .max(MAX_COMMENT_LENGTH, `Comment cannot exceed ${MAX_COMMENT_LENGTH} characters`);

export const productIdParamSchema = z.object({
  productId: uuidField('Product ID'),
});

export type ProductIdParamInput = z.infer<typeof productIdParamSchema>;

export const reviewIdParamSchema = z.object({
  id: uuidField('Review ID'),
});

export type ReviewIdParamInput = z.infer<typeof reviewIdParamSchema>;

export const createReviewSchema = z.object({
  rating: ratingField,
  comment: commentField.optional(),
});

export type CreateReviewBodyInput = z.infer<typeof createReviewSchema>;

export const updateReviewSchema = z
  .object({
    rating: ratingField.optional(),
    comment: commentField.nullable().optional(),
  })
  .refine((data) => data.rating !== undefined || data.comment !== undefined, {
    message: 'At least one field (rating or comment) must be provided',
  });

export type UpdateReviewBodyInput = z.infer<typeof updateReviewSchema>;

const paginationFields = {
  page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1, 'Limit must be at least 1')
    .max(50, 'Limit cannot exceed 50')
    .default(10),
};

export const productReviewsQuerySchema = z.object({
  ...paginationFields,
  sort: z
    .enum(['newest', 'highest', 'lowest'], { message: 'Sort must be one of: newest, highest, lowest' })
    .default('newest'),
});

export type ProductReviewsQueryInput = z.infer<typeof productReviewsQuerySchema>;

export const ownReviewsQuerySchema = z.object(paginationFields);

export type OwnReviewsQueryInput = z.infer<typeof ownReviewsQuerySchema>;
