/**
 * Extracts the legal policies from docs/legal/ORE_Care_Policies_KSA.docx into src/modules/legal/content/policies.ar.json.
 * The text is copied VERBATIM: nothing is rewritten, translated or filled in (placeholders such as [اسم المنشأة] stay).
 * Output is deterministic (no timestamps). Usage: npm run legal:extract
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

export const SOURCE_DOCUMENT = 'docs/legal/ORE_Care_Policies_KSA.docx';
export const DRAFT_STATUS = 'DRAFT_PENDING_LEGAL_REVIEW';
export const POLICY_SLUGS = ['privacy', 'terms', 'cookies', 'refund', 'cancellation', 'payment', 'shipping'] as const;
export type PolicySlug = (typeof POLICY_SLUGS)[number];

export interface DocxParagraph { style: string; list: boolean; text: string }
export interface PolicyBlock { type: 'paragraph' | 'list-item'; text: string }
export interface PolicySection { number: string; heading: string | null; blocks: PolicyBlock[] }
export interface Policy {
  slug: PolicySlug;
  title: string;
  derivedFrom?: string;
  sections: PolicySection[];
  content: string;
  placeholders: string[];
}
export interface PolicyBundle {
  source: {
    file: string;
    sha256: string;
    documentVersion: string;
    status: typeof DRAFT_STATUS;
    lastUpdated: string | null;
    lastUpdatedSource: 'document-file-metadata' | null;
  };
  preamble: string[];
  policies: Record<PolicySlug, Policy>;
}

/** Reads one entry of a zip archive (stored or deflated). */
function readZipEntry(zip: Buffer, name: string): Buffer | null {
  let eocd = -1;
  for (let i = zip.length - 22; i >= 0; i -= 1) {
    if (zip.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a zip archive');
  const count = zip.readUInt16LE(eocd + 10);
  let offset = zip.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n += 1) {
    if (zip.readUInt32LE(offset) !== 0x02014b50) throw new Error('Corrupt zip central directory');
    const method = zip.readUInt16LE(offset + 10);
    const compressedSize = zip.readUInt32LE(offset + 20);
    const nameLength = zip.readUInt16LE(offset + 28);
    const extraLength = zip.readUInt16LE(offset + 30);
    const commentLength = zip.readUInt16LE(offset + 32);
    const localOffset = zip.readUInt32LE(offset + 42);
    const entryName = zip.toString('utf8', offset + 46, offset + 46 + nameLength);
    if (entryName === name) {
      const localName = zip.readUInt16LE(localOffset + 26);
      const localExtra = zip.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localName + localExtra;
      const data = zip.subarray(start, start + compressedSize);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return inflateRawSync(data);
      throw new Error(`Unsupported zip compression ${method}`);
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return null;
}

const decodeXml = (value: string) =>
  value
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Every non-empty paragraph of word/document.xml with its style and list flag, in order. */
export function extractDocxParagraphs(docx: Buffer): DocxParagraph[] {
  const xml = readZipEntry(docx, 'word/document.xml');
  if (!xml) throw new Error('word/document.xml not found');
  const result: DocxParagraph[] = [];
  for (const match of xml.toString('utf8').matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
    const raw = match[0];
    const text = [...raw.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => decodeXml(m[1] ?? '')).join('');
    if (text.trim() === '') continue;
    result.push({
      style: /<w:pStyle w:val="([^"]*)"/.exec(raw)?.[1] ?? '',
      list: raw.includes('<w:numPr>'),
      text,
    });
  }
  return result;
}

const placeholdersOf = (texts: string[]): string[] => [...new Set(texts.flatMap((text) => text.match(/\[[^\]]*\]/g) ?? []))];

