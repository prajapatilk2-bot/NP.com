import { SetMetadata } from "@nestjs/common";
import type { AdminRole } from "@nutropact/database";

export const ROLES_KEY = "roles";
export const Roles = (...roles: AdminRole[]) => SetMetadata(ROLES_KEY, roles);
