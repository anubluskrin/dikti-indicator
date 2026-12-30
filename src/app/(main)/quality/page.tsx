"use client";

import { useState } from "react";
import useSWR from "swr";
import { Button } from "@carbon/react";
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
          <Button kind="tertiary" size="sm" disabled={!sheetUrl} onClick={() => setHistoryOpen(true)}>
            Riwayat sync
          </Button>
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

      <QualitySummary profile={profile} />
      <SyncHistoryPanel open={isHistoryOpen} onClose={() => setHistoryOpen(false)} logs={logs} />
    </div>
  );
}