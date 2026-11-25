import { execFileSync, spawnSync } from "node:child_process";
import type { NumbersCells, NumbersTarget, QuoteRow, RowComparison, TransferErrorCode } from "./types.ts";
import { DEFAULT_NUMBERS_DOC_NAME } from "./types.ts";

const CELL_DELIM = "<<<POKI_CELL>>>";
const TARGET_CLOSED_SENTINEL = "<<<POKI_TARGET_CLOSED>>>";
const OSASCRIPT_TIMEOUT_MS = 10_000;

export interface NumbersOpResult {
	ok: boolean;
	ms: number;
	cells: NumbersCells | null;
	errorCode: TransferErrorCode | null;
	errorMessage: string | null;
}

export function getFrontmostApp(): string {
	return execFileSync("lsappinfo", ["front"], { encoding: "utf8" }).trim();
}

export function escapeAppleScriptString(value: string): string {
	return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r|\n/g, " ");
}

function normalizeCell(raw: string): string | null {
	const trimmed = raw.trim();
	if (trimmed === "" || trimmed === "missing value") return null;
	return trimmed;
}

function emptyCells(): NumbersCells {
	return { A2: null, B2: null, C2: null, D2: null };
}

function resolveDocMatchers(docName: string): { exact: string; stripped: string } {
	const exact = docName.trim() || DEFAULT_NUMBERS_DOC_NAME;
	const stripped = exact.endsWith(".numbers") ? exact.slice(0, -".numbers".length) : exact;
	return { exact, stripped };
}

export function buildFindTargetDocumentSnippet(target: NumbersTarget): string {
	const { exact, stripped } = resolveDocMatchers(target.docName);
	const exactEsc = escapeAppleScriptString(exact);
	const strippedEsc = escapeAppleScriptString(stripped);
	return `
	set matchedDoc to missing value
	repeat with d in documents
		set dName to name of d
		if dName is "${exactEsc}" or dName is "${strippedEsc}" then
			set matchedDoc to d
			exit repeat
		end if
	end repeat
	if matchedDoc is missing value then
		return "${TARGET_CLOSED_SENTINEL}"
	end if
	set matchedDocId to id of matchedDoc
	set hasWindow to false
	repeat with w in windows
		try
			if (id of document of w) is matchedDocId and (visible of w) is true then
				set hasWindow to true
				exit repeat
			end if
		end try
	end repeat
	if hasWindow is false then
		return "${TARGET_CLOSED_SENTINEL}"
	end if`;
}

function parseCellsOutput(stdout: string): { closed: boolean; cells: NumbersCells | null } {
	const trimmed = stdout.trim();
	if (trimmed === TARGET_CLOSED_SENTINEL) {
		return { closed: true, cells: null };
	}
	const parts = trimmed.split(CELL_DELIM);
	if (parts.length !== 4) {
		return { closed: false, cells: null };
	}
	return {
		closed: false,
		cells: {
			A2: normalizeCell(parts[0] ?? ""),
			B2: normalizeCell(parts[1] ?? ""),
			C2: normalizeCell(parts[2] ?? ""),
			D2: normalizeCell(parts[3] ?? ""),
		},
	};
}

function runAppleScript(script: string): { status: number | null; stdout: string; stderr: string; ms: number } {
	const t0 = performance.now();
	const res = spawnSync("osascript", ["-e", script], {
		timeout: OSASCRIPT_TIMEOUT_MS,
		encoding: "utf8",
	});
	const ms = +(performance.now() - t0).toFixed(2);
	return {
		status: res.status,
		stdout: (res.stdout ?? "").trim(),
		stderr: (res.stderr ?? "").trim(),
		ms,
	};
}

export function warmupAppleScript(): { ok: boolean; ms: number; stderr: string } {
	const res = runAppleScript('return "ok"');
	return { ok: res.status === 0 && res.stdout === "ok", ms: res.ms, stderr: res.stderr };
}

export function isNumbersDocumentOpen(target: NumbersTarget): { open: boolean; ms: number; errorMessage: string | null } {
	const script = `
if application id "com.apple.Numbers" is not running then
	return "${TARGET_CLOSED_SENTINEL}"
end if
tell application id "com.apple.Numbers"
${buildFindTargetDocumentSnippet(target)}
	return "OPEN"
end tell`;
	const res = runAppleScript(script);
	if (res.status !== 0) {
		return { open: false, ms: res.ms, errorMessage: res.stderr || "osascript check failed" };
	}
	return {
		open: res.stdout === "OPEN",
		ms: res.ms,
		errorMessage: res.stdout === "OPEN" ? null : `Target Numbers window '${target.docName}' is closed.`,
	};
}

