import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaClient, AdminRole } from "@nutropact/database";
import * as bcrypt from "bcryptjs";
import { paginated, skipTake } from "../../common/dto/pagination.dto";
import { SecurityAuditService } from "../../common/security/security-audit.service";
import { BCRYPT_ROUNDS } from "../auth/auth.service";
import type { AuthUser } from "../../common/types/auth-user";
import { ADMIN_SECTIONS, type CreateAdminUserDto, type PermissionLevel, type UpdateAdminUserDto, type AdminUserQueryDto, resolvePermissions } from "./dto/admin-users.dto";

/** Fields safe to return in list/detail responses */
const ADMIN_USER_SELECT = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
  isActive: true,
  permissions: true,
  twoFaEnabled: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class AdminUsersService {
  constructor(private readonly prisma: PrismaClient, private readonly audit: SecurityAuditService) {}

  // ── list ──────────────────────────────────────────────────────────────────

  async list(query: AdminUserQueryDto) {
    const { role, search, isActive } = query;

    const where = {
      ...(role ? { role } : {}),
      ...(isActive !== undefined ? { isActive } : {}),
      ...(search
        ? {
            OR: [
              { email: { contains: search, mode: "insensitive" as const } },
              { firstName: { contains: search, mode: "insensitive" as const } },
              { lastName: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.adminUser.findMany({
        where,
        select: ADMIN_USER_SELECT,
        orderBy: { createdAt: "desc" },
        ...skipTake(query),
      }),
      this.prisma.adminUser.count({ where }),
    ]);

    return paginated(items.map((u) => this.withResolvedPermissions(u)), total, query);
  }

  // ── get one ───────────────────────────────────────────────────────────────

  async findOne(id: string) {
    const user = await this.prisma.adminUser.findUnique({ where: { id }, select: ADMIN_USER_SELECT });
    if (!user) throw new NotFoundException("Admin user not found");
    return this.withResolvedPermissions(user);
  }

  // ── create ────────────────────────────────────────────────────────────────

  async create(dto: CreateAdminUserDto, actor: AuthUser) {
    // Only SUPER_ADMIN can create SUPER_ADMIN or ADMIN users
    if ((dto.role === "SUPER_ADMIN" || dto.role === "ADMIN") && actor.role !== "SUPER_ADMIN") {
      throw new ForbiddenException("Only SUPER_ADMIN can create ADMIN or SUPER_ADMIN users");
    }

    // Validate permissions keys
    if (dto.permissions) this.validatePermissions(dto.permissions);

    const existing = await this.prisma.adminUser.findUnique({ where: { email: dto.email } });
    if (existing) throw new ConflictException("An admin user with this email already exists");

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);

    const user = await this.prisma.adminUser.create({
      data: {
        email: dto.email.toLowerCase().trim(),
        passwordHash,
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        role: dto.role,
        permissions: dto.permissions ?? undefined,
      },
      select: ADMIN_USER_SELECT,
    });

    this.audit.log("ADMIN_USER_CREATED", {
      actor: actor.id,
      actorType: "admin",
      metadata: { entity: "AdminUser", entityId: user.id, after: { email: user.email, role: user.role } },
    });

    return this.withResolvedPermissions(user);
  }

  // ── update ────────────────────────────────────────────────────────────────

  async update(id: string, dto: UpdateAdminUserDto, actor: AuthUser) {
    const target = await this.prisma.adminUser.findUnique({ where: { id }, select: { role: true, email: true } });
    if (!target) throw new NotFoundException("Admin user not found");

    // Cannot edit a SUPER_ADMIN unless you are SUPER_ADMIN
    if (target.role === "SUPER_ADMIN" && actor.role !== "SUPER_ADMIN") {
      throw new ForbiddenException("Only SUPER_ADMIN can edit another SUPER_ADMIN");
    }

    // Cannot elevate to SUPER_ADMIN or ADMIN unless you are SUPER_ADMIN
    if ((dto.role === "SUPER_ADMIN" || dto.role === "ADMIN") && actor.role !== "SUPER_ADMIN") {
      throw new ForbiddenException("Only SUPER_ADMIN can assign ADMIN or SUPER_ADMIN role");
    }

    // Cannot demote the last active SUPER_ADMIN
    if (dto.role && dto.role !== "SUPER_ADMIN" && target.role === "SUPER_ADMIN") {
      const superAdminCount = await this.prisma.adminUser.count({ where: { role: "SUPER_ADMIN", isActive: true } });
      if (superAdminCount <= 1) throw new BadRequestException("Cannot demote the last active SUPER_ADMIN");
    }

    if (dto.permissions !== undefined && dto.permissions !== null) {
      this.validatePermissions(dto.permissions);
    }

    const updateData: Record<string, unknown> = {};
    if (dto.firstName !== undefined) updateData.firstName = dto.firstName.trim();
    if (dto.lastName !== undefined) updateData.lastName = dto.lastName.trim();
    if (dto.role !== undefined) updateData.role = dto.role;
    if (dto.isActive !== undefined) updateData.isActive = dto.isActive;
    if (dto.permissions !== undefined) updateData.permissions = dto.permissions; // null resets to role defaults
    if (dto.password !== undefined) updateData.passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);

    const user = await this.prisma.adminUser.update({
      where: { id },
      data: updateData,
      select: ADMIN_USER_SELECT,
    });

    this.audit.log("ADMIN_USER_UPDATED", {
      actor: actor.id,
      actorType: "admin",
      metadata: { entity: "AdminUser", entityId: id, after: { email: user.email, role: user.role, isActive: user.isActive } },
    });

    return this.withResolvedPermissions(user);
  }

  // ── deactivate / reactivate ───────────────────────────────────────────────

  async toggleActive(id: string, active: boolean, actor: AuthUser) {
    // Cannot deactivate yourself
    if (id === actor.id) throw new BadRequestException("Cannot deactivate your own account");

    const target = await this.prisma.adminUser.findUnique({ where: { id }, select: { role: true, isActive: true } });
    if (!target) throw new NotFoundException("Admin user not found");

    if (target.role === "SUPER_ADMIN") {
      const activeSuperAdmins = await this.prisma.adminUser.count({ where: { role: "SUPER_ADMIN", isActive: true } });
      if (!active && activeSuperAdmins <= 1) {
        throw new BadRequestException("Cannot deactivate the last active SUPER_ADMIN");
      }
    }

    const user = await this.prisma.adminUser.update({
      where: { id },
      data: { isActive: active },
      select: ADMIN_USER_SELECT,
    });

    this.audit.log(active ? "ADMIN_USER_ACTIVATED" : "ADMIN_USER_DEACTIVATED", {
      actor: actor.id,
      actorType: "admin",
      metadata: { entity: "AdminUser", entityId: id },
    });

    return this.withResolvedPermissions(user);
  }

  // ── delete ────────────────────────────────────────────────────────────────

  async remove(id: string, actor: AuthUser) {
    if (id === actor.id) throw new BadRequestException("Cannot delete your own account");

    const target = await this.prisma.adminUser.findUnique({ where: { id }, select: { role: true, email: true } });
    if (!target) throw new NotFoundException("Admin user not found");

    if (target.role === "SUPER_ADMIN") {
      const count = await this.prisma.adminUser.count({ where: { role: "SUPER_ADMIN" } });
      if (count <= 1) throw new BadRequestException("Cannot delete the last SUPER_ADMIN");
    }

    // Nullify audit logs (FK is SetNull) then delete
    await this.prisma.adminUser.delete({ where: { id } });

    this.audit.log("ADMIN_USER_DELETED", {
      actor: actor.id,
      actorType: "admin",
      metadata: { entity: "AdminUser", entityId: id, deleted: { email: target.email, role: target.role } },
    });

    return { success: true };
  }

  // ── helpers ───────────────────────────────────────────────────────────────

  /** Attach resolved (effective) permissions to a user object. */
  private withResolvedPermissions<T extends { role: AdminRole; permissions: unknown }>(user: T) {
    const customPerms = user.permissions as Record<string, string> | null | undefined;
    return {
      ...user,
      resolvedPermissions: resolvePermissions(user.role, customPerms),
    };
  }

  /** Validate that custom permission keys are valid sections and values are valid levels. */
  private validatePermissions(perms: Record<string, PermissionLevel>) {
    const validLevels = new Set<string>(["write", "read", "none"]);
    const validSections = new Set<string>(ADMIN_SECTIONS);

    for (const [key, value] of Object.entries(perms)) {
      if (!validSections.has(key)) {
        throw new BadRequestException(`Invalid section: "${key}". Valid sections: ${ADMIN_SECTIONS.join(", ")}`);
      }
      if (!validLevels.has(value)) {
        throw new BadRequestException(`Invalid permission level: "${value}". Use "write", "read", or "none"`);
      }
    }
  }
}
