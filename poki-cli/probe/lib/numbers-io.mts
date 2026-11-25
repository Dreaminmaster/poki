import { execFileSync, spawnSync } from "node:child_process";

export interface QuoteRow {
  ref: string;
  vendor: string;
  item: string;
  amount: string;
}

export interface NumbersReadback {
  ok: boolean;
  ms: number;
  cells: {
    A2: string | null;
    B2: string | null;
    C2: string | null;
    D2: string | null;
  };
  rawStdout: string;
  stderr: string;
}

export function getFrontmostApp(): string {
  return execFileSync("lsappinfo", ["front"], { encoding: "utf8" }).trim();
}

export function getLoadSummary(): { uptime: string; cpuCount: number } {
  const uptime = execFileSync("uptime", [], { encoding: "utf8" }).trim();
  const cpuCount = Number(execFileSync("sysctl", ["-n", "hw.ncpu"], { encoding: "utf8" }).trim());
  return { uptime, cpuCount };
}

function normalizeCell(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed === "missing value") return null;
  return trimmed;
}

export function clearTargetCells(): { ok: boolean; ms: number; stderr: string } {
  const script = `
tell application id "com.apple.Numbers"
  tell table 1 of sheet 1 of document 1
    set value of cell "A2" to ""
    set value of cell "B2" to ""
    set value of cell "C2" to ""
    set value of cell "D2" to ""
  end tell
end tell`;
  const t0 = performance.now();
  const res = spawnSync("osascript", ["-e", script], { timeout: 10_000, encoding: "utf8" });
  const ms = +(performance.now() - t0).toFixed(2);
  return { ok: res.status === 0, ms, stderr: (res.stderr ?? "").trim() };
}

export function readbackNumbers(): NumbersReadback {
  const delim = "<<<CELL>>>";
  const script = `
tell application id "com.apple.Numbers"
  tell table 1 of sheet 1 of document 1
    set vA to value of cell "A2"
    set vB to value of cell "B2"
    set vC to value of cell "C2"
    set vD to value of cell "D2"
    return (vA as text) & "${delim}" & (vB as text) & "${delim}" & (vC as text) & "${delim}" & (vD as text)
  end tell
end tell`;
  const t0 = performance.now();
  const res = spawnSync("osascript", ["-e", script], { timeout: 10_000, encoding: "utf8" });
  const ms = +(performance.now() - t0).toFixed(2);
  const rawStdout = (res.stdout ?? "").trim();
  const stderr = (res.stderr ?? "").trim();
  if (res.status !== 0) {
    return {
      ok: false,
      ms,
      cells: { A2: null, B2: null, C2: null, D2: null },
      rawStdout,
      stderr,
    };
  }
  const parts = rawStdout.split(delim);
  return {
    ok: parts.length === 4,
    ms,
    cells: {
      A2: normalizeCell(parts[0] ?? ""),
      B2: normalizeCell(parts[1] ?? ""),
      C2: normalizeCell(parts[2] ?? ""),
      D2: normalizeCell(parts[3] ?? ""),
    },
    rawStdout,
    stderr,
  };
}

export function areTargetCellsEmpty(rb: NumbersReadback): boolean {
  return rb.ok && rb.cells.A2 === null && rb.cells.B2 === null && rb.cells.C2 === null && rb.cells.D2 === null;
}

export function compareRowCellByCell(rb: NumbersReadback, expected: QuoteRow) {
  const matchA2 = rb.cells.A2 === expected.ref;
  const matchB2 = rb.cells.B2 === expected.vendor;
  const matchC2 = rb.cells.C2 === expected.item;
  const actualNum = rb.cells.D2 !== null ? Number(rb.cells.D2.replace(/,/g, "")) : Number.NaN;
  const expectedNum = Number(expected.amount);
  const matchD2 =
    rb.cells.D2 !== null &&
    (rb.cells.D2 === expected.amount || (Number.isFinite(actualNum) && Math.abs(actualNum - expectedNum) < 1e-6));

  return {
    A2: { expected: expected.ref, actual: rb.cells.A2, match: matchA2 },
    B2: { expected: expected.vendor, actual: rb.cells.B2, match: matchB2 },
    C2: { expected: expected.item, actual: rb.cells.C2, match: matchC2 },
    D2: { expected: expected.amount, actual: rb.cells.D2, match: matchD2 },
    allExact: rb.ok && matchA2 && matchB2 && matchC2 && matchD2,
  };
}

