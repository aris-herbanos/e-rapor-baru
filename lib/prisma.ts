import { PrismaClient } from "../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  pool: Pool | undefined;
};

const pool =
  globalForPrisma.pool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 2,
    idleTimeoutMillis: 1_000,
    connectionTimeoutMillis: 10_000,
    // Vercel can suspend an instance before pg's idle timer fires.
    ...(process.env.VERCEL === "1" && { maxUses: 1 }),
  });

globalForPrisma.pool = pool;

const adapter = new PrismaPg(pool);

const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter,
  });

globalForPrisma.prisma = prisma;

export { prisma };

export default prisma;