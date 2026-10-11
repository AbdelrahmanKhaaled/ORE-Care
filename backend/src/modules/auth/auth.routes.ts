import { Router } from 'express';

import { validate } from '../../common/middlewares/validation.middleware.js';
import type { AuthController } from './auth.controller.js';
import {
  adminLoginSchema,
  customerLoginSchema,
  forgotPasswordSchema,
  refreshTokenSchema,
  registerRequestOtpSchema,
  registerResendSchema,
  registerVerifySchema,
  resetPasswordSchema,
} from './auth.validation.js';

export function createAuthRoutes(controller: AuthController): Router {
  const router = Router();

  /**
   * @openapi
   * /auth/register/request-otp:
   *   post:
   *     summary: Start customer sign-up and send a WhatsApp verification code
   *     description: No account is created until the code is verified. Phone numbers must be Egyptian or GCC mobiles.
   *     tags: [Auth]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [fullName, phone, password, acceptTerms]
   *             properties:
   *               fullName:
   *                 type: string
   *                 example: "Sara Ahmed"
   *               phone:
   *                 type: string
   *                 example: "+966501234567"
   *               password:
   *                 type: string
   *                 description: 8-64 characters with at least one letter and one number
   *                 example: "Glow2026"
   *               acceptTerms:
   *                 type: boolean
   *                 enum: [true]
   *     responses:
   *       200:
   *         description: Verification code sent
   *       400:
   *         description: Unsupported phone number
   *       409:
   *         description: Phone number already registered
   *       422:
   *         description: Validation failed
   *       429:
   *         description: Too many code requests
   *       503:
   *         description: The code could not be delivered
   */
  router.post('/register/request-otp', validate({ body: registerRequestOtpSchema }), controller.registerRequestOtp);

  /**
   * @openapi
   * /auth/register/resend-otp:
   *   post:
   *     summary: Resend the sign-up code using the pending sign-up details
   *     description: Works for 30 minutes after the sign-up form was submitted, until the account is created.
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
   *                 example: "+966501234567"
   *     responses:
   *       200:
   *         description: A new verification code was sent
   *       400:
   *         description: No recent pending sign-up for this number
   *       409:
   *         description: Phone number already registered
   *       429:
   *         description: Too many code requests
   */
  router.post('/register/resend-otp', validate({ body: registerResendSchema }), controller.registerResendOtp);

  /**
   * @openapi
   * /auth/register/verify:
   *   post:
   *     summary: Verify the sign-up code, create the customer and sign in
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
   *                 example: "+966501234567"
   *               otpCode:
   *                 type: string
   *                 example: "123456"
   *     responses:
   *       201:
   *         description: Customer registered and signed in
   *       400:
   *         description: Invalid, expired or used code
   *       409:
   *         description: Phone number already registered
   */
  router.post('/register/verify', validate({ body: registerVerifySchema }), controller.registerVerify);

  /**
   * @openapi
   * /auth/login:
   *   post:
   *     summary: Customer sign-in with phone and password
   *     tags: [Auth]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [phone, password]
   *             properties:
   *               phone:
   *                 type: string
   *                 example: "+201012345678"
   *               password:
   *                 type: string
   *     responses:
   *       200:
   *         description: Signed in
   *       401:
   *         description: Incorrect phone number or password
   *       403:
   *         description: Account is suspended
   *       429:
   *         description: Too many sign-in attempts
   */
  router.post('/login', validate({ body: customerLoginSchema }), controller.customerLogin);

  /**
   * @openapi
   * /auth/password/forgot:
   *   post:
   *     summary: Send a password reset code over WhatsApp
   *     description: Responds the same way whether or not the number is registered.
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
   *                 example: "+201012345678"
   *     responses:
   *       200:
   *         description: Reset code sent if the number is registered
   *       429:
   *         description: Too many code requests
   */
  router.post('/password/forgot', validate({ body: forgotPasswordSchema }), controller.forgotPassword);

  /**
   * @openapi
   * /auth/password/reset:
   *   post:
   *     summary: Set a new password with the reset code and sign in
   *     description: Revokes every existing session for the account.
   *     tags: [Auth]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [phone, otpCode, password]
   *             properties:
   *               phone:
   *                 type: string
   *               otpCode:
   *                 type: string
   *               password:
   *                 type: string
   *     responses:
   *       200:
   *         description: Password updated and signed in
   *       400:
   *         description: Invalid, expired or used code
   */
  router.post('/password/reset', validate({ body: resetPasswordSchema }), controller.resetPassword);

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
