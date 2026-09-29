import { Router } from 'express';

import { validate } from '../../common/middlewares/validation.middleware.js';
import type { AuthController } from './auth.controller.js';
import {
  adminLoginSchema,
  refreshTokenSchema,
  requestOtpSchema,
  verifyOtpSchema,
} from './auth.validation.js';

export function createAuthRoutes(controller: AuthController): Router {
  const router = Router();

  /**
   * @openapi
   * /auth/request-otp:
   *   post:
   *     summary: Request verification OTP for customer authentication
   *     tags: [Auth]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [phone]
   *             properties:
   *               phone:
   *                 type: string
   *                 example: "01012345678"
   *               channel:
   *                 type: string
   *                 enum: [WHATSAPP, SMS]
   *                 default: WHATSAPP
   *     responses:
   *       200:
   *         description: OTP code generated and sent
   *       400:
   *         description: Invalid phone number format
   */
  router.post('/request-otp', validate({ body: requestOtpSchema }), controller.requestOtp);

  /**
   * @openapi
   * /auth/verify-otp:
   *   post:
   *     summary: Verify OTP code and authenticate customer (sign in or register)
   *     tags: [Auth]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [phone, otpCode]
   *             properties:
   *               phone:
   *                 type: string
   *                 example: "01012345678"
   *               otpCode:
   *                 type: string
   *                 example: "123456"
   *     responses:
   *       200:
   *         description: Existing customer signed in successfully
   *       201:
   *         description: New customer registered and signed in
   *       400:
   *         description: Invalid or expired OTP code
   */
  router.post('/verify-otp', validate({ body: verifyOtpSchema }), controller.verifyOtp);

  /**
   * @openapi
   * /auth/admin/login:
   *   post:
   *     summary: Administrator sign-in with email and password
   *     tags: [Auth]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [email, password]
   *             properties:
   *               email:
   *                 type: string
   *                 format: email
   *                 example: "admin@orecare.com"
   *               password:
   *                 type: string
   *                 example: "Admin@OreCare2026!"
   *     responses:
   *       200:
   *         description: Administrator authenticated successfully
   *       401:
   *         description: Invalid email or password
   *       403:
   *         description: Account is suspended
   */
  router.post('/admin/login', validate({ body: adminLoginSchema }), controller.adminLogin);

  /**
   * @openapi
   * /auth/refresh:
   *   post:
   *     summary: Refresh JWT access token with token rotation
   *     tags: [Auth]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [refreshToken]
   *             properties:
   *               refreshToken:
   *                 type: string
   *     responses:
   *       200:
   *         description: Tokens refreshed successfully
   *       401:
   *         description: Invalid, expired, or compromised refresh token
   */
  router.post('/refresh', validate({ body: refreshTokenSchema }), controller.refreshToken);

  /**
   * @openapi
   * /auth/logout:
   *   post:
   *     summary: Revoke active session and log out
   *     tags: [Auth]
   *     requestBody:
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               refreshToken:
   *                 type: string
   *     responses:
   *       200:
   *         description: Session revoked successfully
   */
  router.post('/logout', controller.logout);

  return router;
}
