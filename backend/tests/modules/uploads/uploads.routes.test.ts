import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '@/app.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { MAX_IMAGE_BYTES, detectImageType } from '@/modules/uploads/uploads.service.js';

import {
  bearer,
  createPrismaStub,
  grantAllAdminPermissions,
  makeUser,
  registerUsers,
  type PrismaStub,
} from '../admin/admin.test-helpers.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(24, 2)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(16)]);
const AVIF = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypavif'), Buffer.alloc(16)]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

let directory: string;
let db: PrismaStub;

function buildApp(overrides: Partial<typeof env> = {}): Express {
  return createApp({ config: { ...env, UPLOADS_DIR: directory, ...overrides }, appInfo, prisma: db as unknown as PrismaClient });
}

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'ore-uploads-'));
  db = createPrismaStub();
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('detectImageType', () => {
  it('reads the format from the file signature', () => {
    expect(detectImageType(PNG)?.mimeType).toBe('image/png');
    expect(detectImageType(JPEG)?.mimeType).toBe('image/jpeg');
    expect(detectImageType(WEBP)?.mimeType).toBe('image/webp');
    expect(detectImageType(AVIF)?.mimeType).toBe('image/avif');
    expect(detectImageType(Buffer.from('GIF89a......'))?.mimeType).toBe('image/gif');
    expect(detectImageType(SVG)).toBeNull();
    expect(detectImageType(Buffer.from('short'))).toBeNull();
  });
});

describe('POST /api/v1/admin/uploads/images', () => {
  it('stores the image and serves it back from /uploads with a public URL', async () => {
    const { user, token } = makeUser('SUPER_ADMIN');
    registerUsers(db, [user]);
    const app = buildApp();

    const res = await request(app)
      .post('/api/v1/admin/uploads/images')
      .set(bearer(token))
      .attach('file', PNG, { filename: 'cover.svg', contentType: 'image/svg+xml' });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ mimeType: 'image/png', size: PNG.length });
    expect(res.body.data.path).toMatch(/^images\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.png$/);
    expect(res.body.data.url).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:\\d+/uploads/${res.body.data.path}$`));
    expect(await readFile(path.join(directory, res.body.data.path))).toEqual(PNG);

    const served = await request(app).get(`/uploads/${res.body.data.path}`);
    expect(served.status).toBe(200);
    expect(served.headers['content-type']).toBe('image/png');
    expect(served.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(served.headers['x-content-type-options']).toBe('nosniff');
  });

  it('uses PUBLIC_BASE_URL for the returned URL when configured', async () => {
    const { user, token } = makeUser('SUPER_ADMIN');
    registerUsers(db, [user]);

    const res = await request(buildApp({ PUBLIC_BASE_URL: 'https://api.orecare.example' }))
      .post('/api/v1/admin/uploads/images')
      .set(bearer(token))
      .attach('file', JPEG, 'photo.jpg');

    expect(res.status).toBe(201);
    expect(res.body.data.url).toBe(`https://api.orecare.example/uploads/${res.body.data.path}`);
  });

  it('rejects files that are not raster images, whatever their name says', async () => {
    const { user, token } = makeUser('SUPER_ADMIN');
    registerUsers(db, [user]);

    const res = await request(buildApp())
      .post('/api/v1/admin/uploads/images')
      .set(bearer(token))
      .attach('file', SVG, { filename: 'logo.png', contentType: 'image/png' });

    expect(res.status).toBe(422);
    expect(res.body.errors).toEqual([{ location: 'body', path: 'file', message: 'Upload a JPG, PNG, WebP, GIF or AVIF image' }]);
  });

  it('rejects a missing file, an extra field and an oversized image', async () => {
    const { user, token } = makeUser('SUPER_ADMIN');
    registerUsers(db, [user]);
    const app = buildApp();

    const missing = await request(app).post('/api/v1/admin/uploads/images').set(bearer(token)).send({});
    expect(missing.status).toBe(422);
    expect(missing.body.errors[0]).toMatchObject({ path: 'file', message: 'Choose an image file to upload' });

    const wrongField = await request(app).post('/api/v1/admin/uploads/images').set(bearer(token)).attach('image', PNG, 'a.png');
    expect(wrongField.status).toBe(422);
    expect(wrongField.body.errors[0].message).toBe('Send exactly one image in the "file" field');

    const big = Buffer.concat([PNG, Buffer.alloc(MAX_IMAGE_BYTES)]);
    const tooLarge = await request(app).post('/api/v1/admin/uploads/images').set(bearer(token)).attach('file', big, 'big.png');
    expect(tooLarge.status).toBe(422);
    expect(tooLarge.body.errors[0].message).toBe('Image must be 5 MB or smaller');
  });

  it('requires a catalog write permission', async () => {
    const admin = makeUser('ADMIN');
    const customer = makeUser('CUSTOMER');
    registerUsers(db, [admin.user, customer.user]);
    db.adminPermission!.findFirst!.mockResolvedValue(null);
    const app = buildApp();

    const noPermission = await request(app).post('/api/v1/admin/uploads/images').set(bearer(admin.token)).attach('file', PNG, 'a.png');
    expect(noPermission.status).toBe(403);

    const asCustomer = await request(app).post('/api/v1/admin/uploads/images').set(bearer(customer.token)).attach('file', PNG, 'a.png');
    expect(asCustomer.status).toBe(403);

    const anonymous = await request(app).post('/api/v1/admin/uploads/images').attach('file', PNG, 'a.png');
    expect(anonymous.status).toBe(401);

    grantAllAdminPermissions(db);
    const granted = await request(app).post('/api/v1/admin/uploads/images').set(bearer(admin.token)).attach('file', PNG, 'a.png');
    expect(granted.status).toBe(201);
  });
});
