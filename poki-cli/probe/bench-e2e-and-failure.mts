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
const viewerAppPath = path.resolve(".build/DemoMailViewer.app");
const writerChoice = (process.argv.find((a) => a.startsWith("--writer="))?.split("=")[1] ?? "applescript") as "applescript" | "jxa";

function extractAllTextFromOutline(root: any): string {
  const chunks: string[] = [];
  const walk = (node: any) => {
    if (!node) return;
    for (const key of ["title", "description", "value"]) {
      if (typeof node[key] === "string" && node[key].trim()) chunks.push(node[key]);
    }
    for (const child of node.children ?? []) walk(child);
  };
  walk(root);
  return chunks.join("\n");
}

function parseQuoteFields(text: string): QuoteRow | null {
  const ref = text.match(/Reference:\s*(QT-\d+)/)?.[1];
  const vendor = text.match(/Vendor:\s*(.+)/)?.[1]?.trim();
  const item = text.match(/Item:\s*(.+)/)?.[1]?.trim();
  const amount = text.match(/Quote Amount:\s*USD\s*([0-9]+(?:\.[0-9]+)?)/)?.[1];
  if (!ref || !vendor || !item || !amount) return null;
  return { ref, vendor, item, amount };
}

function findCloseButton(root: any): any {
  const flat: any[] = [];
  const walk = (n: any) => {
    if (!n) return;
    flat.push(n);
    for (const c of n.children ?? []) walk(c);
  };
  walk(root);
  return flat.find((n) => n.subrole === "AXCloseButton");
}

async function ensureNumbersOpen() {
  let r = await executeFind("f_num", { bundleId: "com.apple.Numbers" }, undefined, undefined, mockCtx);
  let docWin = ((r.details as any)?.windows ?? []).find((w: any) => String(w.windowTitle ?? "").includes("quotes-demo"));
  if (!docWin) {
    execFileSync("open", ["-g", "-b", "com.apple.Numbers", numbersDocPath]);
    for (let i = 0; i < 30; i++) {
      await new Promise((res) => setTimeout(res, 200));
      r = await executeFind("f_num_w", { bundleId: "com.apple.Numbers" }, undefined, undefined, mockCtx);
      docWin = ((r.details as any)?.windows ?? []).find((w: any) => String(w.windowTitle ?? "").includes("quotes-demo"));
      if (docWin) break;
    }
  }
  if (!docWin) throw new Error("Numbers document window not found");
  return docWin;
}

async function openDemoEmailWindow(emlAbsPath: string) {
  const t0 = performance.now();
  execFileSync("open", ["-g", "-n", viewerAppPath, "--args", emlAbsPath]);
  let win: any = null;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 80));
    const r = await executeFind("f_dmv_open", { bundleId: "com.poki.demo-mail-viewer" }, undefined, undefined, mockCtx);
    win = (r.details as any)?.windows?.[0];
    if (win) break;
  }
  const openMs = +(performance.now() - t0).toFixed(2);
  if (!win) throw new Error(`DemoMailViewer did not appear for ${emlAbsPath}`);
  return { win, openMs };
}

async function closeAllDemoEmailWindows() {
  const r = await executeFind("f_dmv_all", { bundleId: "com.poki.demo-mail-viewer" }, undefined, undefined, mockCtx);
  const wins = (r.details as any)?.windows ?? [];
  for (const w of wins) {
    if (w.pid) {
      try {
        process.kill(w.pid, "SIGTERM");
      } catch {}
    }
  }
  await new Promise((res) => setTimeout(res, 250));
}

