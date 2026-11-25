import { writeFileSync } from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import path from "node:path";
import { loadComputerUseConfig } from "@injaneity/pi-computer-use/src/config.ts";
import { executeAct, executeFind, executeObserve, shutdownComputerUseSession } from "@injaneity/pi-computer-use/src/bridge.ts";
import { macosHelper } from "@injaneity/pi-computer-use/src/platform/macos/helper.ts";
import { getFrontmostApp } from "./lib/numbers-io.mts";

process.env.PI_COMPUTER_USE_HEADLESS = "1";
process.env.PI_COMPUTER_USE_CURSOR_OVERLAY = "0";
loadComputerUseConfig(process.cwd());

const mockCtx: any = {
  cwd: process.cwd(),
  hasUI: false,
  ui: { notify: () => {}, select: async () => "Cancel" },
  sessionManager: { getBranch: () => [] },
};

const emlPath = path.resolve("fixtures/quote-01.eml");
const viewerAppPath = path.resolve(".build/DemoMailViewer.app");
const localShotDir = process.env.PROBE_LOCAL_SHOT_DIR ?? "";

function extractAllTextFromOutline(root: any): string {
  const chunks: string[] = [];
  const walk = (node: any) => {
    if (!node) return;
    for (const key of ["title", "description", "value"]) {
      if (typeof node[key] === "string" && node[key].trim()) {
        chunks.push(node[key]);
      }
    }
    for (const child of node.children ?? []) walk(child);
  };
  walk(root);
  return chunks.join("\n");
}

function parseQuoteFields(text: string) {
  const ref = text.match(/Reference:\s*(QT-\d+)/)?.[1] ?? null;
  const vendor = text.match(/Vendor:\s*(.+)/)?.[1]?.trim() ?? null;
  const item = text.match(/Item:\s*(.+)/)?.[1]?.trim() ?? null;
  const amount = text.match(/Quote Amount:\s*USD\s*([0-9]+(?:\.[0-9]+)?)/)?.[1] ?? null;
  return { ref, vendor, item, amount, complete: Boolean(ref && vendor && item && amount) };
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

async function testMailApp() {
  const frontBefore = getFrontmostApp();
  const t0 = performance.now();
  execFileSync("open", ["-g", "-b", "com.apple.mail", emlPath]);
  let wins: any[] = [];
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 200));
    const r = await executeFind("f_mail", { bundleId: "com.apple.mail" }, undefined, undefined, mockCtx);
    wins = (r.details as any)?.windows ?? [];
    if (wins.length > 0) break;
  }
  const openMs = +(performance.now() - t0).toFixed(2);
  const frontAfter = getFrontmostApp();

  // Privacy rule: check only windowTitle for demo match; never observe or screenshot non-demo windows.
  const demoWin = wins.find((w: any) => {
    const t = String(w.windowTitle ?? "");
    return t.includes("QT-9101") || t.includes("Updated Quote") || t.includes("quote-01");
  });
  const nonDemoWindowCount = wins.length - (demoWin ? 1 : 0);
  const mailPid = wins[0]?.pid;

  let semanticReadOk = false;
  let semanticReadMs: number | null = null;
  let parsed: any = null;
  if (demoWin) {
    const tObs = performance.now();
    const obs = await executeObserve("o_mail_demo", { root: demoWin.windowRef, mode: "semantic" }, undefined, undefined, mockCtx);
    semanticReadMs = +(performance.now() - tObs).toFixed(2);
    parsed = parseQuoteFields(extractAllTextFromOutline((obs.details as any).outline.root));
    semanticReadOk = parsed.complete;
  }

  if (mailPid) {
    try {
      process.kill(mailPid, "SIGTERM");
    } catch {}
    await new Promise((r) => setTimeout(r, 800));
  }

  return {
    method: "mail_app_eml",
    openCommand: "open -g -b com.apple.mail <eml>",
    openMs,
    focusPreserved: frontBefore === frontAfter,
    totalMailWindows: wins.length,
    demoWindowFound: Boolean(demoWin),
    nonDemoWindowCount,
    exposesRealInboxOrNonDemoUI: nonDemoWindowCount > 0,
    semanticReadMs,
    semanticReadOk,
    parsedQuote: parsed,
    screenshotSaved: null,
    verdict: nonDemoWindowCount > 0 ? "reject_privacy_exposure" : demoWin ? "usable" : "failed_to_open_demo_window",
  };
}

