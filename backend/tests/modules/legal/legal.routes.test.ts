import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { extractDocxParagraphs, extractPolicies, POLICY_SLUGS } from '../../../scripts/extract-legal-policies.js';
import { createTestApp } from '../../helpers/create-test-app.js';

const DOCX = path.resolve(import.meta.dirname, '../../../../docs/legal/ORE_Care_Policies_KSA.docx');
const JSON_FILE = path.resolve(import.meta.dirname, '../../../src/modules/legal/content/policies.ar.json');
const { app } = createTestApp();

const fetchPolicy = (slug: string, query = '') => request(app).get(`/api/v1/legal/${slug}${query}`);

describe('legal policy API', () => {
  it.each(POLICY_SLUGS)('serves %s in Arabic by default', async (slug) => {
    const res = await fetchPolicy(slug);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    expect(res.headers['content-language']).toBe('ar');
    expect(res.body.data).toMatchObject({
      slug, language: 'ar', requestedLanguage: 'ar', translationAvailable: true, fallback: false, version: '1.1',
      status: 'DRAFT_PENDING_LEGAL_REVIEW', legalReviewRequired: true,
      source: { document: 'docs/legal/ORE_Care_Policies_KSA.docx' },
    });
    expect(res.body.data.content.length).toBeGreaterThan(20);
    expect(res.body.data.title).toBeTruthy();
    expect(Array.isArray(res.body.data.sections)).toBe(true);
  });

  it('is also mounted at /api/legal and answers an explicit language=ar', async () => {
    const res = await request(app).get('/api/legal/refund?language=ar');
    expect(res.status).toBe(200);
    expect(res.body.data.slug).toBe('refund');
  });

  it('falls back to the Arabic source for language=en, never translating', async () => {
    const ar = (await fetchPolicy('privacy')).body.data;
    const res = await fetchPolicy('privacy', '?language=en');
    expect(res.status).toBe(200);
    expect(res.headers['content-language']).toBe('ar');
    expect(res.body.data).toMatchObject({
      language: 'ar', requestedLanguage: 'en', translationAvailable: false, fallback: true,
    });
    expect(res.body.data.note).toMatch(/translat/i);
    expect(res.body.data.content).toBe(ar.content);
  });

  it('rejects an invalid language with 422 (project validation convention)', async () => {
    const res = await fetchPolicy('privacy', '?language=fr');
    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
  });

  it('returns 404 for an unknown policy', async () => {
    expect((await fetchPolicy('nope')).status).toBe(404);
  });

  it('lists every policy with version and draft status', async () => {
    const res = await request(app).get('/api/v1/legal');
    expect(res.status).toBe(200);
    expect(res.body.data.version).toBe('1.1');
    expect(res.body.data.status).toBe('DRAFT_PENDING_LEGAL_REVIEW');
    expect(res.body.data.availableLanguages).toEqual(['ar']);
    expect(res.body.data.policies.map((p: { slug: string }) => p.slug).sort()).toEqual([...POLICY_SLUGS].sort());
  });

  it('serves the cookie policy as the verbatim 2.8 section of the privacy policy', async () => {
    const cookies = (await fetchPolicy('cookies')).body.data;
    const privacy = (await fetchPolicy('privacy')).body.data;
    const section = privacy.sections.find((s: { number: string }) => s.number === '2.8');
    expect(cookies.derivedFrom).toBe('privacy#2.8');
    expect(cookies.title).toBe(section.heading);
    expect(cookies.sections).toEqual([section]);
    expect(privacy.content).toContain(cookies.content);
  });

  it('keeps unresolved placeholders verbatim instead of filling them', async () => {
    const refund = (await fetchPolicy('refund')).body.data;
    const privacy = (await fetchPolicy('privacy')).body.data;
    expect(refund.unresolvedPlaceholders).toEqual(expect.arrayContaining(['[اسم المنشأة]', '[15]', '[24]']));
    expect(privacy.unresolvedPlaceholders).toEqual(expect.arrayContaining(['[اسم المنشأة]', '[التاريخ]']));
    expect(refund.content).toContain('[15] يوماً');
    expect((await fetchPolicy('cancellation')).body.data.unresolvedPlaceholders).toEqual(['[_7_]']);
    // Every placeholder is still present in the served text.
    for (const slug of POLICY_SLUGS) {
      const policy = (await fetchPolicy(slug)).body.data;
      for (const placeholder of policy.unresolvedPlaceholders) expect(policy.content).toContain(placeholder);
    }
  });
});

describe('legal content source integrity', () => {
  const docx = readFileSync(DOCX);
  const stored = JSON.parse(readFileSync(JSON_FILE, 'utf8'));

  it('matches the sha256 of the attached document', () => {
    expect(stored.source.sha256).toBe(createHash('sha256').update(docx).digest('hex'));
  });

  it('is exactly what a fresh extraction produces (no drift, no hand edits)', () => {
    expect(stored).toEqual(extractPolicies(docx));
  });

  it('contains only paragraphs that exist verbatim in the document', () => {
    const paragraphs = new Set(extractDocxParagraphs(docx).map((p) => p.text));
    const texts: string[] = [...stored.preamble];
    for (const policy of Object.values<{ title: string; sections: Array<{ heading: string | null; blocks: Array<{ text: string }> }> }>(stored.policies)) {
      texts.push(policy.title);
      for (const section of policy.sections) {
        if (section.heading) texts.push(section.heading);
        texts.push(...section.blocks.map((b) => b.text));
      }
    }
    expect(texts.length).toBeGreaterThan(100);
    for (const text of texts) expect(paragraphs.has(text), text).toBe(true);
  });
});
