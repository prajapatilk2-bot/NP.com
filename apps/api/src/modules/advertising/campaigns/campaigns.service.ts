import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { CampaignStatus, CreativeStatus, Prisma, PrismaClient } from "@nutropact/database";
import { paginated, skipTake } from "../../../common/dto/pagination.dto";
import { toJson } from "../../../common/utils/json.util";
import { SegmentEvaluationService } from "../../segments/segment-evaluation.service";
import { validateRules } from "../../segments/segments.rules";
import type { CampaignQueryDto, CreateCampaignDto, ExcludeCustomerDto, UpdateCampaignDto } from "../dto/advertising.dto";
import { performanceOf } from "../performance";

const LIST_INCLUDE = { segment: { select: { id: true, name: true } }, _count: { select: { creatives: true } } } satisfies Prisma.AdCampaignInclude;
const hasRules = (r: unknown) => typeof r === "object" && r !== null && Object.keys(r).length > 0;

@Injectable()
export class CampaignsService {
  constructor(private readonly prisma: PrismaClient, private readonly segments: SegmentEvaluationService) {}

  private withStats<T extends { impressions: number; clicks: number; conversions: number; revenue: Prisma.Decimal; spend: Prisma.Decimal }>(c: T) {
    return { ...c, performance: performanceOf(c) };
  }

