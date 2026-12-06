import { CanActivate, ExecutionContext, Injectable, NotFoundException, SetMetadata } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PrismaClient } from "@nutropact/database";
import type { Request } from "express";
import type { AuthUser } from "../types/auth-user";
import { SecurityAuditService } from "./security-audit.service";

export type OwnedResource = "order" | "address";
export const OWNS_KEY = "ownsResource";
/** Marks a route whose :param addresses a customer-owned resource. Use together with `@UseGuards(OwnershipGuard)`. */
export const Owns = (resource: OwnedResource) => SetMetadata(OWNS_KEY, resource);

/**
 * IDOR protection. For a customer principal the resource must exist AND belong to them; otherwise **404** (never 403,
 * so existence isn't revealed). A resource that exists but belongs to someone else logs IDOR_ATTEMPT.
 */
@Injectable()
export class OwnershipGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly prisma: PrismaClient, private readonly audit: SecurityAuditService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const resource = this.reflector.getAllAndOverride<OwnedResource | undefined>(OWNS_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!resource) return true;
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser | null }>();
    const user = req.user;
    if (!user || user.type !== "customer") return true; // CurrentCustomer / auth guards produce 401/403
    let ownerId: string | null | undefined;
    let found = false;
    if (resource === "order") {
      const orderNumber = String(req.params.orderNumber ?? req.params.id ?? "");
      const o = await this.prisma.order.findFirst({ where: { orderNumber }, select: { customerId: true } });
      found = !!o; ownerId = o?.customerId;
    } else {
      const a = await this.prisma.customerAddress.findUnique({ where: { id: String(req.params.id ?? "") }, select: { customerId: true } });
      found = !!a; ownerId = a?.customerId;
    }
    if (found && ownerId !== user.id) {
      this.audit.log("IDOR_ATTEMPT", { actor: user.id, actorType: "customer", ip: req.ip, metadata: { resource, path: req.path } });
    }
    if (!found || ownerId !== user.id) throw new NotFoundException(`${resource === "order" ? "Order" : "Address"} not found`);
    return true;
  }
}
