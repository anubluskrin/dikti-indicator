import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

export type SyncLog = {
  sourceUrl: string;
  time: string;
  status: "success" | "failed";
  trigger: "schedule" | "manual";
  rowCount?: number;
  message?: string;
};

const DIR = path.join(process.cwd(), "data", "history");
const MAX_LOGS = 30;
const fileOf = (url: string) => path.join(DIR, `${createHash("sha256").update(url).digest("hex")}.json`);

// Penulisan diantrekan supaya dua sync bersamaan tidak saling menimpa.
let queue: Promise<unknown> = Promise.resolve();

export async function getSyncLogs(sourceUrl: string): Promise<SyncLog[]> {
  try {
    return JSON.parse(await readFile(fileOf(sourceUrl), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export function addSyncLog(log: SyncLog): Promise<void> {
  const task = queue.then(async () => {
    await mkdir(DIR, { recursive: true });
    const logs = [log, ...(await getSyncLogs(log.sourceUrl))].slice(0, MAX_LOGS);
    const file = fileOf(log.sourceUrl);
    const tmp = `${file}.${randomUUID()}.tmp`;
    await writeFile(tmp, JSON.stringify(logs));
    await rename(tmp, file);
  });
  queue = task.catch(() => {});
  return task;
}