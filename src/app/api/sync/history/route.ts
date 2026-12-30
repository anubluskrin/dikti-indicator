import { NextResponse } from "next/server";
import { getSyncLogs } from "@/lib/snapshot/history";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PREFIX = "https://docs.google.com/spreadsheets/";

export async function GET(request: Request) {
  const url = new URL(request.url).searchParams.get("url")?.trim() ?? "";
  if (!url.startsWith(PREFIX)) {
    return NextResponse.json({ error: "Parameter url tidak valid" }, { status: 400 });
  }
  try {
    // Sudah terbatas 30 catatan, terbaru di atas.
    return NextResponse.json(await getSyncLogs(url));
  } catch (error) {
    console.error("Gagal membaca riwayat sync:", error);
    return NextResponse.json({ error: "Gagal membaca riwayat" }, { status: 500 });
  }
}
