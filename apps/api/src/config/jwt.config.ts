import { registerAs } from "@nestjs/config";

export default registerAs("jwt", () => ({
  accessSecret: process.env.JWT_SECRET as string,
  accessTtlSeconds: 15 * 60,
  // Refresh tokens are opaque; this secret keys the HMAC used to store them hashed.
  refreshSecret: process.env.JWT_REFRESH_SECRET as string,
  refreshTtlDays: 30,
}));
