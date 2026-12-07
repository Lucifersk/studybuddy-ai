import assert from "node:assert/strict";
import test from "node:test";
import { retrieveStudyTutorPassages } from "../app/services/studyTutorProvider.ts";

const pages = [
  { pageNumber: 2, text: "Java classes define objects and inheritance allows a child class to reuse behavior from a parent class." },
  { pageNumber: 8, text: "Java garbage collection automatically reclaims heap memory from objects that are no longer reachable." },
  { pageNumber: 15, text: "Java exception handling uses try, catch, finally, and throw to manage runtime errors." },
];

function sourceWithSpans(items) {
  let source = "";
  const spans = [];
  for (const page of items) {
    if (source) source += "\n\n";
    const start = source.length;
    source += page.text;
    spans.push({ pageNumber: page.pageNumber, start, end: source.length });
  }
  return { source, spans };
}

test("large PDF retrieval ranks the page that contains the requested concept", () => {
  const { source, spans } = sourceWithSpans(Array.from({ length: 90 }, (_, index) => pages[index % pages.length]));
  const result = retrieveStudyTutorPassages(source, "How does Java garbage collection reclaim heap memory?", [], spans);
  assert.ok(result.length > 0);
  assert.ok(result[0].pageNumbers.includes(8));
  assert.match(result[0].text, /objects that are no longer reachable/i);
});

test("follow-up retrieval uses recent user context but gives the current question priority", () => {
  const { source, spans } = sourceWithSpans(pages);
  const followUp = retrieveStudyTutorPassages(source, "Why does it do that?", [{ role: "user", content: "How does Java garbage collection work?" }], spans);
  assert.ok(followUp[0].pageNumbers.includes(8));
  const newTopic = retrieveStudyTutorPassages(source, "What does inheritance mean?", [{ role: "user", content: "How does Java garbage collection work?" }], spans);
  assert.ok(newTopic[0].pageNumbers.includes(2));
});

test("unmatched questions do not receive unrelated source passages", () => {
  const { source, spans } = sourceWithSpans(pages);
  assert.deepEqual(retrieveStudyTutorPassages(source, "What is the capital of Iceland?", [], spans), []);
});

test("passage windows retain page provenance even when one page needs multiple windows", () => {
  const longText = `${"Java garbage collection reclaims unreachable heap objects. ".repeat(90)}\n${"Java inheritance shares behavior between parent and child classes. ".repeat(90)}`;
  const result = retrieveStudyTutorPassages(longText, "How are unreachable heap objects reclaimed?", [], [{ pageNumber: 21, start: 0, end: longText.length }]);
  assert.ok(result.length > 1);
  assert.ok(result.every((passage) => passage.pageNumbers.includes(21)));
});

test("explicit page questions retrieve that page even without matching topic words", () => {
  const {source, spans} = sourceWithSpans(pages);
  const found = retrieveStudyTutorPassages(source, 'Explain page 8 in 50 words', [], spans);
  assert.ok(found.length > 0);
  assert.ok(found.every(p => p.pageNumbers.includes(8)));
  assert.deepEqual(retrieveStudyTutorPassages(source, 'Explain page 99', [], spans), []);
});

test("broad PDF topic question retrieves passages from multiple project files", () => {
  const source = "[Source: java.pdf]\n[PDF page 1]\nContents: classes, inheritance, exceptions.\n\n[Source: database.pdf]\n[PDF page 1]\nContents: SQL joins, indexes, transactions.";
  const spans = [...source.matchAll(/\[PDF page (\d+)\]/g)].map((match, index, all) => ({ pageNumber: Number(match[1]), start: match.index, end: all[index + 1]?.index ?? source.length }));
  const found = retrieveStudyTutorPassages(source, "Tell me about the topics in the PDF", [], spans);
  assert.deepEqual(new Set(found.map(p => p.sourceName)), new Set(["java.pdf", "database.pdf"]));
});
