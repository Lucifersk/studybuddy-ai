import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../services/persistenceRoute";
import { saveStudySet, StudyPersistenceError } from "../../services/studyPersistence";
import { attachReferralFromRequest } from "../../services/referralPersistence.ts";
import { REFERRAL_COOKIE } from "../../utils/referralConfig.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const [{ db, user }, body] = await Promise.all([
      authenticatedPersistenceContext(),
      readJsonBody(request),
    ]);
    if (body && typeof body === "object" && !Array.isArray(body) && (body as { sourceType?: unknown }).sourceType === "lecture") {
      throw new StudyPersistenceError("Save lecture study material from its lecture page.", 400);
    }
    const attribution = await attachReferralFromRequest(db, user, request);
    const saved = await saveStudySet(db, user.userId, body);
    const response = Response.json(saved, { status: saved.duplicate ? 200 : 201 });
    if (attribution.clearCookie) response.headers.append("Set-Cookie", `${REFERRAL_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${new URL(request.url).protocol === "https:" ? "; Secure" : ""}`);
    return response;
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't save this study set. Try again.");
  }
}
