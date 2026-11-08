import { Router, type RequestHandler } from 'express';
import multer from 'multer';

import { AppError } from '../../common/errors/AppError.js';
import type { PermissionGuard } from '../../common/middlewares/permission.middleware.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import type { UploadsController } from './uploads.controller.js';
import { MAX_IMAGE_BYTES } from './uploads.service.js';

/** Anyone who can create or edit a product, category, brand or banner may upload its images. */
const IMAGE_UPLOAD_CODES = [
  PermissionCode.PRODUCTS_CREATE,
  PermissionCode.PRODUCTS_UPDATE,
  PermissionCode.CATEGORIES_CREATE,
  PermissionCode.CATEGORIES_UPDATE,
  PermissionCode.BRANDS_CREATE,
  PermissionCode.BRANDS_UPDATE,
  PermissionCode.BANNERS_CREATE,
  PermissionCode.BANNERS_UPDATE,
] as const;

const singleImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0, parts: 1 },
}).single('file');

const fileIssue = (message: string) => AppError.validation([{ location: 'body', path: 'file', message }]);

/** Parses one `file` part and turns multer's limit errors into field errors. */
const imageUpload: RequestHandler = (req, res, next) => {
  singleImage(req, res, (error: unknown) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      return next(
        error.code === 'LIMIT_FILE_SIZE'
          ? fileIssue(`Image must be ${MAX_IMAGE_BYTES / (1024 * 1024)} MB or smaller`)
          : fileIssue('Send exactly one image in the "file" field'),
      );
    }
    next(error);
  });
};

export function createUploadsRoutes(controller: UploadsController, permit: PermissionGuard): Router {
  const router = Router();

  /**
   * @openapi
   * /admin/uploads/images:
   *   post:
   *     summary: Upload an image for a product, category or brand
   *     description: >
   *       Stores the image and returns its public URL to send as `imageUrl`, `logoUrl`, `bannerUrl`
   *       or a product `images[].url`. JPG, PNG, WebP, GIF or AVIF, up to 5 MB; the format is read from the file contents.
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         multipart/form-data:
   *           schema:
   *             type: object
   *             required: [file]
   *             properties:
   *               file:
   *                 type: string
   *                 format: binary
   *     responses:
   *       201:
   *         description: "Uploaded: { url, path, mimeType, size }"
   *       401:
   *         $ref: '#/components/responses/AdminUnauthorized'
   *       403:
   *         $ref: '#/components/responses/AdminForbidden'
   *       422:
   *         description: Missing file, unsupported format or file too large
   */
  router.post('/uploads/images', permit(IMAGE_UPLOAD_CODES), imageUpload, controller.uploadImage);

  return router;
}
