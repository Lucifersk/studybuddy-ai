import { getLectureChatUsageSummary, reserveLectureChatRequest, completeLectureChatRequest, failLectureChatRequest } from "../../../../services/lectureChatUsagePersistence.ts";
import { createLectureConversation, getLectureConversation, getLectureTutorIndexStatus, listLectureConversations, retrieveLectureContext, saveLectureTutorTurn } from "../../../../services/lectureTutorPersistence.ts";
import { askLectureTutor } from "../../../../services/lectureTutorProvider.ts";
import type { LectureTutorScope } from "../../../../services/lectureTutorTypes.ts";
import { StudyPersistenceError } from "../../../../services/studyPersistence.ts";
import { UsagePersistenceError } from "../../../../services/usagePersistence.ts";
import { usageErrorResponse, usageRequestContext, usageResponse, type UsageRequestContext } from "../../../../services/usageRoute.ts";
import { ProviderConfigurationError } from "../../../../utils/providerRuntime.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";
type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, routeContext: RouteContext) {
  let context: UsageRequestContext | null = null;
  try {
    const { id } = await routeContext.params;
    context = await usageRequestContext(request);
    if (!context.actor.userId) throw new UsagePersistenceError("Sign in to use Ask Buddy with saved lectures.", "authentication_required", 401);
    const [conversations, index, usage] = await Promise.all([
      listLectureConversations(context.db, context.actor.userId, id),
      getLectureTutorIndexStatus(context.db, context.actor.userId, id),
      getLectureChatUsageSummary(context.db, context.actor),
    ]);
    return usageResponse(context, { conversations, index, usage });
  } catch (error) {
    if (error instanceof UsagePersistenceError) return usageErrorResponse(context, error);
    const status = error instanceof StudyPersistenceError ? error.status : 500;
    const message = error instanceof Error ? error.message : "Ask Buddy couldn't load.";
    return context ? usageResponse(context, { error: "lecture_tutor_load_failed", message }, status) : Response.json({ error: "lecture_tutor_load_failed", message }, { status });
  }
}

export async function POST(request: Request, routeContext: RouteContext) {
  let context: UsageRequestContext | null = null;
  let requestId = "";
  let reserved = false;
  try {
    const [{ id }, body] = await Promise.all([routeContext.params, request.json() as Promise<Record<string, unknown>>]);
    if (!body || typeof body !== "object" || Array.isArray(body) || "userId" in body) throw new StudyPersistenceError("Tutor request is invalid.", 400);
    const question = typeof body.question === "string" ? body.question.trim() : "";
    if (!question || question.length > 3_000) throw new StudyPersistenceError("Ask a question up to 3,000 characters.", 400);
    requestId = typeof body.requestId === "string" ? body.requestId : "";
    context = await usageRequestContext(request);
    if (!context.actor.userId) throw new UsagePersistenceError("Sign in to use Ask Buddy with saved lectures.", "authentication_required", 401);
    const scope: LectureTutorScope = body.scope === "chapter" ? "chapter" : "lecture";
    const chapterId = scope === "chapter" && typeof body.chapterId === "string" ? body.chapterId : null;
    const conversationId = typeof body.conversationId === "string" && body.conversationId
      ? body.conversationId
      : (await createLectureConversation(context.db, context.actor.userId, id, scope, chapterId)).id;
    const conversation = await getLectureConversation(context.db, context.actor.userId, id, conversationId);
    const history = conversation.messages.slice(-16);
    const recentUserContext = history.filter((message) => message.role === "user").slice(-2).map((message) => message.content.slice(0, 1_000)).join("\n");
    const retrieval = await retrieveLectureContext(context.db, context.actor.userId, id, question, conversation.scope, conversation.chapterId, recentUserContext, 5);
    const reservation = await reserveLectureChatRequest(context.db, context.actor, requestId, conversationId);
    if (reservation.duplicate && reservation.request.response_message_id) {
      const duplicateConversation = await getLectureConversation(context.db, context.actor.userId, id, conversationId);
      const assistantIndex = duplicateConversation.messages.findIndex((message) => message.id === reservation.request.response_message_id);
      const assistantMessage = duplicateConversation.messages[assistantIndex];
      const userMessage = duplicateConversation.messages[Math.max(0, assistantIndex - 1)];
      if (assistantMessage && userMessage) return usageResponse(context, { conversation: duplicateConversation, userMessage, assistantMessage, usage: await getLectureChatUsageSummary(context.db, context.actor), index: retrieval.index, duplicate: true });
    }
    reserved = true;
    const scopeLabel = conversation.scope === "chapter" ? `Current Chapter${conversation.chapterTitle ? `: ${conversation.chapterTitle}` : ""}` : "Entire Lecture";
    const generated = await askLectureTutor({ question, chunks: retrieval.chunks, history, scopeLabel });
    const sources = retrieval.chunks.slice(0, 5).map(({ label, chapterTitle, startTimeSeconds, startTextOffset, endTextOffset }) => ({ label, chapterTitle, startTimeSeconds, startTextOffset, endTextOffset }));
    const saved = await saveLectureTutorTurn(context.db, context.actor.userId, id, conversationId, question, generated.response, sources);
    const completed = await completeLectureChatRequest(context.db, context.actor, requestId, saved.assistantMessageId, generated.provider, generated.model, generated.source === "ai");
    reserved = false;
    return usageResponse(context, { conversation: saved.conversation, userMessage: saved.userMessage, assistantMessage: saved.assistantMessage, usage: completed.usage, index: retrieval.index });
  } catch (error) {
    if (context && requestId && reserved) {
      try { await failLectureChatRequest(context.db, context.actor, requestId); } catch { /* Preserve original failure. */ }
    }
    if (error instanceof UsagePersistenceError) return usageErrorResponse(context, error);
    const status = error instanceof StudyPersistenceError ? error.status : 503;
    const message = error instanceof StudyPersistenceError || error instanceof ProviderConfigurationError ? error.message : "I couldn't search this lecture right now. Please try again.";
    return context ? usageResponse(context, { error: "lecture_tutor_failed", message }, status) : Response.json({ error: "lecture_tutor_failed", message }, { status });
  }
}
