/**
 * Where uploaded/exported marketplace reports come from. The connector only sees
 * file contents; the source can be a directory (self-hosted) or the database
 * (uploads through the UI).
 */
export interface ReportFile {
  name: string;
  /** e.g. "flipkart_ads", "meesho_orders", "meesho_inventory" */
  kind: string;
  content: string;
}

export interface ReportSource {
  list(kind: string): Promise<ReportFile[]>;
}

/** Reads every .csv/.tsv/.txt file in `<dir>/<kind>/` (or `<dir>` itself when there are no subfolders). */
export class DirectoryReportSource implements ReportSource {
  constructor(private dir: string) {}
  async list(kind: string): Promise<ReportFile[]> {
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const sub = path.join(this.dir, kind);
    const base = await fs.stat(sub).then((s) => (s.isDirectory() ? sub : this.dir)).catch(() => this.dir);
    const names = await fs.readdir(base).catch(() => [] as string[]);
    const files = names.filter((n) => /\.(csv|tsv|txt)$/i.test(n)).sort();
    return Promise.all(files.map(async (name) => ({ name, kind, content: await fs.readFile(path.join(base, name), "utf-8") })));
  }
}

export class EmptyReportSource implements ReportSource {
  async list() {
    return [];
  }
}
