import assert from "node:assert/strict";
import test from "node:test";
import {
  createFlashcardExport,
  exportFlashcardsForAnki,
  exportFlashcardsToCsv,
  protectCsvFormula,
  sanitizeExportFilename,
} from "../app/utils/exportFlashcards.ts";

function parseCsv(value) {
  const input = value.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (quoted && character === '"' && input[index + 1] === '"') {
      field += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (!quoted && character === ",") {
      row.push(field);
      field = "";
    } else if (!quoted && character === "\r" && input[index + 1] === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      index += 1;
    } else {
      field += character;
    }
  }

  return rows;
}

test("CSV export preserves order, quotes, commas, multiline text, and Unicode", () => {
  const cards = [
    {
      question: 'What are "primary, secondary, and tertiary" structures?',
      answer: "Line 1\nLine 2, with an apostrophe: learner's",
    },
    { question: "é ₹ α β → हिंदी 😀", answer: "x² + H₂O" },
    { question: "Repeated card", answer: "Keep me" },
    { question: "Repeated card", answer: "Keep me" },
  ];
  const csv = exportFlashcardsToCsv("Biology, Final", cards);
  const rows = parseCsv(csv);

  assert.equal(csv.startsWith("\uFEFF"), true);
  assert.deepEqual(rows[0], ["Deck", "Question", "Answer"]);
  assert.equal(rows.length, cards.length + 1);
  assert.deepEqual(rows.slice(1), cards.map((card) => ["Biology, Final", card.question, card.answer]));
  assert.match(csv, /""primary, secondary, and tertiary""/);
});

test("CSV export neutralizes spreadsheet formulas without changing ordinary values", () => {
  const csv = createFlashcardExport("Safety", [
    { question: "=SUM(1,2)", answer: "+cmd" },
    { question: "  -10 degrees", answer: "@reference" },
  ], "csv");
  const rows = parseCsv(csv.content);

  assert.deepEqual(rows[1], ["Safety", "'=SUM(1,2)", "'+cmd"]);
  assert.deepEqual(rows[2], ["Safety", "  '-10 degrees", "'@reference"]);
  assert.equal(protectCsvFormula("Normal - value"), "Normal - value");
});

test("Anki text export uses explicit Front and Back columns with safe multiline HTML", () => {
  const anki = exportFlashcardsForAnki([
    { question: "What\tis α < β?", answer: "Line 1\r\nLine 2 & ₹" },
    { question: '# Heading "quoted"', answer: "हिंदी → 😀" },
  ]);
  const lines = anki.trimEnd().split("\n");

  assert.deepEqual(lines.slice(0, 3), ["#separator:Tab", "#html:true", "#columns:Front\tBack"]);
  assert.equal(lines.length, 5);
  assert.equal(lines[3], "What&#9;is α &lt; β?\tLine 1<br>Line 2 &amp; ₹");
  assert.equal(lines[4], "&#35; Heading \"quoted\"\tहिंदी → 😀");
});

test("filenames are path-safe, Unicode-friendly, bounded, and have a fallback", () => {
  assert.equal(sanitizeExportFilename('  Biology / Chapter: 4 * Final?  ', "csv"), "biology-chapter-4-final.csv");
  assert.equal(sanitizeExportFilename("हिंदी α β", "txt"), "हिंदी-α-β.txt");
  assert.equal(sanitizeExportFilename(" /\\:*?\"<>|\u0000 ", "csv"), "buddy-ai-flashcards.csv");
  assert.ok(sanitizeExportFilename("A".repeat(200), "csv").length <= 84);
});

test("large saved decks export every card without truncation", () => {
  const cards = Array.from({ length: 45 }, (_, index) => ({ question: `Question ${index}`, answer: `Answer ${index}` }));
  const csvRows = parseCsv(exportFlashcardsToCsv("Large PDF Deck", cards));
  const ankiLines = exportFlashcardsForAnki(cards).trimEnd().split("\n");

  assert.equal(csvRows.length, 46);
  assert.equal(csvRows.at(-1)[1], "Question 44");
  assert.equal(ankiLines.length, 48);
  assert.equal(ankiLines.at(-1), "Question 44\tAnswer 44");
});
