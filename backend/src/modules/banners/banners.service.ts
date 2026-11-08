import { Prisma } from '../../generated/prisma/client.js';
import type { BannerPlacement } from '../../generated/prisma/enums.js';
import { AppError } from '../../common/errors/AppError.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuditActorContext } from '../audit/audit.types.js';
import type { BannerRecord, BannersRepository } from './banners.repository.js';
import {
  BANNER_HIGHLIGHT_ICONS,
  type AdminBannerResponse,
  type BannerHighlight,
  type BannerHighlightIcon,
  type BannerStatus,
  type PublicBannerResponse,
} from './banners.types.js';
import {
  bannerRuleIssues,
  type BannerHighlightInput,
  type CreateBannerBodyInput,
  type UpdateBannerBodyInput,
} from './banners.validation.js';

/** The storefront slider never needs more than this many slides. */
const MAX_LIVE_BANNERS = 10;

export class BannersService {
  constructor(
    private readonly bannersRepository: BannersRepository,
    private readonly auditService?: AuditService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async listLive(placement: BannerPlacement): Promise<PublicBannerResponse[]> {
    const banners = await this.bannersRepository.listLive(placement, this.now(), MAX_LIVE_BANNERS);
    return banners.map(toPublicResponse);
  }

  async list(placement: BannerPlacement): Promise<AdminBannerResponse[]> {
    const now = this.now();
    const banners = await this.bannersRepository.list(placement);
    return banners.map((banner) => toAdminResponse(banner, now));
  }

  async get(id: string): Promise<AdminBannerResponse> {
    return toAdminResponse(await this.findOrThrow(id), this.now());
  }

  async create(input: CreateBannerBodyInput, audit: AuditActorContext): Promise<AdminBannerResponse> {
    const placement = input.placement ?? 'HOME_CAROUSEL';
    const created = await this.bannersRepository.create(generateUuidV7(), {
      subheading: input.subheading ?? null,
      heading: input.heading ?? null,
      description: input.description ?? null,
      imageUrl: input.imageUrl ?? null,
      highlights: toHighlightsJson(input.highlights),
      ctaLabel: input.ctaLabel ?? null,
      ctaUrl: input.ctaUrl ?? null,
      secondaryCtaLabel: input.secondaryCtaLabel ?? null,
      secondaryCtaUrl: input.secondaryCtaUrl ?? null,
      placement,
      sortOrder: input.sortOrder ?? (await this.bannersRepository.nextSortOrder(placement)),
      startsAt: input.startsAt ?? null,
      endsAt: input.endsAt ?? null,
      isActive: input.isActive ?? true,
    });

    await this.auditService?.log({
      ...audit,
      action: 'BANNER_CREATED',
      module: 'BANNERS',
      entityType: 'Banner',
      entityId: created.id,
      newValue: bannerSnapshot(created),
    });
    return toAdminResponse(created, this.now());
  }

  async update(id: string, input: UpdateBannerBodyInput, audit: AuditActorContext): Promise<AdminBannerResponse> {
    const existing = await this.findOrThrow(id);

    const merged = <K extends keyof UpdateBannerBodyInput & keyof BannerRecord>(key: K) =>
      input[key] !== undefined ? input[key] : existing[key];
    const issues = bannerRuleIssues({
      subheading: merged('subheading') as string | null,
      heading: merged('heading') as string | null,
      description: merged('description') as string | null,
      imageUrl: merged('imageUrl') as string | null,
      ctaLabel: merged('ctaLabel') as string | null,
      ctaUrl: merged('ctaUrl') as string | null,
      secondaryCtaLabel: merged('secondaryCtaLabel') as string | null,
      secondaryCtaUrl: merged('secondaryCtaUrl') as string | null,
      startsAt: merged('startsAt') as Date | null,
      endsAt: merged('endsAt') as Date | null,
    });
    if (issues.length > 0) {
      throw AppError.validation(issues.map((issue) => ({ location: 'body', ...issue })));
    }

    const { highlights, ...fields } = input;
    const updated = await this.bannersRepository.update(id, {
      ...fields,
      ...(highlights !== undefined && { highlights: toHighlightsJson(highlights) }),
    });

    await this.auditService?.log({
      ...audit,
      action: 'BANNER_UPDATED',
      module: 'BANNERS',
      entityType: 'Banner',
      entityId: id,
      oldValue: bannerSnapshot(existing),
      newValue: bannerSnapshot(updated),
    });
    return toAdminResponse(updated, this.now());
  }

  async remove(id: string, audit: AuditActorContext): Promise<void> {
    const existing = await this.findOrThrow(id);
    await this.bannersRepository.delete(id);

    await this.auditService?.log({
      ...audit,
      action: 'BANNER_DELETED',
      module: 'BANNERS',
      entityType: 'Banner',
      entityId: id,
      oldValue: bannerSnapshot(existing),
    });
  }

  /** `ids` must all exist and share one placement; their order becomes the slide order. */
  async reorder(ids: string[], audit: AuditActorContext): Promise<AdminBannerResponse[]> {
    const found = await this.bannersRepository.findIds(ids);
    if (found.length !== ids.length) {
      throw AppError.notFound('One or more banners were not found');
    }
    const placements = new Set(found.map((banner) => banner.placement));
    if (placements.size > 1) {
      throw AppError.badRequest('Banners from different placements cannot be ordered together');
    }

    await this.bannersRepository.reorder(ids);
    await this.auditService?.log({
      ...audit,
      action: 'BANNERS_REORDERED',
      module: 'BANNERS',
      entityType: 'Banner',
      newValue: { ids },
    });

    const [placement] = placements;
    return this.list(placement as BannerPlacement);
  }

  private async findOrThrow(id: string): Promise<BannerRecord> {
    const banner = await this.bannersRepository.findById(id);
    if (!banner) {
      throw AppError.notFound('Banner not found');
    }
    return banner;
  }
}

function toHighlightsJson(highlights: BannerHighlightInput[] | null | undefined): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (!highlights || highlights.length === 0) return Prisma.DbNull;
  return highlights.map((item) => ({ title: item.title, text: item.text ?? null, icon: item.icon ?? null }));
}

