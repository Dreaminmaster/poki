import assert from "node:assert/strict";
import test from "node:test";
import { computeOutlineFingerprint, extractTextFromOutline, parseQuoteRow } from "../src/email-parser.ts";
import {
	areCellsEmpty,
	buildFindTargetDocumentSnippet,
	compareRowCellByCell,
	escapeAppleScriptString,
} from "../src/numbers.ts";

test("parseQuoteRow extracts all four fields from a demo quote email", () => {
	const outline = {
		role: "AXWindow",
		title: "Updated Quote QT-9101 - Northstar Components",
		children: [
			{ role: "AXStaticText", value: "From: Sales Desk <quotes-01@example.invalid>" },
			{
				role: "AXTextArea",
				value: [
					"Reference: QT-9101",
					"Vendor: Northstar Components",
					"Item: Optical Lidar Module",
					"Quote Amount: USD 4820.00",
				].join("\n"),
			},
		],
	};

	const text = extractTextFromOutline(outline);
	assert.deepEqual(parseQuoteRow(text), {
		ref: "QT-9101",
		vendor: "Northstar Components",
		item: "Optical Lidar Module",
		amount: "4820.00",
	});
});

test("parseQuoteRow returns null when any required field is missing", () => {
	const incomplete = "Reference: QT-9101\nVendor: Northstar Components\nItem: Optical Lidar Module\n";
	assert.equal(parseQuoteRow(incomplete), null);
});

test("compareRowCellByCell matches Numbers float normalization and rejects mismatches", () => {
	const expected = {
		ref: "QT-9101",
		vendor: "Northstar Components",
		item: "Optical Lidar Module",
		amount: "4820.00",
	};

	const normalizedMatch = compareRowCellByCell(
		{ A2: "QT-9101", B2: "Northstar Components", C2: "Optical Lidar Module", D2: "4820.0" },
		expected,
	);
	assert.equal(normalizedMatch.allExact, true);

	const mismatch = compareRowCellByCell(
		{ A2: "QT-9101", B2: "Wrong Vendor", C2: "Optical Lidar Module", D2: "4820.0" },
		expected,
	);
	assert.equal(mismatch.allExact, false);
	assert.equal(mismatch.B2.match, false);

	assert.equal(areCellsEmpty({ A2: null, B2: null, C2: null, D2: null }), true);
	assert.equal(areCellsEmpty({ A2: "QT-9101", B2: null, C2: null, D2: null }), false);
});

test("computeOutlineFingerprint changes when window title or visible text changes", () => {
	const base = {
		role: "AXWindow",
		children: [{ role: "AXTextArea", identifier: "mail.body", value: "Reference: QT-9101\nQuote Amount: USD 4820.00" }],
	};
	const edited = {
		role: "AXWindow",
		children: [{ role: "AXTextArea", identifier: "mail.body", value: "Reference: QT-9102\nQuote Amount: USD 3195.50" }],
	};

	const hashA = computeOutlineFingerprint(base, "Quote QT-9101");
	const hashASame = computeOutlineFingerprint(base, "Quote QT-9101");
	const hashBodyChanged = computeOutlineFingerprint(edited, "Quote QT-9101");
	const hashTitleChanged = computeOutlineFingerprint(base, "Quote QT-9102");

	assert.equal(hashA, hashASame);
	assert.notEqual(hashA, hashBodyChanged);
	assert.notEqual(hashA, hashTitleChanged);
});

test("AppleScript target-document lookup binds to exact name and escapes quotes safely", () => {
	assert.equal(escapeAppleScriptString('Acme "North" \\ Co'), 'Acme \\"North\\" \\\\ Co');
	const snippet = buildFindTargetDocumentSnippet({ docName: "quotes-demo.numbers" });
	assert.match(snippet, /quotes-demo\.numbers/);
	assert.match(snippet, /quotes-demo/);
	assert.doesNotMatch(snippet, /\bdocument 1\b/);
});