function buildPolicy(slug: PolicySlug, title: string, sections: PolicySection[], derivedFrom?: string): Policy {
  const lines: string[] = [];
  for (const section of sections) {
    if (section.heading) lines.push(`## ${section.heading}`, '');
    let previousList = false;
    for (const block of section.blocks) {
      const isList = block.type === 'list-item';
      if (previousList && !isList) lines.push('');
      lines.push(isList ? `- ${block.text}` : block.text);
      if (!isList) lines.push('');
      previousList = isList;
    }
    if (previousList) lines.push('');
  }
  const texts = [title, ...sections.flatMap((s) => [s.heading ?? '', ...s.blocks.map((b) => b.text)])];
  return { slug, title, ...(derivedFrom && { derivedFrom }), sections, content: lines.join('\n').trim(), placeholders: placeholdersOf(texts) };
}

const MAIN_SLUG_BY_SECTION: Record<string, PolicySlug> = {
  '1': 'refund', '2': 'privacy', '3': 'payment', '4': 'shipping', '5': 'cancellation', '6': 'terms',
};

export function extractPolicies(docx: Buffer): PolicyBundle {
  const paragraphs = extractDocxParagraphs(docx);
  const preamble: string[] = [];
  const grouped = new Map<PolicySlug, { title: string; sections: PolicySection[] }>();
  let current: { title: string; sections: PolicySection[] } | null = null;
  let section: PolicySection | null = null;

  for (const paragraph of paragraphs) {
    if (paragraph.style.startsWith('Heading1')) {
      const number = /^(\d+)\./.exec(paragraph.text)?.[1] ?? '';
      const slug = MAIN_SLUG_BY_SECTION[number];
      if (!slug) throw new Error(`Unexpected top-level heading: ${paragraph.text}`);
      current = { title: paragraph.text, sections: [] };
      grouped.set(slug, current);
      section = { number, heading: null, blocks: [] };
      current.sections.push(section);
      continue;
    }
    if (!current || !section) { preamble.push(paragraph.text); continue; }
    if (paragraph.style.startsWith('Heading2')) {
      const number = /^(\d+\.\d+)/.exec(paragraph.text)?.[1] ?? '';
      section = { number, heading: paragraph.text, blocks: [] };
      current.sections.push(section);
      continue;
    }
    section.blocks.push({ type: paragraph.list ? 'list-item' : 'paragraph', text: paragraph.text });
  }

  const policies = {} as Record<PolicySlug, Policy>;
  for (const [slug, { title, sections }] of grouped) {
    policies[slug] = buildPolicy(slug, title, sections.filter((s) => s.heading !== null || s.blocks.length > 0));
  }
  const cookieSection = policies.privacy?.sections.find((s) => s.number === '2.8');
  if (!cookieSection?.heading) throw new Error('Cookie section 2.8 not found in the privacy policy');
  policies.cookies = buildPolicy('cookies', cookieSection.heading, [cookieSection], 'privacy#2.8');
  for (const slug of POLICY_SLUGS) if (!policies[slug]) throw new Error(`Policy ${slug} not found in the document`);

  const version = preamble.map((text) => /الإصدار\s*([\d.]+)/.exec(text)?.[1]).find(Boolean);
  if (!version) throw new Error('Document version not found in the preamble');
  const modified = /<dcterms:modified[^>]*>([^<]+)</.exec(readZipEntry(docx, 'docProps/core.xml')?.toString('utf8') ?? '')?.[1];
  const lastUpdated = modified && !Number.isNaN(Date.parse(modified)) ? new Date(modified).toISOString() : null;

  return {
    source: {
      file: SOURCE_DOCUMENT,
      sha256: createHash('sha256').update(docx).digest('hex'),
      documentVersion: version,
      status: DRAFT_STATUS,
      lastUpdated,
      lastUpdatedSource: lastUpdated ? 'document-file-metadata' : null,
    },
    preamble,
    policies: Object.fromEntries(POLICY_SLUGS.map((slug) => [slug, policies[slug]])) as Record<PolicySlug, Policy>,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const docx = readFileSync(path.resolve(root, '..', SOURCE_DOCUMENT));
  const out = path.join(root, 'src/modules/legal/content/policies.ar.json');
  writeFileSync(out, `${JSON.stringify(extractPolicies(docx), null, 2)}\n`, 'utf8');
  console.log(`Wrote ${path.relative(root, out)}`);
}
