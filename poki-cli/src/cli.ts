#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { executeFind, shutdownComputerUseSession } from "../vendor/pi-computer-use/src/bridge.ts";
import {
	callDaemonTool,
	getDaemonHealth,
	listDaemonTools,
	startDaemonDetached,
	stopDaemon,
} from "./client.ts";
import { resolveDaemonSocketPath, startPokiDaemon } from "./daemon.ts";
import { closeDemoMailWindows, openDemoMailWindow, POKI_CLI_ROOT } from "./demo-mail-viewer.ts";
import { applyExecutionMode, createStandaloneContext } from "./host-context.ts";
import {
	areCellsEmpty,
	clearTargetCells,
	closeNumbersDocument,
	compareRowCellByCell,
	computeLatencyStats,
	getFrontmostApp,
	isNumbersDocumentOpen,
	readbackNumbersCells,
} from "./numbers.ts";
import {
	DEFAULT_NUMBERS_DOC_NAME,
	TRANSFER_LATEST_QUOTE_TOOL,
	type BridgeFindDetails,
	type ExecutionMode,
	type NumbersTarget,
	type QuoteRow,
	type TransferQuoteResult,
} from "./types.ts";

interface ManifestEntry extends QuoteRow {
	index: number;
	file: string;
	date: string;
}

function getFlag(args: string[], name: string): string | undefined {
	const eqPrefix = `${name}=`;
	for (let i = 0; i < args.length; i += 1) {
		const arg = args[i];
		if (arg === name) return args[i + 1];
		if (arg.startsWith(eqPrefix)) return arg.slice(eqPrefix.length);
	}
	return undefined;
}

function hasFlag(args: string[], name: string): boolean {
	return args.includes(name);
}

async function ensureNumbersDocOpen(docPath: string, target: NumbersTarget, ctx: ReturnType<typeof createStandaloneContext>): Promise<void> {
	if (isNumbersDocumentOpen(target).open) return;
	execFileSync("open", ["-g", "-b", "com.apple.Numbers", docPath]);
	const deadline = Date.now() + 8_000;
	while (Date.now() < deadline) {
		await new Promise((r) => setTimeout(r, 200));
		if (isNumbersDocumentOpen(target).open) {
			const found = await executeFind("cli_wait_num", { bundleId: "com.apple.Numbers" }, undefined, undefined, ctx).catch(
				() => undefined,
			);
			const stripped = target.docName.replace(/\.numbers$/i, "");
			const win = ((found?.details as BridgeFindDetails | undefined)?.windows ?? []).find((w) =>
				String(w.windowTitle ?? "").includes(stripped),
			);
			if (win) return;
		}
	}
	throw new Error(`Numbers document '${target.docName}' did not open within 8s.`);
}

async function runDaemonCommand(args: string[]): Promise<void> {
	const sub = args[0] ?? "status";
	const socketPath = resolveDaemonSocketPath(getFlag(args, "--socket"));

	if (sub === "start") {
		if (hasFlag(args, "--foreground")) {
			const handle = await startPokiDaemon({ socketPath });
			console.log(JSON.stringify({ event: "daemon_ready", health: handle.health }));
			const onSignal = () => {
				void handle.close().finally(() => process.exit(0));
			};
			process.once("SIGINT", onSignal);
			process.once("SIGTERM", onSignal);
			return;
		}
		const health = await startDaemonDetached({ socketPath });
		console.log(JSON.stringify({ ok: true, status: "running", health }, null, 2));
		return;
	}

	if (sub === "stop") {
		const stopped = await stopDaemon(socketPath);
		console.log(JSON.stringify({ ok: true, stopped, socketPath }, null, 2));
		return;
	}

	if (sub === "status") {
		const health = await getDaemonHealth(socketPath);
		console.log(JSON.stringify(health, null, 2));
		return;
	}

	throw new Error(`Unknown daemon subcommand '${sub}'. Use: start | stop | status.`);
}

async function runTransferCommand(args: string[]): Promise<void> {
	const socketPath = resolveDaemonSocketPath(getFlag(args, "--socket"));
	const modeRaw = getFlag(args, "--mode") ?? "background";
	if (modeRaw !== "background" && modeRaw !== "demo") {
		throw new Error(`Invalid --mode '${modeRaw}'. Use 'background' or 'demo'.`);
	}
	const docName = getFlag(args, "--doc") ?? DEFAULT_NUMBERS_DOC_NAME;
	const { result } = await callDaemonTool(
		TRANSFER_LATEST_QUOTE_TOOL.name,
		{ mode: modeRaw, numbersDocName: docName, clientSentAtMs: Date.now() },
		socketPath,
	);
	console.log(JSON.stringify(result, null, 2));
	if (!result.ok) {
		process.exitCode = 1;
	}
}