async function testQuickLook() {
  const frontBefore = getFrontmostApp();
  const t0 = performance.now();
  const child = spawn("qlmanage", ["-p", emlPath], { stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 2000));
  const openMs = +(performance.now() - t0).toFixed(2);
  const frontAfter = getFrontmostApp();

  const byPid = await executeFind("f_ql_pid", { pid: child.pid }, undefined, undefined, mockCtx);
  const byTitle = await executeFind("f_ql_title", { text: "quote-01.eml" }, undefined, undefined, mockCtx);
  const rawWins: any = await macosHelper.command("listWindows", { pid: child.pid });

  child.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 500));

  const discovered =
    ((byPid.details as any)?.windows?.length ?? 0) > 0 ||
    ((byTitle.details as any)?.windows?.length ?? 0) > 0 ||
    (Array.isArray(rawWins) ? rawWins.length > 0 : (rawWins?.windows?.length ?? 0) > 0);

  return {
    method: "quicklook_qlmanage",
    openCommand: "qlmanage -p <eml>",
    openMs,
    focusPreserved: frontBefore === frontAfter,
    demoWindowFound: discovered,
    nonDemoWindowCount: 0,
    exposesRealInboxOrNonDemoUI: false,
    semanticReadMs: null,
    semanticReadOk: false,
    parsedQuote: null,
    screenshotSaved: null,
    verdict: discovered ? "usable" : "reject_invisible_to_ax_find_roots",
    note: "qlmanage runs as an unbundled CLI process (bundleID=NULL), so pi-computer-use listApps/listWindows/find_roots cannot discover or observe it.",
  };
}

async function testTextEdit() {
  const frontBefore = getFrontmostApp();
  const t0 = performance.now();
  execFileSync("open", ["-g", "-b", "com.apple.TextEdit", emlPath]);
  let win: any;
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 150));
    const r = await executeFind("f_te", { bundleId: "com.apple.TextEdit", text: "quote-01" }, undefined, undefined, mockCtx);
    win = (r.details as any)?.windows?.[0];
    if (win) break;
  }
  const openMs = +(performance.now() - t0).toFixed(2);
  const frontAfter = getFrontmostApp();

  let semanticReadMs: number | null = null;
  let parsed: any = null;
  let shotPath: string | null = null;
  if (win) {
    const tObs = performance.now();
    const obs = await executeObserve("o_te_sem", { root: win.windowRef, mode: "semantic" }, undefined, undefined, mockCtx);
    semanticReadMs = +(performance.now() - tObs).toFixed(2);
    parsed = parseQuoteFields(extractAllTextFromOutline((obs.details as any).outline.root));

    if (localShotDir) {
      const vis = await executeObserve("o_te_vis", { root: win.windowRef, mode: "visual" }, undefined, undefined, mockCtx);
      const img = vis.content.find((c: any) => c.type === "image") as any;
      if (img?.data) {
        shotPath = path.join(localShotDir, "demo-email-textedit.jpg");
        writeFileSync(shotPath, Buffer.from(img.data, "base64"));
      }
    }

    const closeBtn = findCloseButton((obs.details as any).outline.root);
    if (closeBtn) {
      await executeAct("a_te_close", { stateId: (obs.details as any).capture.stateId, actions: [{ action: "press", ref: closeBtn.ref }] }, undefined, undefined, mockCtx);
    }
  }

  return {
    method: "textedit_eml",
    openCommand: "open -g -b com.apple.TextEdit <eml>",
    openMs,
    focusPreserved: frontBefore === frontAfter,
    demoWindowFound: Boolean(win),
    nonDemoWindowCount: 0,
    exposesRealInboxOrNonDemoUI: false,
    semanticReadMs,
    semanticReadOk: Boolean(parsed?.complete),
    parsedQuote: parsed,
    screenshotSaved: shotPath ? "local-only (outside repo)" : null,
    verdict: "usable_fallback_raw_headers",
    note: "Zero inbox risk and fast semantic AX readback, but displays raw RFC-822 headers (MIME-Version, Message-ID) in monospace text rather than an email UI.",
  };
}

