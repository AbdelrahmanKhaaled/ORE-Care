import type { Request, Response } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { AccountDeletionService } from './account-deletion.service.js';
import { auditContextFromRequest } from '../audit/audit.context.js';
import type { CancelDeletionInput } from './account-deletion.validation.js';
import type { DeletionRequestOutcome } from './account-deletion.types.js';
import type { UsersService } from './users.service.js';
import type {
  AddressIdParamInput,
  CreateAddressInput,
  UpdateAddressInput,
  UpdateProfileInput,
} from './users.validation.js';

export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly accountDeletion?: AccountDeletionService,
  ) {}

  /**
   * Retrieves current authenticated user profile.
   * GET /api/users/me
   */
  getProfile = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw AppError.unauthorized('Authentication required');
    }

    const result = await this.usersService.getProfile(req.user.id);
    sendSuccess(res, result, 'User profile retrieved successfully', 200);
  };

  /**
   * Updates profile data for current authenticated user.
   * PATCH /api/users/me
   */
  updateProfile = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw AppError.unauthorized('Authentication required');
    }

    const body = getValidated<UpdateProfileInput>(req, 'body');
    const result = await this.usersService.updateProfile(req.user.id, body);
    sendSuccess(res, result, 'User profile updated successfully', 200);
  };

  /**
   * Deletes the current user's account (personal data removed, sessions and device tokens revoked).
   * DELETE /api/users/me (alias: DELETE /api/auth/me)
   */
  deleteAccount = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw AppError.unauthorized('Authentication required');
    }

    if (!this.accountDeletion) {
      const result = await this.usersService.deleteAccount(req.user.id);
      sendSuccess(res, result, 'Account deleted successfully', 200);
      return;
    }
    await this.respondToDeletionRequest(req, res);
  };

  /**
   * Requests deletion of the account: deleted at once when nothing is in flight, otherwise a request is recorded and
   * the account is kept until the blocking orders are finished.
   * POST /api/users/me/account-deletion
   */
  requestAccountDeletion = async (req: Request, res: Response): Promise<void> => {
    await this.respondToDeletionRequest(req, res);
  };

  /** GET /api/users/me/account-deletion */
  getAccountDeletion = async (req: Request, res: Response): Promise<void> => {
    const result = await this.deletion().getStatus(this.requireUserId(req), auditContextFromRequest(req));
    sendSuccess(res, result, 'Account deletion request retrieved successfully', 200);
  };

  /** POST /api/users/me/account-deletion/cancel */
  cancelAccountDeletion = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<CancelDeletionInput>(req, 'body');
    const result = await this.deletion().cancel(this.requireUserId(req), body.reason ?? null, auditContextFromRequest(req));
    sendSuccess(res, result, 'Account deletion request cancelled', 200);
  };

  private async respondToDeletionRequest(req: Request, res: Response): Promise<void> {
    const outcome: DeletionRequestOutcome = await this.deletion().requestDeletion(
      this.requireUserId(req),
      auditContextFromRequest(req),
    );
    if (outcome.deleted) {
      sendSuccess(res, { deleted: true, deletedAt: outcome.deletedAt }, 'Account deleted successfully', 200);
      return;
    }
    sendSuccess(
      res,
      { deleted: false, ...outcome.request },
      'Account deletion is pending: finish or wait for your active orders, then the request can be processed',
      202,
    );
  }

  private deletion(): AccountDeletionService {
    if (!this.accountDeletion) throw AppError.internal('Account deletion is not configured');
    return this.accountDeletion;
  }

  private requireUserId(req: Request): string {
    if (!req.user) throw AppError.unauthorized('Authentication required');
    return req.user.id;
  }

  /**
   * Lists the cities and deliverable areas an address can be created in.
   * GET /api/users/delivery-areas
   */
  getDeliveryAreas = async (_req: Request, res: Response): Promise<void> => {
    const result = await this.usersService.getDeliveryAreas();
    sendSuccess(res, result, 'Delivery areas retrieved successfully', 200);
  };

  /**
   * Retrieves all saved addresses for current authenticated user.
   * GET /api/users/addresses
   */
  getAddresses = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw AppError.unauthorized('Authentication required');
    }

    const result = await this.usersService.getAddresses(req.user.id);
    sendSuccess(res, result, 'Addresses retrieved successfully', 200);
  };

  /**
   * Creates a new shipping address for current authenticated user.
   * POST /api/users/addresses
   */
  createAddress = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw AppError.unauthorized('Authentication required');
    }

    const body = getValidated<CreateAddressInput>(req, 'body');
    const result = await this.usersService.createAddress(req.user.id, body);
    sendSuccess(res, result, 'Address created successfully', 201);
  };

  /**
   * Updates an existing address owned by current authenticated user.
   * PATCH /api/users/addresses/:id
   */
  updateAddress = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw AppError.unauthorized('Authentication required');
    }

    const params = getValidated<AddressIdParamInput>(req, 'params');
    const body = getValidated<UpdateAddressInput>(req, 'body');
    const result = await this.usersService.updateAddress(req.user.id, params.id, body);
    sendSuccess(res, result, 'Address updated successfully', 200);
  };

  /**
   * Deletes an address owned by current authenticated user.
   * DELETE /api/users/addresses/:id
   */
  deleteAddress = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw AppError.unauthorized('Authentication required');
    }

    const params = getValidated<AddressIdParamInput>(req, 'params');
    const result = await this.usersService.deleteAddress(req.user.id, params.id);
    sendSuccess(res, result, result.message, 200);
  };

  /**
   * Sets an address as the default address for current authenticated user.
   * PATCH /api/users/addresses/:id/default
   */
  setDefaultAddress = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw AppError.unauthorized('Authentication required');
    }

    const params = getValidated<AddressIdParamInput>(req, 'params');
    const result = await this.usersService.setDefaultAddress(req.user.id, params.id);
    sendSuccess(res, result, 'Default address set successfully', 200);
  };
}
