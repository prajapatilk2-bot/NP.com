import { createParamDecorator, ExecutionContext, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import type { Request } from "express";
import type { AuthUser } from "../types/auth-user";

type RequestWithUser = Request & { user?: AuthUser | null };

/** The authenticated principal (customer OR admin); undefined on public routes without a token. */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser | undefined => {
  const req = ctx.switchToHttp().getRequest<RequestWithUser>();
  return req.user ?? undefined;
});

/** The authenticated CUSTOMER; 403 if an admin token is used on a customer route. */
export const CurrentCustomer = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest<RequestWithUser>();
  if (!req.user) throw new UnauthorizedException("Authentication required");
  if (req.user.type !== "customer") throw new ForbiddenException("Customer account required");
  return req.user;
});

/** Customer if the request carries a valid customer token, else undefined (guest). */
export const OptionalCustomer = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser | undefined => {
  const req = ctx.switchToHttp().getRequest<RequestWithUser>();
  return req.user && req.user.type === "customer" ? req.user : undefined;
});
