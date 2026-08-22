import { getChatGPTUser } from "../chatgpt-auth";
import { getD1Database } from "../../db/d1";
import { StudyPersistenceError, type D1DatabaseLike } from "./studyPersistence";

export async function authenticatedPersistenceContext() {
  const user = await getChatGPTUser();
  if (!user) throw new StudyPersistenceError("Sign in to save and access study sets.", 401);
  return { user, db: getD1Database() as unknown as D1DatabaseLike };
}

export async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new StudyPersistenceError("The request body must be valid JSON.", 400);
  }
}

export function persistenceErrorResponse(error: unknown, fallback: string): Response {
  if (error instanceof StudyPersistenceError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  return Response.json({ error: fallback }, { status: 503 });
}
