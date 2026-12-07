import assert from "node:assert/strict";
import test from "node:test";
import { requestGroqJson } from "../app/utils/groqProvider.ts";
import { extractLectureChunk, LECTURE_GROUNDING_INSTRUCTIONS } from "../app/services/lectureNotesProvider.ts";
import { GET as getTranscriptionStatus } from "../app/api/transcribe/route.ts";

function withEnv(values, run) {
  const before = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  return Promise.resolve().then(run).finally(() => {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
}

test("Groq requests strict structured JSON with server-only authorization", async () => withEnv({ GROQ_API_KEY: "test-server-key" }, async () => {
  const schema = { type: "object", required: ["items"], additionalProperties: false, properties: { items: { type: "array", minItems: 1, items: { type: "string" } } } };
  let url; let init;
  const result = await requestGroqJson("Make a card", schema, "study_cards", "Use supplied content only", "openai/gpt-oss-20b", async (input, options) => {
    url = input; init = options;
    return Response.json({ choices: [{ message: { content: '{"items":["card"]}' } }] });
  });
  assert.equal(url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(init.headers.Authorization, "Bearer test-server-key");
  const body = JSON.parse(init.body);
  assert.equal(body.model, "openai/gpt-oss-20b");
  assert.equal(body.max_completion_tokens, 8192);
  assert.equal(body.reasoning_effort, "low");
  assert.equal(body.response_format.json_schema.strict, true);
  assert.equal(body.response_format.json_schema.schema.properties.items.minItems, undefined);
  assert.deepEqual(result, { items: ["card"] });
  assert.doesNotMatch(init.body, /test-server-key/);
}));

test("Groq handles grounded lecture extraction with the configured provider", async () => withEnv({ GROQ_API_KEY: "test-key", LECTURE_NOTES_PROVIDER: "groq", GROQ_LECTURE_NOTES_MODEL: "openai/gpt-oss-20b" }, async () => {
  let body;
  const result = await extractLectureChunk("Mitochondria release usable energy through cellular respiration.", 0, 1, async (_url, init) => {
    body = JSON.parse(init.body);
    return Response.json({ choices: [{ message: { content: JSON.stringify({ overview: "Cell energy", concepts: [{ title: "Mitochondria", explanation: "Release energy through respiration", details: [] }], definitions: [], lecturerExamples: [], importantFacts: ["Mitochondria release usable energy through cellular respiration."], emphasizedPoints: [], unclearPoints: [] }) } }] });
  });
  assert.equal(result.provider, "groq");
  assert.equal(result.model, "openai/gpt-oss-20b");
  assert.ok(body.messages[0].content.startsWith(LECTURE_GROUNDING_INSTRUCTIONS));
  assert.match(body.messages[0].content, /TRUSTED BUDDY AI PRODUCT IDENTITY/);
  assert.match(body.messages[1].content, /Mitochondria release usable energy/);
}));

test("Groq retries a constrained decoding failure as validated JSON object mode", async () => withEnv({ GROQ_API_KEY: "test-key" }, async () => {
  const calls = [];
  const schema = { type: "object", additionalProperties: false, required: ["answer"], properties: { answer: { type: "string" } } };
  const result = await requestGroqJson("Question", schema, "answer", "Use source only", "openai/gpt-oss-20b", async (_url, init) => {
    calls.push(JSON.parse(init.body));
    return calls.length === 1
      ? Response.json({ error: { message: "Generated JSON does not match the expected schema." } }, { status: 400 })
      : Response.json({ choices: [{ message: { content: '{"answer":"grounded"}' } }] });
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].response_format.type, "json_schema");
  assert.equal(calls[1].response_format.type, "json_object");
  assert.match(calls[1].messages[0].content, /schema exactly/);
  assert.deepEqual(result, { answer: "grounded" });
}));

test("recorder availability includes a Groq key and respects explicit provider choice", async () => withEnv({ GROQ_API_KEY: "test-key", OPENAI_API_KEY: undefined, TRANSCRIPTION_PROVIDER: "auto" }, async () => {
  assert.deepEqual(await (await getTranscriptionStatus()).json(), { available: true });
  process.env.TRANSCRIPTION_PROVIDER = "openai";
  assert.deepEqual(await (await getTranscriptionStatus()).json(), { available: false });
}));
