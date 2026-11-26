import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCSVRows, parseFeedbackCSV, csvCell, toCSV } from "../src/lib/csv.ts";

test("quoted fields keep commas, doubled quotes and line breaks", () => {
  const rows = parseCSVRows('Customer,Feedback\r\nAsha,"Good, but ""slow""\nsecond line"\n');
  assert.deepEqual(rows, [["Customer", "Feedback"], ["Asha", 'Good, but "slow"\nsecond line']]);
});

test("columns are found by header name in any order, with date and rating", () => {
  const out = parseFeedbackCSV("Review,Rating,Name,Date\nLate delivery,2,Ravi,2026-11-01\n");
  assert.equal(out.length, 1);
  assert.deepEqual(out[0], { customerName: "Ravi", feedbackText: "Late delivery", createdAt: "2026-11-01", rating: 2 });
});

test("a single row without header is read as feedback", () => {
  const out = parseFeedbackCSV("The app keeps crashing");
  assert.equal(out.length, 1);
  assert.equal(out[0].feedbackText, "The app keeps crashing");
});

test("two columns without header are name,feedback", () => {
  const out = parseFeedbackCSV("Priya,Support never replied\nRahul,Great product");
  assert.deepEqual(out.map((r) => r.customerName), ["Priya", "Rahul"]);
});

test("empty feedback rows are skipped and BOM is removed", () => {
  const out = parseFeedbackCSV("﻿Customer,Feedback\nA,\nB,ok\n");
  assert.equal(out.length, 1);
  assert.equal(out[0].customerName, "B");
});

test("CSV export neutralises spreadsheet formulas", () => {
  assert.equal(csvCell("=HYPERLINK(\"x\")"), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell("+1"), `"'+1"`);
  assert.equal(csvCell("@cmd"), `"'@cmd"`);
  assert.equal(csvCell("normal text"), `"normal text"`);
  assert.equal(toCSV(["a"], [["-2"]]), `"a"\r\n"'-2"`);
});
