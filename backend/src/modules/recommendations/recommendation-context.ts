import { createHmac, timingSafeEqual } from 'node:crypto';

import { parse as parseUuid, stringify as stringifyUuid } from 'uuid';

import { generateUuidV7 } from '../../common/utils/uuid.js';
import { SECTIONS, type Section } from './recommendation-settings.js';

/**
 * Identifies one answer of the API: which section, for whom, when and with which products. It is signed, so an impression or
 * click is only accepted for products that were really recommended, and a client cannot invent a section or use another
 * customer's answer. Nothing is stored until the section is actually seen.
 */
export interface RecommendationContext {
  id: string;
  section: Section;
  /** Chosen for this one customer. Null for a value issued before this was included. */
  personal: boolean | null;
  issuedAt: Date;
  productIds: string[];
}

/** An answer that is older than this no longer counts as seen or clicked. */
const MAX_AGE_MS = 24 * 60 * 60_000;
const SIGNATURE_BYTES = 16;
/** Version, section, issue time in seconds, ID; then 16 bytes per product. */
const HEADER_BYTES = 1 + 1 + 4 + 16;
/** 1 did not say whether the section was personal. It is still read: a page may be open for a day. */
const VERSION = 2;
/** Highest bit of the section byte. */
const PERSONAL = 0x80;

export class RecommendationContexts {
  constructor(private readonly secret: string) {}

  issue(section: Section, userId: string | null, productIds: readonly string[], now: Date, personal = false): string {
    const header = Buffer.alloc(6);
    header.writeUInt8(VERSION, 0);
    header.writeUInt8(SECTIONS.indexOf(section) | (personal ? PERSONAL : 0), 1);
    header.writeUInt32BE(Math.floor(now.getTime() / 1000), 2);
    const body = Buffer.concat([header, parseUuid(generateUuidV7()), ...productIds.map((id) => parseUuid(id))]);
    return Buffer.concat([body, this.sign(body, userId)]).toString('base64url');
  }

  /** Null when it was changed, belongs to someone else or is too old. */
  read(value: string, userId: string | null, now: Date): RecommendationContext | null {
    const bytes = Buffer.from(value, 'base64url');
    const products = (bytes.length - HEADER_BYTES - SIGNATURE_BYTES) / 16;
    if (!Number.isInteger(products) || products < 1) return null;
    const body = bytes.subarray(0, -SIGNATURE_BYTES);
    if (!timingSafeEqual(bytes.subarray(-SIGNATURE_BYTES), this.sign(body, userId))) return null;
    const version = body.readUInt8(0);
    const section = SECTIONS[version === 1 ? body.readUInt8(1) : body.readUInt8(1) & ~PERSONAL];
    const issuedAt = new Date(body.readUInt32BE(2) * 1000);
    if ((version !== 1 && version !== VERSION) || !section || now.getTime() - issuedAt.getTime() > MAX_AGE_MS) return null;
    return {
      id: stringifyUuid(body.subarray(6, HEADER_BYTES)),
      section,
      personal: version === 1 ? null : (body.readUInt8(1) & PERSONAL) !== 0,
      issuedAt,
      productIds: Array.from({ length: products }, (_, i) => stringifyUuid(body.subarray(HEADER_BYTES + i * 16, HEADER_BYTES + (i + 1) * 16))),
    };
  }

  /** The customer is part of the signature, not of the content, so the value says nothing about who it was made for. */
  private sign(body: Buffer, userId: string | null): Buffer {
    return createHmac('sha256', this.secret).update('recommendation-context').update(body).update(userId ?? 'guest').digest().subarray(0, SIGNATURE_BYTES);
  }
}
