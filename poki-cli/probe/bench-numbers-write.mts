import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { loadComputerUseConfig } from "@injaneity/pi-computer-use/src/config.ts";
import { executeAct, executeFind, executeObserve, shutdownComputerUseSession } from "@injaneity/pi-computer-use/src/bridge.ts";
import {
  areTargetCellsEmpty,
  clearTargetCells,
  compareRowCellByCell,
  computeLatencyStats,
  getFrontmostApp,
  getLoadSummary,
  readbackNumbers,
  writeWithAppleScript,
  writeWithJxa,
  type QuoteRow,
} from "./lib/numbers-io.mts";

process.env.PI_COMPUTER_USE_HEADLESS = "1";
process.env.PI_COMPUTER_USE_CURSOR_OVERLAY = "0";
loadComputerUseConfig(process.cwd());

const mockCtx: any = {
  cwd: process.cwd(),
  hasUI: false,
  ui: { notify: () => {}, select: async () => "Cancel" },
  sessionManager: { getBranch: () => [] },
};

interface ManifestEntry extends QuoteRow {
  index: number;
  file: string;
  date: string;
}

const manifest: ManifestEntry[] = JSON.parse(readFileSync(path.resolve("fixtures/quotes-manifest.json"), "utf8"));
const numbersDocPath = path.resolve("fixtures/quotes-demo.numbers");

async function ensureNumbersDocumentOpen() {
  let roots = await executeFind("f_num_init", { bundleId: "com.apple.Numbers" }, undefined, undefined, mockCtx);
  let wins = (roots.details as any)?.windows ?? [];
  let docWin = wins.find((w: any) => String(w.windowTitle ?? "").includes("quotes-demo"));
  if (!docWin) {
    execFileSync("open", ["-g", "-b", "com.apple.Numbers", numbersDocPath]);
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 200));
      roots = await executeFind("f_num_wait", { bundleId: "com.apple.Numbers" }, undefined, undefined, mockCtx);
      wins = (roots.details as any)?.windows ?? [];
      docWin = wins.find((w: any) => String(w.windowTitle ?? "").includes("quotes-demo"));
      if (docWin) break;
    }
  }
  if (!docWin) throw new Error("Failed to locate quotes-demo.numbers window in Numbers");
  return docWin;
}

function findLargestScrollArea(outlineRoot: any): any {
  const flat: any[] = [];
  const walk = (node: any) => {
    if (!node) return;
    flat.push(node);
    for (const child of node.children ?? []) walk(child);
  };
  walk(outlineRoot);
  return flat
    .filter((n) => n.role === "AXScrollArea")
    .sort((a, b) => b.rect.w * b.rect.h - a.rect.w * a.rect.h)[0];
}

async function runActUiSetText(docWindowRef: string, row: QuoteRow) {
  const t0 = performance.now();
  const obs = await executeObserve("o_st", { root: docWindowRef, mode: "semantic" }, undefined, undefined, mockCtx);
  const stateId = (obs.details as any).capture.stateId;
  const canvas = findLargestScrollArea((obs.details as any).outline.root);
  if (!canvas) {
    return { ok: false, ms: +(performance.now() - t0).toFixed(2), detail: "canvas_not_found" };
  }
  const res = await executeAct(
    "a_st",
    {
      stateId,
      actions: [{ action: "setText", ref: canvas.ref, text: row.ref }],
    },
    undefined,
    undefined,
    mockCtx,
  );
  const ms = +(performance.now() - t0).toFixed(2);
  const execution = (res.details as any)?.execution;
  const firstStep = execution?.steps?.[0];
  return {
    ok: execution?.outcome === "worked",
    ms,
    outcome: execution?.outcome ?? "unknown",
    delivery: firstStep?.delivery ?? firstStep?.deliveryPolicy ?? "unknown",
    errorCode: firstStep?.error?.code ?? null,
    errorMessage: firstStep?.error?.message ?? null,
  };
}

async function runActUiClickTypeText(docWindowRef: string, row: QuoteRow) {
  const t0 = performance.now();
  const obs = await executeObserve("o_tt", { root: docWindowRef, mode: "visual" }, undefined, undefined, mockCtx);
  const stateId = (obs.details as any).capture.stateId;
  const canvas = findLargestScrollArea((obs.details as any).outline.root);
  const hdrRef = canvas?.text?.find((t: any) => String(t.string).includes("Reference"));
  const hdrUsd = canvas?.text?.find((t: any) => String(t.string).includes("Quote USD"));
  const baseY = hdrRef ? Math.round(hdrRef.rect.y + hdrRef.rect.h + 15) : 255;
  const colXs = hdrRef && hdrUsd
    ? [
        Math.round(hdrRef.rect.x + 25),
        Math.round(hdrRef.rect.x + hdrRef.rect.w + 30),
        Math.round((hdrRef.rect.x + hdrRef.rect.w + hdrUsd.rect.x) / 2),
        Math.round(hdrUsd.rect.x + 30),
      ]
    : [81, 165, 225, 295];
  const values = [row.ref, row.vendor, row.item, row.amount];
  const actions: any[] = [];
  for (let i = 0; i < 4; i++) {
    actions.push({ action: "click", x: colXs[i], y: baseY, clickCount: 2 });
    actions.push({ action: "typeText", x: colXs[i], y: baseY, text: values[i] });
    actions.push({ action: "keypress", x: colXs[i], y: baseY, keys: ["Return"] });
  }
  const res = await executeAct("a_tt", { stateId, actions }, undefined, undefined, mockCtx);
  const ms = +(performance.now() - t0).toFixed(2);
  const execution = (res.details as any)?.execution;
  return {
    ok: execution?.outcome === "worked",
    ms,
    outcome: execution?.outcome ?? "unknown",
    escalatedToForeground: Boolean(execution?.escalatedToForeground),
    stepCount: execution?.actionCount ?? actions.length,
    delivery: execution?.steps?.[0]?.delivery ?? "unknown",
    errorCode: execution?.steps?.find((s: any) => s.error)?.error?.code ?? null,
  };
}