async function runTestCommand(args: string[]): Promise<void> {
	const socketPath = resolveDaemonSocketPath(getFlag(args, "--socket"));
	const modeRaw = getFlag(args, "--mode") ?? "background";
	if (modeRaw !== "background" && modeRaw !== "demo") {
		throw new Error(`Invalid --mode '${modeRaw}'. Use 'background' or 'demo'.`);
	}
	const mode: ExecutionMode = modeRaw;
	const runsCount = Math.max(1, Math.min(10, Number(getFlag(args, "--runs") ?? "10")));
	const restartDaemon = hasFlag(args, "--restart-daemon");
	const keepOpen = hasFlag(args, "--keep-open");
	const jsonOutPath = getFlag(args, "--json");

	const manifestPath = path.join(POKI_CLI_ROOT, "fixtures", "quotes-manifest.json");
	const fixtureNumbersPath = path.join(POKI_CLI_ROOT, "fixtures", "quotes-demo.numbers");
	const manifest = (JSON.parse(readFileSync(manifestPath, "utf8")) as ManifestEntry[]).slice(0, runsCount);
	const numbersTarget: NumbersTarget = { docName: DEFAULT_NUMBERS_DOC_NAME, sheetIndex: 1, tableIndex: 1 };

	// Work on an isolated runtime copy so Apple Numbers autosave never dirties git fixtures.
	const runTempDir = mkdtempSync(path.join(os.tmpdir(), "poki-cli-test-"));
	const numbersDocPath = path.join(runTempDir, DEFAULT_NUMBERS_DOC_NAME);
	copyFileSync(fixtureNumbersPath, numbersDocPath);

	if (restartDaemon) {
		await stopDaemon(socketPath);
	}
	const health = await startDaemonDetached({ socketPath });

	const ctx = createStandaloneContext(POKI_CLI_ROOT);
	applyExecutionMode("background");

	const runRecords: Array<{
		trial: number;
		fixtureFile: string;
		expected: QuoteRow;
		preClearVerifiedEmpty: boolean;
		openEmailMs: number;
		commandToFirstActionStartMs: number;
		totalMs: number;
		daemonResult: TransferQuoteResult;
		independentReadback: ReturnType<typeof readbackNumbersCells>;
		independentComparison: ReturnType<typeof compareRowCellByCell>;
		frontBefore: string;
		frontAfter: string;
		focusPreserved: boolean;
		passed: boolean;
	}> = [];

	try {
		await ensureNumbersDocOpen(numbersDocPath, numbersTarget, ctx);
		await closeDemoMailWindows(ctx);

		for (const fixture of manifest) {
			const cleared = clearTargetCells(numbersTarget);
			const preRb = readbackNumbersCells(numbersTarget);
			const preEmpty = cleared.ok && preRb.ok && areCellsEmpty(preRb.cells);
			if (!preEmpty) {
				throw new Error(`Pre-clear check failed before trial ${fixture.index}: ${JSON.stringify(preRb)}`);
			}

			const emlPath = path.join(POKI_CLI_ROOT, "fixtures", fixture.file);
			const opened = await openDemoMailWindow(emlPath, ctx, { expectedTitleSubstr: fixture.ref });

			const frontBefore = getFrontmostApp();
			const clientSentAtMs = Date.now();
			const tClient0 = performance.now();
			const { result } = await callDaemonTool(
				TRANSFER_LATEST_QUOTE_TOOL.name,
				{ mode, numbersDocName: numbersTarget.docName, clientSentAtMs },
				socketPath,
			);
			const clientTotalMs = +(performance.now() - tClient0).toFixed(2);
			const frontAfter = getFrontmostApp();

			const independentReadback = readbackNumbersCells(numbersTarget);
			const independentComparison = compareRowCellByCell(independentReadback.cells, fixture);
			const passed = Boolean(result.ok && result.verification === "verified" && independentComparison.allExact);

			await closeDemoMailWindows(ctx, [opened.pid]);

			const stepSummary = result.steps.map((s) => `${s.step}=${s.verification}`).join(", ");
			console.log(
				`[trial ${fixture.index}/${manifest.length}] mode=${mode} file=${fixture.file} ok=${passed} firstAction=${result.timings.commandToFirstActionStartMs}ms total=${clientTotalMs}ms focusSame=${frontBefore === frontAfter} steps=[${stepSummary}]`,
			);

			runRecords.push({
				trial: fixture.index,
				fixtureFile: fixture.file,
				expected: { ref: fixture.ref, vendor: fixture.vendor, item: fixture.item, amount: fixture.amount },
				preClearVerifiedEmpty: preEmpty,
				openEmailMs: opened.openMs,
				commandToFirstActionStartMs: result.timings.commandToFirstActionStartMs,
				totalMs: clientTotalMs,
				daemonResult: result,
				independentReadback,
				independentComparison,
				frontBefore,
				frontAfter,
				focusPreserved: frontBefore === frontAfter,
				passed,
			});
		}
	} finally {
		await closeDemoMailWindows(ctx).catch(() => undefined);
		if (!keepOpen) {
			clearTargetCells(numbersTarget);
			closeNumbersDocument(numbersTarget);
			rmSync(runTempDir, { recursive: true, force: true });
		}
		await shutdownComputerUseSession().catch(() => undefined);
	}

	const passCount = runRecords.filter((r) => r.passed).length;
	const focusPreservedCount = runRecords.filter((r) => r.focusPreserved).length;
	const firstActionStats = computeLatencyStats(runRecords.map((r) => r.commandToFirstActionStartMs));
	const writeStartSamples = runRecords
		.map((r) => r.daemonResult.timings.commandToWriteStartMs)
		.filter((v): v is number => typeof v === "number");
	const writeStartStats = computeLatencyStats(writeStartSamples);
	const totalStats = computeLatencyStats(runRecords.map((r) => r.totalMs));

	const subsequentTotals = runRecords.slice(1).map((r) => r.totalMs);
	const subsequentTotalMedian = computeLatencyStats(subsequentTotals).medianMs;
	const firstRunTotalMs = runRecords[0]?.totalMs ?? null;
	const firstRunToSubsequentTotalRatio =
		firstRunTotalMs !== null && subsequentTotalMedian && subsequentTotalMedian > 0
			? +(firstRunTotalMs / subsequentTotalMedian).toFixed(3)
			: null;

	const summary = {
		mode,
		restartedDaemon: restartDaemon,
		daemonPid: health.pid,
		warmup: health.warmup,
		helper: health.helper,
		runs: runRecords.length,
		passCount,
		focusPreservedCount,
		commandToFirstActionStartMs: firstActionStats,
		commandToWriteStartMs: writeStartStats,
		totalMs: totalStats,
		firstRunTotalMs,
		subsequentTotalMedianMs: subsequentTotalMedian,
		firstRunToSubsequentTotalRatio,
	};

	const report = { timestamp: new Date().toISOString(), summary, runs: runRecords };
	if (jsonOutPath) {
		writeFileSync(path.resolve(jsonOutPath), `${JSON.stringify(report, null, 2)}\n`, "utf8");
	}

	console.log("=== Poki CLI Test Summary ===");
	console.log(JSON.stringify(summary, null, 2));

	if (passCount !== runRecords.length) {
		process.exitCode = 1;
	}
}

