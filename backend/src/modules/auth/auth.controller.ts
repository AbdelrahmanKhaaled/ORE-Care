import type { Request, Response } from 'express';

import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { AuthService } from './auth.service.js';
import type { RequestMetadata } from './auth.types.js';
import type {
  AdminLoginBody,
  CustomerLoginBody,
  ForgotPasswordBody,
  RefreshTokenBody,
  RegisterRequestOtpBody,
  RegisterResendBody,
  RegisterVerifyBody,
  ResetPasswordBody,
} from './auth.validation.js';

function requestMetadata(req: Request): RequestMetadata {
  return {
    ipAddress: req.ip || req.socket.remoteAddress,
    userAgent: req.headers['user-agent'],
  };
}

export class AuthController {
  constructor(private readonly authService: AuthService) {}

  /**
   * Start customer sign-up: name, phone and password, then a WhatsApp code.
   * POST /api/auth/register/request-otp
   */
  registerRequestOtp = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<RegisterRequestOtpBody>(req, 'body');
    const result = await this.authService.registerRequestOtp(body, requestMetadata(req));
    sendSuccess(res, result, 'Verification code sent successfully', 200);
  };

  /**
   * Resend the sign-up code using the details from the pending sign-up.
   * POST /api/auth/register/resend-otp
   */
  registerResendOtp = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<RegisterResendBody>(req, 'body');
    const result = await this.authService.registerResendOtp(body, requestMetadata(req));
    sendSuccess(res, result, 'Verification code sent successfully', 200);
  };

  /**
   * Finish customer sign-up with the WhatsApp code.
   * POST /api/auth/register/verify
   */
  registerVerify = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<RegisterVerifyBody>(req, 'body');
    const result = await this.authService.registerVerify(body, requestMetadata(req));
    sendSuccess(res, result, 'Account registered successfully', 201);
  };

  /**
   * Customer sign-in with phone and password.
   * POST /api/auth/login
   */
  customerLogin = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<CustomerLoginBody>(req, 'body');
    const result = await this.authService.customerLogin(body, requestMetadata(req));
    sendSuccess(res, result, 'Signed in successfully', 200);
  };

  /**
   * Send a password reset code over WhatsApp.
   * POST /api/auth/password/forgot
   */
  forgotPassword = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<ForgotPasswordBody>(req, 'body');
    const result = await this.authService.forgotPassword(body, requestMetadata(req));
    sendSuccess(res, result, 'If this number is registered, a reset code has been sent', 200);
  };

  /**
   * Set a new password with the reset code.
   * POST /api/auth/password/reset
   */
  resetPassword = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<ResetPasswordBody>(req, 'body');
    const result = await this.authService.resetPassword(body, requestMetadata(req));
    sendSuccess(res, result, 'Password updated successfully', 200);
  };

  /**
   * Administrative login with email and password.
   * POST /api/auth/admin/login
   */
  adminLogin = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<AdminLoginBody>(req, 'body');
    const result = await this.authService.adminLogin(body, requestMetadata(req));
    sendSuccess(res, result, 'Administrator authenticated successfully', 200);
  };

  /**
   * Rotate refresh token and issue new token pair.
   * POST /api/auth/refresh
   */
  refreshToken = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<RefreshTokenBody>(req, 'body');
    const tokens = await this.authService.refreshToken(body.refreshToken, requestMetadata(req));
    sendSuccess(res, tokens, 'Token refreshed successfully', 200);
  };

  /**
   * Log out and revoke active refresh token session.
   * POST /api/auth/logout
   */
  logout = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as Partial<RefreshTokenBody>;
    await this.authService.logout(body?.refreshToken);
    sendSuccess(res, { loggedOut: true }, 'Logged out successfully', 200);
  };
}
