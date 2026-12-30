"use client";

import { useState } from "react";
import useSWR from "swr";
import { Button, InlineLoading, InlineNotification } from "@carbon/react";
import { loadSheetData } from "@/lib/snapshot/client";
import { PageHeader } from "@/components/layout/page-header";
import { QualitySummary } from "@/components/dashboard/quality-summary";
import { SyncHistoryPanel } from "@/components/quality/sync-history-panel";
import { useDashboardStore } from "@/store/dashboard-store";
import type { SyncLog } from "@/lib/snapshot/history";

async function fetchLogs(url: string): Promise<SyncLog[]> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error("Gagal memuat riwayat");
  return res.json();
}

export default function QualityPage() {
  const profile = useDashboardStore((s) => s.profile);
  const source = useDashboardStore((s) =>
    s.sourceConnections.find((c) => c.id === s.activeSourceId),
  );
  // Riwayat dan sync hanya berlaku untuk Google Spreadsheet
  const sheetUrl = source?.url.startsWith("https://docs.google.com/spreadsheets/")
    ? source.url
    : null;

  const [isHistoryOpen, setHistoryOpen] = useState(false);
  const { data: logs = [], error, mutate } = useSWR(
    sheetUrl ? `/api/sync/history?url=${encodeURIComponent(sheetUrl)}` : null,
    fetchLogs,
  );
  const lastSuccess = logs.find((log) => log.status === "success");

  const setData = useDashboardStore((s) => s.setData);
  const [isSyncing, setSyncing] = useState(false);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  async function handleSync() {
    if (!sheetUrl) return;
    const sourceId = source?.id;
    setSyncing(true);
    setFailedUrl(null);
    try {
      const { rows, columns } = await loadSheetData(sheetUrl, { forceSync: true });
      // Jangan timpa data kalau pengguna sudah pindah sumber saat sync berjalan
      if (useDashboardStore.getState().activeSourceId === sourceId) setData(rows, columns);
    } catch {
      setFailedUrl(sheetUrl);
    } finally {
      await mutate(); // gagal pun tercatat di riwayat
      setSyncing(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <PageHeader
        title="Data Quality Overview"
        description="Ringkasan kualitas data, klasifikasi kolom, dan deteksi missing values untuk memastikan kesiapan analitik."
        breadcrumbs={[
          { label: "Data" },
          { label: "Kualitas Data", isCurrentPage: true },
        ]}
        actions={
          <>
            {isSyncing && <InlineLoading description="Menyinkronkan..." />}
            <Button size="sm" disabled={!sheetUrl || isSyncing} onClick={handleSync}>
              Sync sekarang
            </Button>
            <Button kind="tertiary" size="sm" disabled={!sheetUrl} onClick={() => setHistoryOpen(true)}>
              Riwayat sync
            </Button>
          </>
        }
      />

      <p style={{ fontSize: "0.875rem" }}>
        {!sheetUrl
          ? "Pilih sumber Google Spreadsheet di sidebar untuk melihat riwayat sync."
          : error
            ? "Riwayat sync belum bisa dimuat."
            : `Sync terakhir berhasil: ${
                lastSuccess
                  ? new Date(lastSuccess.time).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })
                  : "belum ada"
              }`}
      </p>

      {failedUrl && failedUrl === sheetUrl && (
        <InlineNotification
          kind="error"
          title="Sync gagal"
          subtitle="Data lama tetap dipakai. Cek akses spreadsheet lalu coba lagi."
          onCloseButtonClick={() => setFailedUrl(null)}
        />
      )}

      <QualitySummary profile={profile} />
      <SyncHistoryPanel open={isHistoryOpen} onClose={() => setHistoryOpen(false)} logs={logs} />
    </div>
  );
}