function escapeAppleScriptString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export function writeWithAppleScript(row: QuoteRow): { ok: boolean; ms: number; stderr: string } {
  const numericAmount = Number(row.amount);
  const script = `
tell application id "com.apple.Numbers"
  tell table 1 of sheet 1 of document 1
    set value of cell "A2" to "${escapeAppleScriptString(row.ref)}"
    set value of cell "B2" to "${escapeAppleScriptString(row.vendor)}"
    set value of cell "C2" to "${escapeAppleScriptString(row.item)}"
    set value of cell "D2" to ${numericAmount}
  end tell
end tell`;
  const t0 = performance.now();
  const res = spawnSync("osascript", ["-e", script], { timeout: 10_000, encoding: "utf8" });
  const ms = +(performance.now() - t0).toFixed(2);
  return { ok: res.status === 0, ms, stderr: (res.stderr ?? "").trim() };
}

export function writeWithJxa(row: QuoteRow): { ok: boolean; ms: number; stderr: string } {
  const payload = JSON.stringify({
    ref: row.ref,
    vendor: row.vendor,
    item: row.item,
    amount: Number(row.amount),
  });
  const script = `
const data = ${payload};
const app = Application("com.apple.Numbers");
const table = app.documents[0].sheets[0].tables[0];
table.cells["A2"].value = data.ref;
table.cells["B2"].value = data.vendor;
table.cells["C2"].value = data.item;
table.cells["D2"].value = data.amount;
`;
  const t0 = performance.now();
  const res = spawnSync("osascript", ["-l", "JavaScript", "-e", script], { timeout: 10_000, encoding: "utf8" });
  const ms = +(performance.now() - t0).toFixed(2);
  return { ok: res.status === 0, ms, stderr: (res.stderr ?? "").trim() };
}

export function computeLatencyStats(samples: number[]) {
  if (samples.length === 0) {
    return { n: 0, minMs: null, medianMs: null, p95Ms: null, maxMs: null, meanMs: null };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  const mid = Math.floor(n / 2);
  const median = n % 2 === 1 ? sorted[mid] : +((sorted[mid - 1] + sorted[mid]) / 2).toFixed(2);
  const p95Idx = Math.min(n - 1, Math.ceil(0.95 * n) - 1);
  const mean = +(sorted.reduce((acc, v) => acc + v, 0) / n).toFixed(2);
  return {
    n,
    minMs: sorted[0],
    medianMs: median,
    p95Ms: sorted[p95Idx],
    maxMs: sorted[n - 1],
    meanMs: mean,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const cmd = process.argv[2] ?? "read";
  if (cmd === "read") {
    console.log(JSON.stringify(readbackNumbers(), null, 2));
  } else if (cmd === "clear") {
    const cleared = clearTargetCells();
    const after = readbackNumbers();
    console.log(JSON.stringify({ cleared, after, empty: areTargetCellsEmpty(after) }, null, 2));
  } else if (cmd === "verify") {
    const expected = JSON.parse(process.argv[3] ?? "{}") as QuoteRow;
    const rb = readbackNumbers();
    console.log(JSON.stringify({ readback: rb, comparison: compareRowCellByCell(rb, expected) }, null, 2));
  } else {
    console.error("Usage: bun lib/numbers-io.mjs [read|clear|verify '<json>']");
    process.exit(1);
  }
}
