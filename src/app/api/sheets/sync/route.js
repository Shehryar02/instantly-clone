import { NextResponse } from 'next/server';
import { google } from 'googleapis';

export async function POST(req) {
  try {
    const { leads } = await req.json();

    if (!leads || !Array.isArray(leads) || leads.length === 0) {
      return NextResponse.json({ error: 'No leads provided to sync.' }, { status: 400 });
    }

    const auth = new google.auth.JWT({
      email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      key: process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });

    const sheets = google.sheets({ version: 'v4', auth });
    const syncedAt = new Date().toISOString();

    const rows = leads.map((lead) => [
      lead.id,
      (lead.name || '').trim(),
      (lead.business || '').trim(),
      (lead.email || '').trim().toLowerCase(),
      lead.verification || 'Unverified',
      syncedAt,
    ]);

    const response = await sheets.spreadsheets.values.append({
      spreadsheetId: process.env.GOOGLE_SHEETS_SPREADSHEET_ID,
      range: 'Leads!A:F',
      valueInputOption: 'USER_ENTERED',
      requestBody: {
        values: rows,
      },
    });

    return NextResponse.json({
      success: true,
      updatedRows: response.data.updates?.updatedRows ?? rows.length,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to sync with Google Sheets';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}