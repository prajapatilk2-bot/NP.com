import { Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PassportStrategy } from "@nestjs/passport";
import { PrismaClient } from "@nutropact/database";
import { ExtractJwt, Strategy } from "passport-jwt";
import type { AuthUser, JwtPayload } from "../../common/types/auth-user";

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(config: ConfigService, private readonly prisma: PrismaClient) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>("jwt.accessSecret"),
      algorithms: ["HS256"],
    });
  }

  /** Re-checks the account on every request so deactivation / role changes apply immediately. */
  async validate(payload: JwtPayload): Promise<AuthUser> {
    if (payload.scope) throw new UnauthorizedException("Invalid token"); // e.g. totp_pending temp tokens can't call the API
    if (payload.type === "admin") {
      const admin = await this.prisma.adminUser.findUnique({ where: { id: payload.sub }, select: { id: true, email: true, role: true, isActive: true, twoFaEnabled: true } });
      if (!admin || !admin.isActive) throw new UnauthorizedException("Account is disabled");
      return { id: admin.id, email: admin.email, type: "admin", role: admin.role, twoFaEnabled: admin.twoFaEnabled, mfa: payload.mfa === true };
    }
    const customer = await this.prisma.customer.findUnique({ where: { id: payload.sub }, select: { id: true, email: true, isActive: true } });
    if (!customer || !customer.isActive) throw new UnauthorizedException("Account is disabled");
    return { id: customer.id, email: customer.email, type: "customer" };
  }
}
