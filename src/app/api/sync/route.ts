import { NextResponse } from "next/server";
import { parseSpreadsheetUrl } from "@/lib/spreadsheet-parser";
import { saveSnapshot } from "@/lib/snapshot/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const url = typeof body?.url === "string" ? body.url.trim() : "";

  if (!url.startsWith("https://docs.google.com/spreadsheets/")) {
    return NextResponse.json({ error: "Parameter url tidak valid" }, { status: 400 });
  }

  try {
    const { rows, columns } = await parseSpreadsheetUrl(url);
    await saveSnapshot(url, rows, columns);
    return NextResponse.json({ rowCount: rows.length, syncedAt: new Date().toISOString() });
  } catch (error) {
    console.error("Sync gagal:", error);
    return NextResponse.json({ error: "Sync gagal, snapshot lama tetap dipakai" }, { status: 502 });
  }
}