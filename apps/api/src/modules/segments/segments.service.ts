import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";

const AUTO_MANAGED_MSG = "Auto-managed segments are rebuilt nightly by the predictive engine; their name, rules and members cannot be edited";
import { PrismaClient } from "@nutropact/database";
import { paginated, skipTake, type PaginationDto } from "../../common/dto/pagination.dto";
import { toJson } from "../../common/utils/json.util";
import type { CreateSegmentDto, UpdateSegmentDto } from "./dto/segment.dto";
import { validateRules } from "./segments.rules";

@Injectable()
export class SegmentsService {
  constructor(private readonly prisma: PrismaClient) {}

  list() {
    return this.prisma.customerSegment.findMany({ where: { deletedAt: null }, orderBy: { createdAt: "desc" } });
  }

  async get(id: string) {
    const s = await this.prisma.customerSegment.findFirst({ where: { id, deletedAt: null } });
    if (!s) throw new NotFoundException("Segment not found");
    return s;
  }

  async create(dto: CreateSegmentDto, adminId: string) {
    validateRules(dto.rules);
    const s = await this.prisma.customerSegment.create({ data: { name: dto.name.trim(), description: dto.description, rules: toJson(dto.rules), isActive: dto.isActive ?? true } });
    await this.audit(adminId, "SEGMENT_CREATE", s.id, null, { name: s.name, rules: s.rules });
    return s;
  }

  async update(id: string, dto: UpdateSegmentDto, adminId: string) {
    const before = await this.get(id);
    if (before.isAutoManaged && (dto.name !== undefined || dto.description !== undefined || dto.rules)) throw new ConflictException(AUTO_MANAGED_MSG);
    if (dto.rules) validateRules(dto.rules);
    const s = await this.prisma.customerSegment.update({
      where: { id },
      data: { ...(dto.name !== undefined ? { name: dto.name.trim() } : {}), ...(dto.description !== undefined ? { description: dto.description } : {}), ...(dto.rules ? { rules: toJson(dto.rules) } : {}), ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}) },
    });
    await this.audit(adminId, "SEGMENT_UPDATE", id, { name: before.name, rules: before.rules, isActive: before.isActive }, { name: s.name, rules: s.rules, isActive: s.isActive });
    return s;
  }

  /** Soft delete: hidden from every endpoint, memberships kept. */
  async remove(id: string, adminId: string) {
    const before = await this.get(id);
    if (before.isAutoManaged) throw new ConflictException(AUTO_MANAGED_MSG);
    await this.prisma.customerSegment.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
    await this.audit(adminId, "SEGMENT_DELETE", id, { name: before.name }, null);
    return { success: true };
  }

  async members(id: string, q: PaginationDto) {
    await this.get(id);
    const where = { segmentId: id, isActive: true };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.customerSegmentMembership.findMany({ where, ...skipTake(q), orderBy: { joinedAt: "desc" }, select: { joinedAt: true, customer: { select: { id: true, firstName: true, lastName: true, email: true } } } }),
      this.prisma.customerSegmentMembership.count({ where }),
    ]);
    return paginated(rows, total, q);
  }

  private audit(adminId: string, action: string, entityId: string, before: unknown, after: unknown) {
    return this.prisma.auditLog.create({ data: { adminUserId: adminId, action, entity: "CustomerSegment", entityId, before: before ? toJson(before) : undefined, after: after ? toJson(after) : undefined } });
  }
}
