"use client";

import { useState } from "react";
import { Button, ToastNotification } from "@carbon/react";
import { Renew } from "@carbon/icons-react";
import { loadSheetData } from "@/lib/snapshot/client";
import { useDashboardStore } from "@/store/dashboard-store";

type Notice = { kind: "success" | "error"; title: string; subtitle: string };

/** Sumber data yang terhubung ke tab IKU tertentu, jika ada. */
function findTabSource(tab: string) {
  const { dashboardTabConnections, sourceConnections } = useDashboardStore.getState();
  const sourceId = dashboardTabConnections.find((c) => c.dashboardTab === tab)?.sourceId;
  return sourceConnections.find((c) => c.id === sourceId);
}

/** Menarik ulang data spreadsheet milik tab IKU yang sedang dibuka, tanpa memuat ulang halaman. */
export function ReloadButton() {
  const [isReloading, setIsReloading] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const handleReload = async () => {
    const tab = useDashboardStore.getState().activeDashboardTab;
    const source = findTabSource(tab);
    if (!source) {
      setNotice({ kind: "error", title: "Reload gagal", subtitle: `${tab} belum terhubung ke sumber data.` });
      return;
    }

    setIsReloading(true);
    setNotice(null);
    try {
      // Status "loading" global sengaja tidak dipakai: data lama tetap tampil selama reload.
      const { rows, columns } = await loadSheetData(source.url, { forceSync: true });

      // Pengguna bisa saja sudah pindah tab; jangan timpa data tab lain.
      const { activeDashboardTab, setData } = useDashboardStore.getState();
      if (activeDashboardTab !== tab || findTabSource(tab)?.url !== source.url) return;

      setData(rows, columns);
      setNotice({ kind: "success", title: "Data diperbarui", subtitle: `Data ${tab} berhasil dimuat ulang.` });
    } catch {
      setNotice({ kind: "error", title: "Reload gagal", subtitle: "Data sebelumnya tetap ditampilkan." });
    } finally {
      setIsReloading(false);
    }
  };

  return (
    <>
            <Button
        size="sm"
        kind="tertiary"
        hasIconOnly
        renderIcon={Renew}
        iconDescription={isReloading ? "Memuat..." : "Reload data"}
        tooltipPosition="bottom"
        tooltipAlignment="end"
        className={isReloading ? "reload-button is-loading" : "reload-button"}
        disabled={isReloading}
        onClick={() => void handleReload()}
      />
      {notice && (
        <ToastNotification
          key={notice.title}
          kind={notice.kind}
          title={notice.title}
          subtitle={notice.subtitle}
          lowContrast
          timeout={notice.kind === "success" ? 4000 : 0}
          onClose={() => {
            setNotice(null);
            return false;
          }}
          style={{ position: "fixed", bottom: "1rem", left: "50%", transform: "translateX(-50%)", zIndex: 1200 }}
        />
      )}
    </>
  );
}