type MethodName = "applescript" | "jxa" | "act_ui_setText" | "act_ui_click_typeText";

async function main() {
  const loadBefore = getLoadSummary();
  const docWin = await ensureNumbersDocumentOpen();
  const records: Record<MethodName, any[]> = {
    applescript: [],
    jxa: [],
    act_ui_setText: [],
    act_ui_click_typeText: [],
  };

  // Interleave all 4 methods on every trial index (rotating start order each round)
  const methodOrder: MethodName[] = ["applescript", "jxa", "act_ui_setText", "act_ui_click_typeText"];

  for (let i = 0; i < manifest.length; i++) {
    const fixture = manifest[i];
    const rotated = methodOrder.map((_, idx) => methodOrder[(idx + i) % methodOrder.length]);

    for (const method of rotated) {
      const clearRes = clearTargetCells();
      const preReadback = readbackNumbers();
      const preEmpty = areTargetCellsEmpty(preReadback);
      if (!clearRes.ok || !preEmpty) {
        throw new Error(`Pre-clear verification failed before trial ${fixture.index} (${method}): ${JSON.stringify(preReadback)}`);
      }

      const frontBefore = getFrontmostApp();
      let writeResult: any;
      if (method === "applescript") {
        writeResult = writeWithAppleScript(fixture);
      } else if (method === "jxa") {
        writeResult = writeWithJxa(fixture);
      } else if (method === "act_ui_setText") {
        writeResult = await runActUiSetText(docWin.windowRef, fixture);
      } else {
        writeResult = await runActUiClickTypeText(docWin.windowRef, fixture);
      }
      const frontAfter = getFrontmostApp();
      const postReadback = readbackNumbers();
      const comparison = compareRowCellByCell(postReadback, fixture);

      records[method].push({
        trial: fixture.index,
        fixtureFile: fixture.file,
        expected: {
          ref: fixture.ref,
          vendor: fixture.vendor,
          item: fixture.item,
          amount: fixture.amount,
        },
        preClearVerifiedEmpty: preEmpty,
        writeMs: writeResult.ms,
        writeReportedOk: Boolean(writeResult.ok),
        writeMeta: writeResult,
        frontBefore,
        frontAfter,
        focusPreserved: frontBefore === frontAfter,
        readbackMs: postReadback.ms,
        readbackCells: postReadback.cells,
        cellComparison: comparison,
        allCellsExactMatch: comparison.allExact,
      });
    }
  }

  const loadAfter = getLoadSummary();

  const summary: Record<string, any> = {};
  for (const method of methodOrder) {
    const runs = records[method];
    const latencies = runs.map((r) => r.writeMs);
    const exactMatchCount = runs.filter((r) => r.allCellsExactMatch).length;
    const reportedOkCount = runs.filter((r) => r.writeReportedOk).length;
    const focusPreservedCount = runs.filter((r) => r.focusPreserved).length;
    const preClearCount = runs.filter((r) => r.preClearVerifiedEmpty).length;
    summary[method] = {
      runs: runs.length,
      preClearVerifiedEmptyCount: preClearCount,
      writeReportedOkCount: reportedOkCount,
      allCellsExactMatchCount: exactMatchCount,
      focusPreservedCount,
      latency: computeLatencyStats(latencies),
    };
  }

  const output = {
    benchmark: "numbers_write_comparison",
    timestamp: new Date().toISOString(),
    config: {
      headless: true,
      cursorOverlay: false,
      interleaved: true,
      targetApp: "com.apple.Numbers",
      targetCells: ["A2", "B2", "C2", "D2"],
    },
    machineLoad: { before: loadBefore, after: loadAfter },
    summary,
    records,
  };

  const outPath = path.resolve("results/numbers-write-benchmark.json");
  writeFileSync(outPath, JSON.stringify(output, null, 2) + "\n", "utf8");
  console.log("=== Numbers Write Benchmark Summary ===");
  console.log(JSON.stringify(summary, null, 2));
  console.log("Saved raw records to:", outPath);

  await shutdownComputerUseSession();
}

main().catch(async (err) => {
  console.error("BENCHMARK FAILED:", err);
  await shutdownComputerUseSession().catch(() => {});
  process.exit(1);
});
