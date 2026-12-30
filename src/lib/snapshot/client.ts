import { parseSpreadsheetUrl } from "@/lib/spreadsheet-parser";
import type { RawRow } from "@/types/data";

type Data = { rows: RawRow[]; columns: string[] };

export async function loadSheetData(url: string, { forceSync = false } = {}): Promise<Data> {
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