  async list(q: CampaignQueryDto) {
    const where: Prisma.AdCampaignWhereInput = {
      ...(q.status ? { status: q.status } : {}), ...(q.objective ? { objective: q.objective } : {}), ...(q.segmentId ? { segmentId: q.segmentId } : {}),
      ...(q.platform ? { platforms: { has: q.platform } } : {}), ...(q.search ? { name: { contains: q.search, mode: "insensitive" } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.adCampaign.findMany({ where, ...skipTake(q), orderBy: { createdAt: "desc" }, include: LIST_INCLUDE }),
      this.prisma.adCampaign.count({ where }),
    ]);
    return paginated(rows.map((r) => this.withStats(r)), total, q);
  }

  async get(id: string) {
    const c = await this.prisma.adCampaign.findUnique({
      where: { id },
      include: { segment: { select: { id: true, name: true } }, creatives: { orderBy: { sortOrder: "asc" }, include: { creative: true } } },
    });
    if (!c) throw new NotFoundException("Campaign not found");
    return {
      ...this.withStats(c),
      creatives: c.creatives.map((x) => ({ sortOrder: x.sortOrder, ...x.creative, performance: performanceOf(x.creative) })),
    };
  }

  private async validate(d: { segmentId?: string | null; audienceRules?: Record<string, unknown>; dailyBudget?: number | null; totalBudget?: number | null; startsAt?: Date | null; endsAt?: Date | null; creativeIds?: string[] }) {
    if (d.segmentId && !(await this.prisma.customerSegment.count({ where: { id: d.segmentId, deletedAt: null } }))) throw new BadRequestException("segmentId does not match a segment");
    if (d.audienceRules && hasRules(d.audienceRules)) validateRules(d.audienceRules);
    if (d.dailyBudget != null && d.totalBudget != null && d.dailyBudget > d.totalBudget) throw new BadRequestException("dailyBudget cannot exceed totalBudget");
    if (d.startsAt && d.endsAt && d.endsAt <= d.startsAt) throw new BadRequestException("endsAt must be after startsAt");
    if (d.creativeIds?.length) {
      const found = await this.prisma.adCreative.count({ where: { id: { in: d.creativeIds }, status: { not: CreativeStatus.ARCHIVED } } });
      if (found !== d.creativeIds.length) throw new BadRequestException("One or more creativeIds do not exist or are archived");
    }
  }

  async create(dto: CreateCampaignDto, adminId: string) {
    await this.validate(dto);
    if (dto.status && ![CampaignStatus.DRAFT, CampaignStatus.SCHEDULED].includes(dto.status as "DRAFT" | "SCHEDULED")) throw new BadRequestException("New campaigns start as DRAFT or SCHEDULED; use the activate endpoint to go live");
    const { creativeIds, audienceRules, ...rest } = dto;
    const c = await this.prisma.adCampaign.create({
      data: {
        ...rest, name: dto.name.trim(), platforms: dto.platforms ?? [], ...(audienceRules ? { audienceRules: toJson(audienceRules) } : {}),
        ...(creativeIds?.length ? { creatives: { create: creativeIds.map((creativeId, i) => ({ creativeId, sortOrder: i })) } } : {}),
      },
    });
    await this.audit(adminId, "CAMPAIGN_CREATE", c.id, null, { name: c.name, objective: c.objective });
    return this.get(c.id);
  }

  async update(id: string, dto: UpdateCampaignDto, adminId: string) {
    const before = await this.prisma.adCampaign.findUnique({ where: { id } });
    if (!before) throw new NotFoundException("Campaign not found");
    if (dto.status && dto.status !== before.status && (dto.status === CampaignStatus.ACTIVE || dto.status === CampaignStatus.PAUSED)) throw new BadRequestException("Use the activate / pause endpoints to change a campaign between ACTIVE and PAUSED");
    await this.validate({
      ...dto, dailyBudget: dto.dailyBudget === undefined ? before.dailyBudget?.toNumber() : dto.dailyBudget, totalBudget: dto.totalBudget === undefined ? before.totalBudget?.toNumber() : dto.totalBudget,
      startsAt: dto.startsAt === undefined ? before.startsAt : dto.startsAt, endsAt: dto.endsAt === undefined ? before.endsAt : dto.endsAt,
    });
    const { creativeIds, audienceRules, ...rest } = dto;
    await this.prisma.$transaction(async (tx) => {
      await tx.adCampaign.update({ where: { id }, data: { ...rest, ...(rest.name ? { name: rest.name.trim() } : {}), ...(audienceRules ? { audienceRules: toJson(audienceRules) } : {}) } as Prisma.AdCampaignUncheckedUpdateInput });
      if (creativeIds) {
        await tx.adCampaignCreative.deleteMany({ where: { campaignId: id } });
        if (creativeIds.length) await tx.adCampaignCreative.createMany({ data: creativeIds.map((creativeId, i) => ({ campaignId: id, creativeId, sortOrder: i })) });
      }
    });
    await this.audit(adminId, "CAMPAIGN_UPDATE", id, { status: before.status, dailyBudget: before.dailyBudget, totalBudget: before.totalBudget }, { fields: Object.keys(dto) });
    return this.get(id);
  }

  async activate(id: string, adminId: string) {
    const c = await this.prisma.adCampaign.findUnique({ where: { id }, include: { _count: { select: { creatives: true } } } });
    if (!c) throw new NotFoundException("Campaign not found");
    if (c.status === CampaignStatus.ACTIVE) return this.get(id);
    if (c.status === CampaignStatus.COMPLETED || c.status === CampaignStatus.CANCELLED) throw new ConflictException(`A ${c.status.toLowerCase()} campaign cannot be activated`);
    if (c._count.creatives === 0) throw new ConflictException("Attach at least one creative before activating");
    await this.prisma.adCampaign.update({ where: { id }, data: { status: CampaignStatus.ACTIVE } });
    await this.audit(adminId, "CAMPAIGN_ACTIVATE", id, { status: c.status }, { status: CampaignStatus.ACTIVE });
    return this.get(id);
  }

  async pause(id: string, adminId: string) {
    const c = await this.prisma.adCampaign.findUnique({ where: { id }, select: { status: true } });
    if (!c) throw new NotFoundException("Campaign not found");
    if (c.status === CampaignStatus.PAUSED) return this.get(id);
    if (c.status !== CampaignStatus.ACTIVE && c.status !== CampaignStatus.SCHEDULED) throw new ConflictException(`Only an active or scheduled campaign can be paused (this one is ${c.status.toLowerCase()})`);
    await this.prisma.adCampaign.update({ where: { id }, data: { status: CampaignStatus.PAUSED } });
    await this.audit(adminId, "CAMPAIGN_PAUSE", id, { status: c.status }, { status: CampaignStatus.PAUSED });
    return this.get(id);
  }

  async performance(id: string) {
    const c = await this.prisma.adCampaign.findUnique({ where: { id }, select: { impressions: true, clicks: true, conversions: true, revenue: true, spend: true } });
    if (!c) throw new NotFoundException("Campaign not found");
    const attributedOrders = await this.prisma.conversionAttribution.count({ where: { campaignId: id } });
    return { ...performanceOf(c), attributedOrders };
  }

  /** Estimated audience from the campaign's segment rules (or its ad-hoc rules). Sampled, nothing is evaluated for real. */
  async audiencePreview(id: string) {
    const c = await this.prisma.adCampaign.findUnique({ where: { id }, select: { segmentId: true, audienceRules: true, segment: { select: { name: true, rules: true, deletedAt: true } } } });
    if (!c) throw new NotFoundException("Campaign not found");
    const rules = c.segment && !c.segment.deletedAt ? c.segment.rules : hasRules(c.audienceRules) ? c.audienceRules : null;
    if (!rules) return { hasAudience: false as const, message: "No segment or audience rules are set, so the campaign targets everyone." };
    return { hasAudience: true as const, source: c.segmentId ? ("segment" as const) : ("rules" as const), segmentName: c.segment?.name ?? null, ...(await this.segments.preview(rules)) };
  }

  async exclude(id: string, dto: ExcludeCustomerDto, adminId: string) {
    if (!dto.customerId && !dto.anonymousId) throw new BadRequestException("Provide customerId or anonymousId");
    if (!(await this.prisma.adCampaign.count({ where: { id } }))) throw new NotFoundException("Campaign not found");
    if (dto.customerId && !(await this.prisma.customer.count({ where: { id: dto.customerId } }))) throw new BadRequestException("customerId does not match a customer");
    const e = await this.prisma.campaignExclusion.create({ data: { campaignId: id, customerId: dto.customerId, anonymousId: dto.anonymousId, reason: dto.reason, expiresAt: dto.expiresAt } });
    await this.audit(adminId, "CAMPAIGN_EXCLUDE", id, null, { customerId: dto.customerId, anonymousId: dto.anonymousId, reason: dto.reason });
    return e;
  }

  async exclusions(id: string) {
    if (!(await this.prisma.adCampaign.count({ where: { id } }))) throw new NotFoundException("Campaign not found");
    const rows = await this.prisma.campaignExclusion.findMany({ where: { campaignId: id }, orderBy: { createdAt: "desc" }, take: 500, include: { customer: { select: { id: true, firstName: true, lastName: true, email: true } } } });
    return rows;
  }

  private audit(adminId: string, action: string, entityId: string, before: unknown, after: unknown) {
    return this.prisma.auditLog.create({ data: { adminUserId: adminId, action, entity: "AdCampaign", entityId, before: before ? toJson(before) : undefined, after: after ? toJson(after) : undefined } });
  }
}