/**
 * Combined write + readback in a single AppleScript execution.
 * Refuses to write if the exact target document window is closed so no other window is touched.
 */
export function writeAndReadbackQuoteAppleScript(row: QuoteRow, target: NumbersTarget): NumbersOpResult {
	const sheetIdx = target.sheetIndex ?? 1;
	const tableIdx = target.tableIndex ?? 1;
	const numericAmount = Number(row.amount);
	if (!Number.isFinite(numericAmount)) {
		return {
			ok: false,
			ms: 0,
			cells: null,
			errorCode: "write_failed",
			errorMessage: `Invalid numeric quote amount: ${row.amount}`,
		};
	}

	const script = `
if application id "com.apple.Numbers" is not running then
	return "${TARGET_CLOSED_SENTINEL}"
end if
tell application id "com.apple.Numbers"
${buildFindTargetDocumentSnippet(target)}
	tell table ${tableIdx} of sheet ${sheetIdx} of matchedDoc
		set value of cell "A2" to "${escapeAppleScriptString(row.ref)}"
		set value of cell "B2" to "${escapeAppleScriptString(row.vendor)}"
		set value of cell "C2" to "${escapeAppleScriptString(row.item)}"
		set value of cell "D2" to ${numericAmount}
		set vA to value of cell "A2"
		set vB to value of cell "B2"
		set vC to value of cell "C2"
		set vD to value of cell "D2"
		return (vA as text) & "${CELL_DELIM}" & (vB as text) & "${CELL_DELIM}" & (vC as text) & "${CELL_DELIM}" & (vD as text)
	end tell
end tell`;

	const res = runAppleScript(script);
	if (res.status !== 0) {
		const closedHint = /Can.t get (document|window)|-1728|-1719|Application isn.t running/i.test(res.stderr);
		return {
			ok: false,
			ms: res.ms,
			cells: null,
			errorCode: closedHint ? "target_window_closed" : "write_failed",
			errorMessage: closedHint
				? `Target Numbers window '${target.docName}' closed during write.`
				: res.stderr || "Numbers AppleScript write failed.",
		};
	}

	const parsed = parseCellsOutput(res.stdout);
	if (parsed.closed) {
		return {
			ok: false,
			ms: res.ms,
			cells: null,
			errorCode: "target_window_closed",
			errorMessage: `Target Numbers window '${target.docName}' is closed; aborted without writing to any other window.`,
		};
	}
	if (!parsed.cells) {
		return {
			ok: false,
			ms: res.ms,
			cells: null,
			errorCode: "write_failed",
			errorMessage: `Unexpected AppleScript readback format: ${res.stdout}`,
		};
	}
	return {
		ok: true,
		ms: res.ms,
		cells: parsed.cells,
		errorCode: null,
		errorMessage: null,
	};
}

export function readbackNumbersCells(target: NumbersTarget): NumbersOpResult {
	const sheetIdx = target.sheetIndex ?? 1;
	const tableIdx = target.tableIndex ?? 1;
	const script = `
if application id "com.apple.Numbers" is not running then
	return "${TARGET_CLOSED_SENTINEL}"
end if
tell application id "com.apple.Numbers"
${buildFindTargetDocumentSnippet(target)}
	tell table ${tableIdx} of sheet ${sheetIdx} of matchedDoc
		set vA to value of cell "A2"
		set vB to value of cell "B2"
		set vC to value of cell "C2"
		set vD to value of cell "D2"
		return (vA as text) & "${CELL_DELIM}" & (vB as text) & "${CELL_DELIM}" & (vC as text) & "${CELL_DELIM}" & (vD as text)
	end tell
end tell`;

	const res = runAppleScript(script);
	if (res.status !== 0) {
		const closedHint = /Can.t get (document|window)|-1728|-1719|Application isn.t running/i.test(res.stderr);
		return {
			ok: false,
			ms: res.ms,
			cells: null,
			errorCode: closedHint ? "target_window_closed" : "write_failed",
			errorMessage: closedHint
				? `Target Numbers window '${target.docName}' is closed.`
				: res.stderr || "Numbers AppleScript readback failed.",
		};
	}

	const parsed = parseCellsOutput(res.stdout);
	if (parsed.closed) {
		return {
			ok: false,
			ms: res.ms,
			cells: null,
			errorCode: "target_window_closed",
			errorMessage: `Target Numbers window '${target.docName}' is closed.`,
		};
	}
	return {
		ok: parsed.cells !== null,
		ms: res.ms,
		cells: parsed.cells ?? emptyCells(),
		errorCode: parsed.cells ? null : "write_failed",
		errorMessage: parsed.cells ? null : `Unexpected readback format: ${res.stdout}`,
	};
}

