// Must be the first import in main.ts: Prisma reads DATABASE_URL when the client is constructed.
import { config } from "dotenv";
import { resolve } from "node:path";

config({ path: resolve(process.cwd(), ".env") });
config({ path: resolve(process.cwd(), "../../.env") });
