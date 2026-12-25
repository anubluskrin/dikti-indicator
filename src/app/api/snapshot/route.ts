import { NextResponse } from "next/server";
import { getSnapshot } from "@/lib/snapshot/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url).searchParams.get("url");

  if (!url?.startsWith("https://docs.google.com/spreadsheets/")) {
    return NextResponse.json({ error: "Parameter url tidak valid" }, { status: 400 });
  }

  const snapshot = await getSnapshot(url);
  if (!snapshot) {
    return NextResponse.json({ error: "Snapshot belum ada" }, { status: 404 });
  }

  return NextResponse.json(snapshot);
}