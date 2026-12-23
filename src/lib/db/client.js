import { PrismaClient } from '@prisma/client';
import { getEnv } from '../env.js';
import { assertLiveProviderAllowed } from '../runtime-safety.js';

const globalForPrisma = globalThis;

export function getPrismaClient() {
  assertLiveProviderAllowed();
  getEnv();
  if (!globalForPrisma.__outreachflowPrisma) {
    globalForPrisma.__outreachflowPrisma = new PrismaClient();
  }
  return globalForPrisma.__outreachflowPrisma;
}