async function main(): Promise<void> {
	const args = process.argv.slice(2);
	const cmd = args[0];

	if (!cmd || cmd === "--help" || cmd === "-h") {
		console.log(
			[
				"Usage: poki-cli <command> [options]",
				"",
				"Commands:",
				"  daemon start [--foreground] [--socket <path>]",
				"  daemon stop [--socket <path>]",
				"  daemon status [--socket <path>]",
				"  tools [--socket <path>]",
				"  run transfer-quote [--mode background|demo] [--doc <name>] [--socket <path>]",
				"  test [--runs 10] [--mode background|demo] [--restart-daemon] [--keep-open] [--json <path>] [--socket <path>]",
			].join("\n"),
		);
		return;
	}

	if (cmd === "daemon") {
		await runDaemonCommand(args.slice(1));
		return;
	}

	if (cmd === "tools") {
		const socketPath = resolveDaemonSocketPath(getFlag(args.slice(1), "--socket"));
		const tools = await listDaemonTools(socketPath);
		console.log(JSON.stringify({ ok: true, tools }, null, 2));
		return;
	}

	if (cmd === "run") {
		const target = args[1];
		if (target !== "transfer-quote") {
			throw new Error(`Unknown run target '${target ?? ""}'. Use: transfer-quote.`);
		}
		await runTransferCommand(args.slice(2));
		return;
	}

	if (cmd === "test") {
		await runTestCommand(args.slice(1));
		return;
	}

	throw new Error(`Unknown command '${cmd}'. Run with --help for usage.`);
}

main().catch((error) => {
	console.error(error instanceof Error ? error.message : String(error));
	process.exit(1);
});
