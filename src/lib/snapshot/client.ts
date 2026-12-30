import { parseSpreadsheetUrl } from "@/lib/spreadsheet-parser";
import type { RawRow } from "@/types/data";

type Data = { rows: RawRow[]; columns: string[] };

// Permintaan yang sama dan masih berjalan dipakai bersama, supaya tidak dikirim dua kali.
const pending = new Map<string, Promise<Data>>();

export function loadSheetData(url: string, { forceSync = false } = {}): Promise<Data> {
  const key = `${forceSync}:${url}`;
  let request = pending.get(key);
  if (!request) {
    request = fetchSheetData(url, forceSync).finally(() => pending.delete(key));
    pending.set(key, request);
  }
  return request;
}

async function fetchSheetData(url: string, forceSync: boolean): Promise<Data> {
  // Selain Google Spreadsheet, pakai cara lama.
  if (!url.startsWith("https://docs.google.com/spreadsheets/")) return parseSpreadsheetUrl(url);

  const read = () => fetch(`/api/snapshot?url=${encodeURIComponent(url)}`);
  let response = forceSync ? null : await read();

  if (!response || response.status === 404) {
    const sync = await fetch("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    if (!sync.ok) throw new Error("Sync spreadsheet gagal");
    response = await read();
  }

  if (!response.ok) throw new Error("Gagal membaca snapshot");
  return response.json();
}