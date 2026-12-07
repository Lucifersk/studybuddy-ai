import { fetchProvider } from "./providerRuntime.ts";

export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b";

// Groq strict output supports a JSON Schema subset. Cardinality and numeric
// bounds are checked by the existing app validators after the response.
function groqSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(groqSchema);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !["minItems", "maxItems", "minimum", "maximum"].includes(key)).map(([key, child]) => [key, groqSchema(child)]));
}

function cleanJson(raw: string) {
  return raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
}

export async function requestGroqJson(
  prompt: string,
  schema: unknown,
  schemaName: string,
  instructions: string,
  model: string,
  fetcher: typeof fetch = fetch,
) {
  const schemaForGroq = groqSchema(schema);
  const baseRequest = {
      model,
      messages: [{ role: "system", content: instructions }, { role: "user", content: prompt }],
      // Groq's default 1,024 completion tokens can truncate structured notes.
      max_completion_tokens: schemaName === "lecture_study_notes" ? 16_384 : 8_192,
      ...(model.startsWith("openai/gpt-oss-") ? { reasoning_effort: "low" } : {}),
  };
  const send = (body: unknown) => fetchProvider("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GROQ_API_KEY || ""}` },
    body: JSON.stringify(body),
  }, fetcher);
  let response = await send({ ...baseRequest, response_format: { type: "json_schema", json_schema: { name: schemaName, strict: true, schema: schemaForGroq } } });
  if (response.status === 400) {
    const error = await response.clone().json().catch(() => null) as { error?: { message?: string } } | null;
    const message = error?.error?.message || "";
    if (/Generated JSON does not match the expected schema|max completion tokens reached/i.test(message)) {
      // Some complex Groq schemas intermittently fail constrained decoding.
      // Retry with a schema instruction; app validators still check the result.
      response = await send({ ...baseRequest,
        messages: [{ role: "system", content: `${instructions}\nReturn a JSON object matching this schema exactly: ${JSON.stringify(schemaForGroq)}` }, { role: "user", content: prompt }],
        response_format: { type: "json_object" },
      });
    }
  }
  if (!response.ok) throw new Error(`Groq request failed (${response.status}).`);
  const body = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  const raw = body.choices?.[0]?.message?.content;
  if (!raw) throw new Error("Groq returned an empty response.");
  return JSON.parse(cleanJson(raw)) as unknown;
}
