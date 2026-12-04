import { SetMetadata } from "@nestjs/common";

export const IS_PUBLIC_KEY = "isPublic";
/** Skips mandatory authentication. A valid token, if sent, is still read (optional auth). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