/** Stored JSON is re-checked on the way out so a hand-edited row cannot break the storefront. */
function parseHighlights(value: Prisma.JsonValue | null): BannerHighlight[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return [];
    const { title, text, icon } = item as Record<string, unknown>;
    if (typeof title !== 'string' || title.trim() === '') return [];
    return [
      {
        title,
        text: typeof text === 'string' && text.trim() !== '' ? text : null,
        icon: BANNER_HIGHLIGHT_ICONS.includes(icon as BannerHighlightIcon) ? (icon as BannerHighlightIcon) : null,
      },
    ];
  });
}

function bannerStatus(banner: BannerRecord, now: Date): BannerStatus {
  if (!banner.isActive) return 'INACTIVE';
  if (banner.endsAt && banner.endsAt <= now) return 'EXPIRED';
  if (banner.startsAt && banner.startsAt > now) return 'SCHEDULED';
  return 'LIVE';
}

function toPublicResponse(banner: BannerRecord): PublicBannerResponse {
  return {
    id: banner.id,
    subheading: banner.subheading,
    heading: banner.heading,
    description: banner.description,
    imageUrl: banner.imageUrl,
    highlights: parseHighlights(banner.highlights),
    ctaLabel: banner.ctaLabel,
    ctaUrl: banner.ctaUrl,
    secondaryCtaLabel: banner.secondaryCtaLabel,
    secondaryCtaUrl: banner.secondaryCtaUrl,
  };
}

function toAdminResponse(banner: BannerRecord, now: Date): AdminBannerResponse {
  return {
    ...toPublicResponse(banner),
    placement: banner.placement,
    sortOrder: banner.sortOrder,
    startsAt: banner.startsAt,
    endsAt: banner.endsAt,
    isActive: banner.isActive,
    status: bannerStatus(banner, now),
    createdAt: banner.createdAt,
    updatedAt: banner.updatedAt,
  };
}

function bannerSnapshot(banner: BannerRecord) {
  return {
    heading: banner.heading,
    subheading: banner.subheading,
    imageUrl: banner.imageUrl,
    isActive: banner.isActive,
    sortOrder: banner.sortOrder,
    startsAt: banner.startsAt?.toISOString() ?? null,
    endsAt: banner.endsAt?.toISOString() ?? null,
  };
}
