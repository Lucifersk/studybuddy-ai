import { getD1Database } from "../../../../db/d1";
import type { D1DatabaseLike } from "../../../services/studyPersistence";
import { processReminderBatch } from "../../../services/notificationScheduler";
export const runtime="edge";
function authorized(request:Request){const secret=process.env.REMINDER_JOB_SECRET?.trim();if(!secret||secret.length<24)return false;const supplied=request.headers.get("authorization");return supplied===`Bearer ${secret}`;}
export async function POST(request:Request){if(!authorized(request))return Response.json({error:"Not found."},{status:404});try{return Response.json(await processReminderBatch(getD1Database() as unknown as D1DatabaseLike));}catch{return Response.json({error:"Reminder processing failed."},{status:503});}}
