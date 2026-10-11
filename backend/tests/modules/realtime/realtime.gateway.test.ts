import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { generateAccessToken, generateRefreshToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import type { PrismaClient } from '@/database/prisma.js';
import type { NotificationResponse } from '@/modules/notifications/notifications.types.js';
import { SocketNotificationChannel } from '@/modules/realtime/notification-realtime.channel.js';
import { RealtimeEvent, RealtimeGateway } from '@/modules/realtime/realtime.gateway.js';

interface UserRow {
  id: string;
  status: 'ACTIVE' | 'SUSPENDED';
  deletedAt: Date | null;
}

describe('Realtime gateway (Socket.IO)', () => {
  let users: UserRow[];
  let server: HttpServer;
  let gateway: RealtimeGateway;
  let url: string;
  const sockets: Socket[] = [];

  const seed = (status: UserRow['status'] = 'ACTIVE') => {
    const user = { id: generateUuidV7(), status, deletedAt: null };
    users.push(user);
    return { ...user, token: generateAccessToken({ userId: user.id, role: 'CUSTOMER' }) };
  };

  const open = (auth: Record<string, unknown>) => {
    const socket = connect(url, { auth, transports: ['websocket'], reconnection: false, forceNew: true });
    sockets.push(socket);
    return socket;
  };

  const connected = (socket: Socket) =>
    new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });

  const rejected = (socket: Socket) =>
    new Promise<string>((resolve, reject) => {
      socket.once('connect', () => reject(new Error('Expected the connection to be refused')));
      socket.once('connect_error', (error) => resolve(error.message));
    });

  const next = <T>(socket: Socket, event: string) => new Promise<T>((resolve) => socket.once(event, resolve));

  beforeEach(async () => {
    users = [];
    const prisma = {
      user: { findUnique: vi.fn(async ({ where }: { where: { id: string } }) => users.find((u) => u.id === where.id) ?? null) },
    };
    server = createServer();
    gateway = new RealtimeGateway({ prisma: prisma as unknown as PrismaClient, corsOrigins: ['*'] });
    gateway.attach(server);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    sockets.splice(0).forEach((socket) => socket.disconnect());
    await gateway.close();
  });

  it('refuses connections without a valid access token', async () => {
    const user = seed();
    expect(await rejected(open({}))).toBe('Authentication token is required');
    expect(await rejected(open({ token: 'not-a-jwt' }))).toBe('Invalid token');
    const refresh = generateRefreshToken({ userId: user.id, role: 'CUSTOMER' });
    expect(await rejected(open({ token: refresh }))).toMatch(/access token is required/);
  });

  it('refuses suspended and unknown users', async () => {
    const suspended = seed('SUSPENDED');
    expect(await rejected(open({ token: suspended.token }))).toBe('Your account has been suspended');
    const ghost = generateAccessToken({ userId: generateUuidV7(), role: 'CUSTOMER' });
    expect(await rejected(open({ token: ghost }))).toBe('User not found');
  });

  it('delivers events only to the devices of the user they belong to', async () => {
    const alice = seed();
    const bob = seed();
    const alicePhone = open({ token: alice.token });
    const aliceWeb = open({ token: `Bearer ${alice.token}` });
    const bobPhone = open({ token: bob.token });
    await Promise.all([connected(alicePhone), connected(aliceWeb), connected(bobPhone)]);

    const bobReceived = vi.fn();
    bobPhone.on(RealtimeEvent.NOTIFICATION_UNREAD_COUNT, bobReceived);
    const received = Promise.all([
      next(alicePhone, RealtimeEvent.NOTIFICATION_UNREAD_COUNT),
      next(aliceWeb, RealtimeEvent.NOTIFICATION_UNREAD_COUNT),
    ]);

    new SocketNotificationChannel(gateway).publishUnreadCount(alice.id, 3);

    expect(await received).toEqual([{ unreadCount: 3 }, { unreadCount: 3 }]);
    expect(bobReceived).not.toHaveBeenCalled();
  });

  it('emits the notification and, for order updates, the order status', async () => {
    const alice = seed();
    const socket = open({ token: alice.token });
    await connected(socket);
    const notification: NotificationResponse = {
      id: generateUuidV7(),
      type: 'ORDER_STATUS',
      title: 'Your order is on the way',
      message: 'Your order ORE-1001 is out for delivery.',
      data: { orderId: 'order-1', orderNumber: 'ORE-1001', status: 'OUT_FOR_DELIVERY', deepLink: '/orders/order-1' },
      isRead: false,
      readAt: null,
      createdAt: new Date('2026-10-07T12:00:00.000Z'),
    };
    const newNotification = next<{ notification: Record<string, unknown>; unreadCount: number }>(socket, RealtimeEvent.NOTIFICATION_NEW);
    const orderStatus = next(socket, RealtimeEvent.ORDER_STATUS);

    new SocketNotificationChannel(gateway).publishNotification(alice.id, notification, 2);

    expect(await newNotification).toEqual({
      notification: { ...notification, createdAt: '2026-10-07T12:00:00.000Z' },
      unreadCount: 2,
    });
    expect(await orderStatus).toEqual({
      orderId: 'order-1',
      orderNumber: 'ORE-1001',
      status: 'OUT_FOR_DELIVERY',
      notificationId: notification.id,
    });
  });

  it('accepts the token from an Authorization header (mobile clients)', async () => {
    const alice = seed();
    const socket = connect(url, {
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      extraHeaders: { Authorization: `Bearer ${alice.token}` },
    });
    sockets.push(socket);
    await expect(connected(socket)).resolves.toBeUndefined();
  });
});
