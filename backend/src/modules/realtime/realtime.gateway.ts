import type { Server as HttpServer } from 'node:http';

import { Server, type Socket } from 'socket.io';

import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import { type UserTokenPayload, verifyToken } from '../../common/utils/jwt.js';
import type { PrismaClient } from '../../database/prisma.js';

/** Server → client events. Payload shapes are part of the mobile/web contract. */
export const RealtimeEvent = {
  NOTIFICATION_NEW: 'notification:new',
  NOTIFICATION_UNREAD_COUNT: 'notification:unread-count',
  ORDER_STATUS: 'order:status',
} as const;

export type RealtimeEventName = (typeof RealtimeEvent)[keyof typeof RealtimeEvent];

export interface RealtimeGatewayOptions {
  prisma: PrismaClient;
  corsOrigins: string[];
}

interface SocketData {
  userId: string;
}

const userRoom = (userId: string) => `user:${userId}`;

/** The token may come from `auth.token` (socket.io clients) or an `Authorization: Bearer` header. */
function handshakeToken(socket: Socket): string | null {
  const fromAuth = (socket.handshake.auth as { token?: unknown } | undefined)?.token;
  if (typeof fromAuth === 'string' && fromAuth.trim()) return fromAuth.replace(/^Bearer\s+/i, '').trim();
  const header = socket.handshake.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) return header.slice(7).trim() || null;
  return null;
}

/**
 * Socket.IO gateway that pushes events to signed-in users. Each socket joins a private
 * `user:<id>` room after the same token checks as the HTTP auth middleware, so events
 * can only ever reach the user they belong to.
 */
export class RealtimeGateway {
  private io: Server | null = null;

  constructor(private readonly options: RealtimeGatewayOptions) {}

  attach(server: HttpServer): void {
    if (this.io) return;
    this.server = server;
    const { corsOrigins } = this.options;

    const io = new Server<Record<string, never>, Record<string, never>, Record<string, never>, SocketData>(server, {
      cors: { origin: corsOrigins.includes('*') ? true : corsOrigins, credentials: true },
    });

    io.use((socket, next) => {
      this.authenticate(socket)
        .then((userId) => {
          socket.data.userId = userId;
          next();
        })
        .catch((error: unknown) => {
          const message = error instanceof AppError ? error.message : 'Authentication failed';
          next(new Error(message));
        });
    });

    io.on('connection', (socket) => {
      void socket.join(userRoom(socket.data.userId));
    });

    this.io = io;
    logger.info('Realtime gateway (Socket.IO) attached');
  }

  /** Sends an event to every connected device of the user; a no-op before `attach()`. */
  emitToUser(userId: string, event: RealtimeEventName, payload: unknown): void {
    this.io?.to(userRoom(userId)).emit(event, payload);
  }

  private server: HttpServer | null = null;

  /** Disconnects every client and closes the HTTP server it is attached to. */
  async close(): Promise<void> {
    const io = this.io;
    const server = this.server;
    this.io = null;
    this.server = null;
    if (io) {
      await io.close();
    } else if (server?.listening) {
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    }
  }

  private async authenticate(socket: Socket): Promise<string> {
    const token = handshakeToken(socket);
    if (!token) throw AppError.unauthorized('Authentication token is required');

    const payload = verifyToken<UserTokenPayload>(token);
    if (payload.tokenType !== 'access') throw AppError.unauthorized('Invalid token type: an access token is required');
    if (!payload.userId) throw AppError.unauthorized('Invalid token: missing subject identity');

    const user = await this.options.prisma.user.findUnique({
      where: { id: payload.userId },
      select: { id: true, status: true, deletedAt: true },
    });
    if (!user || user.deletedAt !== null) throw AppError.unauthorized('User not found');
    if (user.status === 'SUSPENDED') throw AppError.forbidden('Your account has been suspended');
    return user.id;
  }
}
