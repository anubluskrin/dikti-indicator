import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseSpreadsheetUrl } from "@/lib/spreadsheet-parser";
import { addSyncLog, type SyncLog } from "@/lib/snapshot/history";
import { saveSnapshot } from "@/lib/snapshot/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PREFIX = "https://docs.google.com/spreadsheets/";

function hasValidSecret(request: Request) {
  const secret = process.env.SYNC_SECRET;
  if (!secret) return false;
  const hash = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(request.headers.get("x-sync-secret") ?? ""), hash(secret));
}

// Hanya pesan yang kita kenal yang disimpan. Error lain bisa memuat
// password, alamat database, atau path server.
const SAFE_MESSAGES = ["Tab ", "Akses ditolak", "Tidak dapat menjangkau", "Gagal mengambil data", "Data kosong"];

function safeMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  return SAFE_MESSAGES.some((prefix) => message.startsWith(prefix))
    ? message
    : "Sync gagal karena kesalahan jaringan atau server";
}

// Riwayat yang gagal ditulis tidak boleh mengubah hasil sync.
async function record(log: SyncLog) {
  try {
    await addSyncLog(log);
  } catch (error) {
    console.error("Gagal mencatat riwayat sync:", error);
  }
}

async function syncOne(url: string, trigger: SyncLog["trigger"]) {
  try {
    const { rows, columns } = await parseSpreadsheetUrl(url);
    await saveSnapshot(url, rows, columns);
    await record({ sourceUrl: url, time: new Date().toISOString(), status: "success", trigger, rowCount: rows.length });
    return rows.length;
  } catch (error) {
    await record({ sourceUrl: url, time: new Date().toISOString(), status: "failed", trigger, message: safeMessage(error) });
    throw error;
  }
}

async function listSourceUrls() {
  const connections = await prisma.dataSourceConnection.findMany({ select: { url: true, files: true } });
  const urls: string[] = [];
  for (const connection of connections) {
    urls.push(connection.url);
    if (Array.isArray(connection.files)) {
      for (const file of connection.files) {
        const url = (file as { url?: unknown } | null)?.url;
        if (typeof url === "string") urls.push(url);
      }
    }
  }
  return [...new Set(urls.filter((url) => url.startsWith(PREFIX)))];
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);

  // Satu sumber
  if (body?.url !== undefined) {
    const url = typeof body.url === "string" ? body.url.trim() : "";
    if (!url.startsWith(PREFIX)) {
      return NextResponse.json({ error: "Parameter url tidak valid" }, { status: 400 });
    }
    try {
      const rowCount = await syncOne(url, "manual");
      return NextResponse.json({ rowCount, syncedAt: new Date().toISOString() });
    } catch (error) {
      console.error("Sync gagal:", error);
      return NextResponse.json({ error: "Sync gagal, snapshot lama tetap dipakai" }, { status: 502 });
    }
  }

  // Semua sumber
  if (!hasValidSecret(request)) {
    return NextResponse.json({ error: "Tidak diizinkan" }, { status: 401 });
  }

  try {
    const urls = await listSourceUrls();
    const failed: string[] = [];
    // Berurutan, supaya tidak membanjiri Google.
    for (const url of urls) {
      try {
        await syncOne(url, "schedule");
      } catch (error) {
        console.error("Sync gagal:", url, error);
        failed.push(url);
      }
    }
    return NextResponse.json({ total: urls.length, success: urls.length - failed.length, failed });
  } catch (error) {
    console.error("Gagal membaca daftar sumber:", error);
    return NextResponse.json({ error: "Gagal membaca daftar sumber" }, { status: 500 });
  }
}
