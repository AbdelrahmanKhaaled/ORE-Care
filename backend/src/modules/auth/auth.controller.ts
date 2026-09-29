import type { Request, Response } from 'express';

import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { AuthService } from './auth.service.js';
import type {
  AdminLoginBody,
  RefreshTokenBody,
  RequestOtpBody,
  VerifyOtpBody,
} from './auth.validation.js';

export class AuthController {
  constructor(private readonly authService: AuthService) {}

  /**
   * Request OTP code for customer registration / login.
   * POST /api/auth/request-otp
   */
  requestOtp = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<RequestOtpBody>(req, 'body');
    const result = await this.authService.requestOtp(body);
    sendSuccess(res, result, 'Verification code sent successfully', 200);
  };

  /**
   * Verify OTP code and authenticate customer.
   * POST /api/auth/verify-otp
   */
  verifyOtp = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<VerifyOtpBody>(req, 'body');
    const metadata = {
      ipAddress: req.ip || req.socket.remoteAddress,
      userAgent: req.headers['user-agent'],
    };

    const result = await this.authService.verifyOtp(body, metadata);
    const message = result.isNewUser ? 'Account registered successfully' : 'Signed in successfully';
    sendSuccess(res, result, message, result.isNewUser ? 201 : 200);
  };

  /**
   * Administrative login with email and password.
   * POST /api/auth/admin/login
   */
  adminLogin = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<AdminLoginBody>(req, 'body');
    const metadata = {
      ipAddress: req.ip || req.socket.remoteAddress,
      userAgent: req.headers['user-agent'],
    };

    const result = await this.authService.adminLogin(body, metadata);
    sendSuccess(res, result, 'Administrator authenticated successfully', 200);
  };

  /**
   * Rotate refresh token and issue new token pair.
   * POST /api/auth/refresh
   */
  refreshToken = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<RefreshTokenBody>(req, 'body');
    const metadata = {
      ipAddress: req.ip || req.socket.remoteAddress,
      userAgent: req.headers['user-agent'],
    };

    const tokens = await this.authService.refreshToken(body.refreshToken, metadata);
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
