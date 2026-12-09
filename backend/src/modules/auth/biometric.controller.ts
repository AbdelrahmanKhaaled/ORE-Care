import type { Request, Response } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { RequestMetadata } from './auth.types.js';
import type { BiometricService } from './biometric.service.js';
import type {
  BiometricChallengeBody,
  BiometricDeviceParams,
  BiometricRegisterBody,
  BiometricVerifyBody,
} from './biometric.validation.js';

function requestMetadata(req: Request): RequestMetadata {
  return {
    ipAddress: req.ip || req.socket.remoteAddress,
    userAgent: req.headers['user-agent'],
  };
}

function requireUser(req: Request) {
  if (!req.user) throw AppError.unauthorized('Authentication required');
  return req.user;
}

export class BiometricController {
  constructor(private readonly biometricService: BiometricService) {}

  /** POST /auth/biometric/register (authenticated) */
  register = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<BiometricRegisterBody>(req, 'body');
    const { credential, created } = await this.biometricService.register(requireUser(req), body);
    sendSuccess(res, credential, 'Biometric sign-in enabled for this device', created ? 201 : 200);
  };

  /** POST /auth/biometric/challenge (public: starts a sign-in) */
  challenge = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<BiometricChallengeBody>(req, 'body');
    const result = await this.biometricService.createChallenge(body, requestMetadata(req));
    sendSuccess(res, result, 'Biometric challenge created', 200);
  };

  /** POST /auth/biometric/verify (public: completes a sign-in) */
  verify = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<BiometricVerifyBody>(req, 'body');
    const result = await this.biometricService.verify(body, requestMetadata(req));
    sendSuccess(res, result, 'Signed in successfully', 200);
  };

  /** DELETE /auth/biometric/:deviceId (authenticated) */
  revoke = async (req: Request, res: Response): Promise<void> => {
    const { deviceId } = getValidated<BiometricDeviceParams>(req, 'params');
    const result = await this.biometricService.revoke(requireUser(req), deviceId);
    sendSuccess(res, result, 'Biometric sign-in disabled for this device', 200);
  };
}