async function transferOnce(writer: "applescript" | "jxa", options?: { closeAfterFind?: boolean; skipWriteToSimulateEmptyReadback?: boolean }) {
  const tTotal0 = performance.now();
  let blindClickReplays = 0;

  // Step 1: Discover demo email window via pi-computer-use find_roots
  const tFind0 = performance.now();
  const findRes = await executeFind("e2e_find", { bundleId: "com.poki.demo-mail-viewer" }, undefined, undefined, mockCtx);
  const findMs = +(performance.now() - tFind0).toFixed(2);
  const emailWin = (findRes.details as any)?.windows?.[0];
  if (!emailWin) {
    return {
      ok: false,
      errorCode: "email_window_not_found",
      errorMessage: "Demo email window is closed or missing; aborted without writing.",
      blindClickReplays,
      totalMs: +(performance.now() - tTotal0).toFixed(2),
      timings: { findMs, observeMs: null, writeMs: null, readbackMs: null },
      parsed: null,
      readback: readbackNumbers(),
    };
  }

  // Optional failure injection: close the window right after find_roots and before observe_ui
  if (options?.closeAfterFind) {
    try {
      process.kill(emailWin.pid, "SIGTERM");
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }

  // Step 2: Observe demo email window semantically via pi-computer-use
  const tObs0 = performance.now();
  let obsRes: any;
  try {
    obsRes = await executeObserve("e2e_obs", { root: emailWin.windowRef, mode: "semantic" }, undefined, undefined, mockCtx);
  } catch (err: any) {
    return {
      ok: false,
      errorCode: "email_window_closed_before_observe",
      errorMessage: err instanceof Error ? err.message : String(err),
      blindClickReplays,
      totalMs: +(performance.now() - tTotal0).toFixed(2),
      timings: { findMs, observeMs: +(performance.now() - tObs0).toFixed(2), writeMs: null, readbackMs: null },
      parsed: null,
      readback: readbackNumbers(),
    };
  }
  const observeMs = +(performance.now() - tObs0).toFixed(2);

  // Step 3: Parse quote fields from semantic AX outline
  const text = extractAllTextFromOutline((obsRes.details as any).outline.root);
  const parsed = parseQuoteFields(text);
  if (!parsed) {
    return {
      ok: false,
      errorCode: "email_parse_failed",
      errorMessage: "Could not extract all 4 quote fields from observed email outline; aborted without writing.",
      blindClickReplays,
      totalMs: +(performance.now() - tTotal0).toFixed(2),
      timings: { findMs, observeMs, writeMs: null, readbackMs: null },
      parsed: null,
      readback: readbackNumbers(),
    };
  }

  // Step 4: Write parsed quote to Numbers via recommended writer
  let writeRes = { ok: true, ms: 0, stderr: "" };
  if (!options?.skipWriteToSimulateEmptyReadback) {
    writeRes = writer === "jxa" ? writeWithJxa(parsed) : writeWithAppleScript(parsed);
    if (!writeRes.ok) {
      return {
        ok: false,
        errorCode: "numbers_write_failed",
        errorMessage: writeRes.stderr || "Numbers write exited non-zero",
        blindClickReplays,
        totalMs: +(performance.now() - tTotal0).toFixed(2),
        timings: { findMs, observeMs, writeMs: writeRes.ms, readbackMs: null },
        parsed,
        readback: readbackNumbers(),
      };
    }
  }

  // Step 5: Independent readback verification
  const rb = readbackNumbers();
  const comparison = compareRowCellByCell(rb, parsed);
  const totalMs = +(performance.now() - tTotal0).toFixed(2);

  if (!comparison.allExact) {
    return {
      ok: false,
      errorCode: areTargetCellsEmpty(rb) ? "readback_empty" : "readback_mismatch",
      errorMessage: areTargetCellsEmpty(rb)
        ? "Numbers target cells read back empty after write; reported failure honestly."
        : "Numbers target cells did not match expected quote values.",
      blindClickReplays,
      totalMs,
      timings: { findMs, observeMs, writeMs: writeRes.ms, readbackMs: rb.ms },
      parsed,
      readback: rb,
      comparison,
    };
  }

  return {
    ok: true,
    errorCode: null,
    errorMessage: null,
    blindClickReplays,
    totalMs,
    timings: { findMs, observeMs, writeMs: writeRes.ms, readbackMs: rb.ms },
    parsed,
    readback: rb,
    comparison,
  };
}

async function main() {
  const loadBefore = getLoadSummary();
  await ensureNumbersOpen();
  await closeAllDemoEmailWindows();

  const e2eRuns: any[] = [];

  for (const fixture of manifest) {
    const clearRes = clearTargetCells();
    const preRb = readbackNumbers();
    const preEmpty = areTargetCellsEmpty(preRb);
    if (!clearRes.ok || !preEmpty) {
      throw new Error(`Pre-clear failed before E2E trial ${fixture.index}`);
    }

    const emlAbs = path.resolve("fixtures", fixture.file);
    const { openMs } = await openDemoEmailWindow(emlAbs);

    const frontBefore = getFrontmostApp();
    const runRes = await transferOnce(writerChoice);
    const frontAfter = getFrontmostApp();

    const expectedCheck = compareRowCellByCell(runRes.readback, fixture);
    await closeAllDemoEmailWindows();
    console.log(
      `[E2E ${fixture.index}/10] ${fixture.file} ok=${runRes.ok && expectedCheck.allExact} cmdToVerified=${runRes.totalMs}ms openEmail=${openMs}ms focusSame=${frontBefore === frontAfter}`,
    );

    e2eRuns.push({
      trial: fixture.index,
      fixtureFile: fixture.file,
      expected: { ref: fixture.ref, vendor: fixture.vendor, item: fixture.item, amount: fixture.amount },
      preClearVerifiedEmpty: preEmpty,
      openEmailWindowMs: openMs,
      commandToVerifiedMs: runRes.totalMs,
      includingOpenEmailMs: +(openMs + runRes.totalMs).toFixed(2),
      timings: runRes.timings,
      ok: runRes.ok && expectedCheck.allExact,
      allCellsExactMatch: expectedCheck.allExact,
      readbackCells: runRes.readback.cells,
      frontBefore,
      frontAfter,
      focusPreserved: frontBefore === frontAfter,
      errorCode: runRes.errorCode,
      errorMessage: runRes.errorMessage,
    });
  }

  // Failure scenario 1: Email window closed before command runs
  clearTargetCells();
  const fail1PreEmpty = areTargetCellsEmpty(readbackNumbers());
  const fail1FrontBefore = getFrontmostApp();
  const { win: f1Win } = await openDemoEmailWindow(path.resolve("fixtures/quote-05.eml"));
  try {
    process.kill(f1Win.pid, "SIGTERM");
  } catch {}
  await new Promise((r) => setTimeout(r, 400));
  const fail1Res = await transferOnce(writerChoice);
  const fail1FrontAfter = getFrontmostApp();
  const fail1PostEmpty = areTargetCellsEmpty(readbackNumbers());

  // Failure scenario 2: Email window closed mid-flight (after find_roots, before observe_ui)
  clearTargetCells();
  const fail2PreEmpty = areTargetCellsEmpty(readbackNumbers());
  const fail2FrontBefore = getFrontmostApp();
  await openDemoEmailWindow(path.resolve("fixtures/quote-06.eml"));
  const fail2Res = await transferOnce(writerChoice, { closeAfterFind: true });
  const fail2FrontAfter = getFrontmostApp();
  const fail2PostEmpty = areTargetCellsEmpty(readbackNumbers());

  // Failure scenario 3: Target cells read back empty (simulated silent write failure)
  clearTargetCells();
  const fail3PreEmpty = areTargetCellsEmpty(readbackNumbers());
  const fail3FrontBefore = getFrontmostApp();
  await openDemoEmailWindow(path.resolve("fixtures/quote-07.eml"));
  const fail3Res = await transferOnce(writerChoice, { skipWriteToSimulateEmptyReadback: true });
  const fail3FrontAfter = getFrontmostApp();
  const fail3PostEmpty = areTargetCellsEmpty(readbackNumbers());
  await closeAllDemoEmailWindows();

  // Leave demo spreadsheet clean and close Numbers document without saving dirty state
  clearTargetCells();

  const loadAfter = getLoadSummary();

  const summary = {
    writer: writerChoice,
    emailViewer: "demo_mail_viewer_app",
    runs: e2eRuns.length,
    exactMatchPassCount: e2eRuns.filter((r) => r.ok && r.allCellsExactMatch).length,
    focusPreservedCount: e2eRuns.filter((r) => r.focusPreserved).length,
    commandToVerifiedLatency: computeLatencyStats(e2eRuns.map((r) => r.commandToVerifiedMs)),
    includingColdOpenEmailLatency: computeLatencyStats(e2eRuns.map((r) => r.includingOpenEmailMs)),
    breakdownMedianMs: {
      findRoots: computeLatencyStats(e2eRuns.map((r) => r.timings.findMs)).medianMs,
      observeEmailSemantic: computeLatencyStats(e2eRuns.map((r) => r.timings.observeMs)).medianMs,
      numbersWrite: computeLatencyStats(e2eRuns.map((r) => r.timings.writeMs)).medianMs,
      numbersReadback: computeLatencyStats(e2eRuns.map((r) => r.timings.readbackMs)).medianMs,
      openEmailWindow: computeLatencyStats(e2eRuns.map((r) => r.openEmailWindowMs)).medianMs,
    },
    failureScenarios: {
      emailClosedBeforeRun: {
        reportedFailure: !fail1Res.ok,
        errorCode: fail1Res.errorCode,
        errorMessage: fail1Res.errorMessage,
        blindClickReplays: fail1Res.blindClickReplays,
        preEmpty: fail1PreEmpty,
        postCellsStillEmpty: fail1PostEmpty,
        focusPreserved: fail1FrontBefore === fail1FrontAfter,
      },
      emailClosedMidFlight: {
        reportedFailure: !fail2Res.ok,
        errorCode: fail2Res.errorCode,
        errorMessage: fail2Res.errorMessage,
        blindClickReplays: fail2Res.blindClickReplays,
        preEmpty: fail2PreEmpty,
        postCellsStillEmpty: fail2PostEmpty,
        focusPreserved: fail2FrontBefore === fail2FrontAfter,
      },
      targetCellsReadbackEmpty: {
        reportedFailure: !fail3Res.ok,
        errorCode: fail3Res.errorCode,
        errorMessage: fail3Res.errorMessage,
        blindClickReplays: fail3Res.blindClickReplays,
        preEmpty: fail3PreEmpty,
        postCellsStillEmpty: fail3PostEmpty,
        focusPreserved: fail3FrontBefore === fail3FrontAfter,
      },
    },
  };

  const output = {
    benchmark: "e2e_quote_transfer_and_failure_scenarios",
    timestamp: new Date().toISOString(),
    machineLoad: { before: loadBefore, after: loadAfter },
    summary,
    runs: e2eRuns,
  };

  const outPath = path.resolve("results/e2e-and-failure.json");
  writeFileSync(outPath, JSON.stringify(output, null, 2) + "\n", "utf8");
  console.log("=== E2E & Failure Scenarios Summary ===");
  console.log(JSON.stringify(summary, null, 2));
  console.log("Saved to:", outPath);

  await shutdownComputerUseSession();
}

main().catch(async (err) => {
  console.error("E2E BENCH FAILED:", err);
  await closeAllDemoEmailWindows().catch(() => {});
  await shutdownComputerUseSession().catch(() => {});
  process.exit(1);
});