export function clearTargetCells(target: NumbersTarget): NumbersOpResult {
	const sheetIdx = target.sheetIndex ?? 1;
	const tableIdx = target.tableIndex ?? 1;
	const script = `
if application id "com.apple.Numbers" is not running then
	return "${TARGET_CLOSED_SENTINEL}"
end if
tell application id "com.apple.Numbers"
${buildFindTargetDocumentSnippet(target)}
	tell table ${tableIdx} of sheet ${sheetIdx} of matchedDoc
		set value of cell "A2" to ""
		set value of cell "B2" to ""
		set value of cell "C2" to ""
		set value of cell "D2" to ""
		set vA to value of cell "A2"
		set vB to value of cell "B2"
		set vC to value of cell "C2"
		set vD to value of cell "D2"
		return (vA as text) & "${CELL_DELIM}" & (vB as text) & "${CELL_DELIM}" & (vC as text) & "${CELL_DELIM}" & (vD as text)
	end tell
end tell`;
	const res = runAppleScript(script);
	if (res.status !== 0) {
		return {
			ok: false,
			ms: res.ms,
			cells: null,
			errorCode: "target_window_closed",
			errorMessage: res.stderr || `Failed to clear target Numbers document '${target.docName}'.`,
		};
	}
	const parsed = parseCellsOutput(res.stdout);
	if (parsed.closed || !parsed.cells) {
		return {
			ok: false,
			ms: res.ms,
			cells: null,
			errorCode: "target_window_closed",
			errorMessage: `Target Numbers window '${target.docName}' is closed.`,
		};
	}
	return {
		ok: areCellsEmpty(parsed.cells),
		ms: res.ms,
		cells: parsed.cells,
		errorCode: areCellsEmpty(parsed.cells) ? null : "write_failed",
		errorMessage: areCellsEmpty(parsed.cells) ? null : "Target cells were not empty after clear.",
	};
}

export function closeNumbersDocument(target: NumbersTarget): { ok: boolean; ms: number; stderr: string } {
	const script = `
if application id "com.apple.Numbers" is not running then
	return "NOT_RUNNING"
end if
tell application id "com.apple.Numbers"
${buildFindTargetDocumentSnippet(target)}
	close matchedDoc saving no
	return "CLOSED"
end tell`;
	const res = runAppleScript(script);
	return { ok: res.status === 0, ms: res.ms, stderr: res.stderr };
}

export function areCellsEmpty(cells: NumbersCells | null): boolean {
	return Boolean(cells && cells.A2 === null && cells.B2 === null && cells.C2 === null && cells.D2 === null);
}

export function compareRowCellByCell(cells: NumbersCells | null, expected: QuoteRow): RowComparison {
	const actual = cells ?? emptyCells();
	const matchA2 = actual.A2 === expected.ref;
	const matchB2 = actual.B2 === expected.vendor;
	const matchC2 = actual.C2 === expected.item;
	const actualNum = actual.D2 !== null ? Number(actual.D2.replace(/,/g, "")) : Number.NaN;
	const expectedNum = Number(expected.amount);
	const matchD2 =
		actual.D2 !== null &&
		(actual.D2 === expected.amount || (Number.isFinite(actualNum) && Math.abs(actualNum - expectedNum) < 1e-6));

	return {
		A2: { expected: expected.ref, actual: actual.A2, match: matchA2 },
		B2: { expected: expected.vendor, actual: actual.B2, match: matchB2 },
		C2: { expected: expected.item, actual: actual.C2, match: matchC2 },
		D2: { expected: expected.amount, actual: actual.D2, match: matchD2 },
		allExact: Boolean(cells && matchA2 && matchB2 && matchC2 && matchD2),
	};
}

export function computeLatencyStats(samples: number[]): {
	n: number;
	minMs: number | null;
	medianMs: number | null;
	p95Ms: number | null;
	maxMs: number | null;
	meanMs: number | null;
} {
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
