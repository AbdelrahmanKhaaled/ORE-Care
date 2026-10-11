import type { Request, Response } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { UploadsService } from './uploads.service.js';

export class UploadsController {
  constructor(private readonly uploadsService: UploadsService) {}

  uploadImage = async (req: Request, res: Response): Promise<void> => {
    if (!req.file) {
      throw AppError.validation([{ location: 'body', path: 'file', message: 'Choose an image file to upload' }]);
    }
    const result = await this.uploadsService.saveImage(req.file, `${req.protocol}://${req.get('host')}`);
    sendSuccess(res, result, 'Image uploaded successfully', 201);
  };
}