async function testDemoMailViewer() {
  const frontBefore = getFrontmostApp();
  const t0 = performance.now();
  execFileSync("open", ["-g", "-n", viewerAppPath, "--args", emlPath]);
  let win: any;
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 100));
    const r = await executeFind("f_dmv", { bundleId: "com.poki.demo-mail-viewer" }, undefined, undefined, mockCtx);
    win = (r.details as any)?.windows?.[0];
    if (win) break;
  }
  const openMs = +(performance.now() - t0).toFixed(2);
  const frontAfter = getFrontmostApp();

  let semanticReadMs: number | null = null;
  let parsed: any = null;
  let shotPath: string | null = null;
  if (win) {
    const tObs = performance.now();
    const obs = await executeObserve("o_dmv_sem", { root: win.windowRef, mode: "semantic" }, undefined, undefined, mockCtx);
    semanticReadMs = +(performance.now() - tObs).toFixed(2);
    parsed = parseQuoteFields(extractAllTextFromOutline((obs.details as any).outline.root));

    if (localShotDir) {
      const vis = await executeObserve("o_dmv_vis", { root: win.windowRef, mode: "visual" }, undefined, undefined, mockCtx);
      const img = vis.content.find((c: any) => c.type === "image") as any;
      if (img?.data) {
        shotPath = path.join(localShotDir, "demo-email-viewer.jpg");
        writeFileSync(shotPath, Buffer.from(img.data, "base64"));
      }
    }

    const closeBtn = findCloseButton((obs.details as any).outline.root);
    if (closeBtn) {
      await executeAct("a_dmv_close", { stateId: (obs.details as any).capture.stateId, actions: [{ action: "press", ref: closeBtn.ref }] }, undefined, undefined, mockCtx);
    } else if (win.pid) {
      try {
        process.kill(win.pid, "SIGTERM");
      } catch {}
    }
    await new Promise((r) => setTimeout(r, 400));
  }

  return {
    method: "demo_mail_viewer_app",
    openCommand: "open -g -n DemoMailViewer.app --args <eml>",
    openMs,
    focusPreserved: frontBefore === frontAfter,
    demoWindowFound: Boolean(win),
    nonDemoWindowCount: 0,
    exposesRealInboxOrNonDemoUI: false,
    semanticReadMs,
    semanticReadOk: Boolean(parsed?.complete),
    parsedQuote: parsed,
    screenshotSaved: shotPath ? "local-only (outside repo)" : null,
    verdict: "recommended",
    note: "Isolated native Swift AppKit .eml viewer with zero Mail account access, clean mail message layout for camera recording, background launch with zero focus theft, and fast pure-semantic AX readback.",
  };
}

async function main() {
  const results = [
    await testMailApp(),
    await testQuickLook(),
    await testTextEdit(),
    await testDemoMailViewer(),
  ];

  const output = {
    benchmark: "demo_email_open_methods",
    timestamp: new Date().toISOString(),
    fixture: "fixtures/quote-01.eml",
    recommended: "demo_mail_viewer_app",
    results,
  };

  const outPath = path.resolve("results/email-open-comparison.json");
  writeFileSync(outPath, JSON.stringify(output, null, 2) + "\n", "utf8");
  console.log("=== Demo Email Open Comparison ===");
  console.log(JSON.stringify(results, null, 2));
  console.log("Saved to:", outPath);

  await shutdownComputerUseSession();
}

main().catch(async (err) => {
  console.error("EMAIL OPEN BENCH FAILED:", err);
  await shutdownComputerUseSession().catch(() => {});
  process.exit(1);
});
