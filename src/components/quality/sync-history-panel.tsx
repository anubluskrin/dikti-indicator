"use client";

import { useEffect } from "react";
import { Button, Tag } from "@carbon/react";
import { Close } from "@carbon/icons-react";
import type { SyncLog } from "@/lib/snapshot/history";

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });

type Props = { open: boolean; onClose: () => void; logs: SyncLog[] };

export function SyncHistoryPanel({ open, onClose, logs }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <aside
      aria-label="Riwayat sync"
      style={{
        position: "fixed", top: "3rem", right: 0, bottom: 0,
        width: "min(24rem, 100%)", zIndex: 7000, overflowY: "auto",
        background: "#ffffff", color: "#161616",
        borderLeft: "1px solid var(--cds-border-subtle-01)",
        boxShadow: "-4px 0 12px rgba(0,0,0,0.15)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingLeft: "1rem" }}>
        <h2 style={{ fontSize: "1rem", fontWeight: 600 }}>Riwayat Sync</h2>
        <Button kind="ghost" hasIconOnly renderIcon={Close} iconDescription="Tutup" tooltipPosition="left" onClick={onClose} />
      </div>

      {logs.length === 0 ? (
        <p style={{ padding: "1rem", fontSize: "0.875rem" }}>Belum ada riwayat.</p>
      ) : (
        <ul>
          {logs.map((log, i) => (
            <li key={`${log.time}-${i}`} style={{ padding: "0.75rem 1rem", borderTop: "1px solid var(--cds-border-subtle-01)", fontSize: "0.8125rem" }}>
              <Tag type={log.status === "success" ? "green" : "red"} size="sm">
                {log.status === "success" ? "Berhasil" : "Gagal"}
              </Tag>
              <div>{formatTime(log.time)}</div>
              <div style={{ color: "var(--cds-text-secondary)" }}>
                {log.trigger === "manual" ? "Manual" : "Terjadwal"}
                {log.rowCount !== undefined && ` · ${log.rowCount} baris`}
              </div>
              {log.message && <div>{log.message}</div>}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}