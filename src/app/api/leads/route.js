import { NextResponse } from 'next/server';
import { getSharedRepository } from '@/lib/sheets/repository';

export async function GET() {
  try {
    const repo = getSharedRepository();
    const leads = await repo.getAll('leads');
    return NextResponse.json({ leads });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load leads from Google Sheets' },
      { status: 500 }
    );
  }
}
