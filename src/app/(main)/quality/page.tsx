"use client";

import { QualitySummary } from "@/components/dashboard/quality-summary";
import { useDashboardStore } from "@/store/dashboard-store";
import { PageHeader } from "@/components/layout/page-header";

export default function QualityPage() {
  const profile = useDashboardStore((s) => s.profile);
  const source = useDashboardStore((s) =>
    s.sourceConnections.find((c) => c.id === s.activeSourceId),
  );
  // Riwayat dan sync hanya berlaku untuk Google Spreadsheet
  const sheetUrl = source?.url.startsWith("https://docs.google.com/spreadsheets/")
    ? source.url
    : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <PageHeader
        title="Data Quality Overview"
        description="Ringkasan kualitas data, klasifikasi kolom, dan deteksi missing values untuk memastikan kesiapan analitik."
        breadcrumbs={[
          { label: "Data" },
          { label: "Kualitas Data", isCurrentPage: true },
        ]}
      />
      <p>Sumber aktif: {source?.name ?? "-"} | {sheetUrl ?? "bukan Google Spreadsheet"}</p>
      <QualitySummary profile={profile} />
    </div>
  );
}
