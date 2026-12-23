import { NextResponse } from 'next/server';
import { connection } from 'next/server';
import { getPrismaClient } from '@/lib/db/client';

export async function GET() {
  await connection();
  try {
    const prisma = getPrismaClient();
    await prisma.$queryRaw`SELECT 1`;
    const remoteRowCount = await prisma.lead.count();
    return NextResponse.json({
      connected: true,
      databaseName: 'PostgreSQL',
      remoteRowCount,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to reach PostgreSQL';
    return NextResponse.json({ connected: false, error: { code: 'database', message } }, { status: 200 });
  }
}
