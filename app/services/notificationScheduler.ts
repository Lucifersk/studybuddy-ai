import type { D1DatabaseLike } from "./studyPersistence.ts";
import type { NotificationPreferences, ReminderSignals, StudyReminder } from "./notificationTypes.ts";
import { externalTimingAllowed, getBestReminderForUser, localClock, NOTIFICATION_LIMITS, reminderDedupeKey, zonedDayBounds } from "../utils/notificationEligibility.ts";
import { sendStudyReminderEmail } from "./studyReminderEmail.ts";

type UserRow = { user_id:string; account_email:string; paused:number; in_app_enabled:number; email_enabled:number; due_review_enabled:number; study_plan_enabled:number; exam_reminder_enabled:number; mistake_review_enabled:number; weekly_summary_enabled:number; quiet_hours_enabled:number; quiet_hours_start:string; quiet_hours_end:string; preferred_reminder_time:string; timezone:string; timezone_offset_minutes:number };
type SignalRow = { due_cards:number; pending_tasks:number; planned_minutes:number; exam_title:string|null; exam_date:string|null; repeated_mistakes:number; weak_topic_title:string|null; last_activity_at:number|null; studied_today:number; done_for_today:number; active_plan:number; weekly_study_days:number; weekly_cards:number; weekly_quizzes:number };
type DeliveryRow = { id:string;status:"pending"|"sent"|"failed"|"suppressed";attempts:number;next_attempt_at:number|null };

function reminderContext(type:StudyReminder["type"]){return type==="due_review"?"due_review_reminder":type==="study_plan"?"study_plan_reminder":type==="exam"?"exam_reminder":type==="mistake_review"?"mistake_reminder":type==="weak_topic"?"weak_topic_reminder":type==="weekly_progress"?"weekly_summary":"inactivity_reminder";}
async function safeEvent(db:D1DatabaseLike,userId:string,eventName:"reminder_eligible"|"reminder_sent"|"reminder_suppressed",type:StudyReminder["type"],now:number){
  await db.prepare("INSERT OR IGNORE INTO product_events (id,actor_key,user_id,guest_id,event_name,source_type,study_mode,plan,event_context,created_at) VALUES (?,?,?,NULL,?,NULL,NULL,NULL,?,?)").bind(crypto.randomUUID(),`user:${userId}`,userId,eventName,reminderContext(type),now).run();
  try {
    const [{trackServerEvent},usage]=await Promise.all([import("./productAnalyticsPersistence.ts"),import("./usagePersistence.ts")]);
    const actor=usage.actorForUser(userId,await usage.resolveAuthenticatedPlan(db,userId,now));
    await trackServerEvent(db,actor,eventName,{eventContext:reminderContext(type)},{dedupeKey:`reminder:${userId}:${type}:${eventName}:${new Date(now).toISOString().slice(0,10)}`,occurredAt:now});
  } catch { /* Notification scheduling and delivery remain authoritative. */ }
}

function prefs(row:UserRow):NotificationPreferences{return{paused:Boolean(row.paused),inAppEnabled:Boolean(row.in_app_enabled),emailEnabled:Boolean(row.email_enabled),dueReviewEnabled:Boolean(row.due_review_enabled),studyPlanEnabled:Boolean(row.study_plan_enabled),examReminderEnabled:Boolean(row.exam_reminder_enabled),mistakeReviewEnabled:Boolean(row.mistake_review_enabled),weeklySummaryEnabled:Boolean(row.weekly_summary_enabled),quietHoursEnabled:Boolean(row.quiet_hours_enabled),quietHoursStart:row.quiet_hours_start,quietHoursEnd:row.quiet_hours_end,preferredReminderTime:row.preferred_reminder_time,timezone:row.timezone,timezoneOffsetMinutes:row.timezone_offset_minutes};}
function dateDays(a:string,b:string){return Math.round((Date.parse(`${a}T00:00:00Z`)-Date.parse(`${b}T00:00:00Z`))/86_400_000);}

async function loadSignals(db:D1DatabaseLike,userId:string,preferences:NotificationPreferences,now:number):Promise<ReminderSignals>{
  const clock=localClock(now,preferences.timezone,preferences.timezoneOffsetMinutes);const day=zonedDayBounds(clock.localDate,preferences.timezone,preferences.timezoneOffsetMinutes);const weekStart=day.start-6*86_400_000;
  const row=await db.prepare(`SELECT
    (SELECT COUNT(*) FROM flashcard_review_states WHERE user_id=? AND next_review_at IS NOT NULL AND next_review_at<=?) due_cards,
    (SELECT COUNT(*) FROM study_plan_tasks t INNER JOIN study_plan_days d ON d.id=t.plan_day_id WHERE t.user_id=? AND d.plan_date=? AND t.status='pending') pending_tasks,
    (SELECT COALESCE(SUM(t.estimated_minutes),0) FROM study_plan_tasks t INNER JOIN study_plan_days d ON d.id=t.plan_day_id WHERE t.user_id=? AND d.plan_date=? AND t.status='pending') planned_minutes,
    (SELECT title FROM study_plans WHERE user_id=? AND status='active' AND exam_date IS NOT NULL ORDER BY exam_date LIMIT 1) exam_title,
    (SELECT exam_date FROM study_plans WHERE user_id=? AND status='active' AND exam_date IS NOT NULL ORDER BY exam_date LIMIT 1) exam_date,
    (SELECT COUNT(*) FROM mistake_records WHERE user_id=? AND status!='resolved' AND mistake_count>=2) repeated_mistakes,
    (SELECT topic_title FROM adaptive_answer_events WHERE user_id=? AND result IN ('correct','incorrect') GROUP BY topic_key,topic_title HAVING COUNT(*)>=6 AND AVG(CASE WHEN result='correct' THEN 1.0 ELSE 0.0 END)<=0.59 ORDER BY MAX(created_at) DESC LIMIT 1) weak_topic_title,
    (SELECT MAX(value) FROM (SELECT MAX(reviewed_at) value FROM flashcard_review_events WHERE user_id=? UNION ALL SELECT MAX(completed_at) FROM quiz_attempts WHERE user_id=? UNION ALL SELECT MAX(completed_at) FROM adaptive_practice_sessions WHERE user_id=? AND status='completed' UNION ALL SELECT MAX(completed_at) FROM study_plan_tasks WHERE user_id=? AND status='completed')) last_activity_at,
    ((SELECT COUNT(*) FROM flashcard_review_events WHERE user_id=? AND reviewed_at>=? AND reviewed_at<?)+(SELECT COUNT(*) FROM quiz_attempts WHERE user_id=? AND completed_at>=? AND completed_at<?)+(SELECT COUNT(*) FROM adaptive_practice_sessions WHERE user_id=? AND status='completed' AND completed_at>=? AND completed_at<?)+(SELECT COUNT(*) FROM study_plan_tasks WHERE user_id=? AND status='completed' AND completed_at>=? AND completed_at<?)) studied_today,
    COALESCE((SELECT done_for_today FROM notification_day_states WHERE user_id=? AND local_date=?),0) done_for_today,
    EXISTS(SELECT 1 FROM study_plans WHERE user_id=? AND status='active') active_plan,
    (SELECT COUNT(DISTINCT local_day) FROM (SELECT date((reviewed_at/1000)-(?*60),'unixepoch') local_day FROM flashcard_review_events WHERE user_id=? AND reviewed_at>=? UNION SELECT date((completed_at/1000)-(?*60),'unixepoch') FROM quiz_attempts WHERE user_id=? AND completed_at>=?)) weekly_study_days,
    (SELECT COUNT(*) FROM flashcard_review_events WHERE user_id=? AND reviewed_at>=?) weekly_cards,
    (SELECT COUNT(*) FROM quiz_attempts WHERE user_id=? AND completed_at>=?) weekly_quizzes`).bind(
      userId,now,userId,clock.localDate,userId,clock.localDate,userId,userId,userId,userId,userId,userId,userId,userId,
      userId,day.start,day.end,userId,day.start,day.end,userId,day.start,day.end,userId,day.start,day.end,userId,clock.localDate,userId,
      preferences.timezoneOffsetMinutes,userId,weekStart,preferences.timezoneOffsetMinutes,userId,weekStart,userId,weekStart,userId,weekStart).first<SignalRow>();
  const examDays=row?.exam_date?dateDays(row.exam_date,clock.localDate):null;const inactiveDays=row?.last_activity_at?Math.floor((now-Number(row.last_activity_at))/86_400_000):null;
  return{localDate:clock.localDate,localMinute:clock.localMinute,dayOfWeek:clock.dayOfWeek,dayEndsAt:day.end,doneForToday:Boolean(row?.done_for_today),studiedToday:Number(row?.studied_today||0)>0,dueCards:Number(row?.due_cards||0),pendingPlanTasks:Number(row?.pending_tasks||0),plannedMinutes:Number(row?.planned_minutes||0),examTitle:row?.exam_title||null,examDays:examDays!==null&&examDays>=0?examDays:null,repeatedMistakes:Number(row?.repeated_mistakes||0),weakTopicTitle:row?.weak_topic_title||null,inactiveDays,activePlan:Boolean(row?.active_plan),weeklyStudyDays:Number(row?.weekly_study_days||0),weeklyCardsReviewed:Number(row?.weekly_cards||0),weeklyQuizzes:Number(row?.weekly_quizzes||0),weeklyTopicsImproved:0};
}

async function deliver(db:D1DatabaseLike,user:UserRow,reminder:StudyReminder,now:number,fetcher:typeof fetch){
  const key=reminderDedupeKey(user.user_id,reminder,"email");let delivery=await db.prepare("SELECT id,status,attempts,next_attempt_at FROM notification_deliveries WHERE dedupe_key=?").bind(key).first<DeliveryRow>();
  if(delivery?.status==="sent"||delivery?.status==="suppressed"||Number(delivery?.attempts||0)>=NOTIFICATION_LIMITS.maxAttempts||(delivery?.next_attempt_at&&delivery.next_attempt_at>now))return"duplicate";
  if(!delivery){const id=crypto.randomUUID();await db.prepare("INSERT OR IGNORE INTO notification_deliveries (id,user_id,type,channel,local_date,scheduled_for,status,dedupe_key,attempts,created_at,updated_at) VALUES (?,?,?,?,?,?,'pending',?,0,?,?)").bind(id,user.user_id,reminder.type,"email",reminder.localDate,now,key,now,now).run();delivery={id,status:"pending",attempts:0,next_attempt_at:null};}
  try{const sent=await sendStudyReminderEmail({to:user.account_email,reminder,idempotencyKey:key,fetcher});await db.prepare("UPDATE notification_deliveries SET status='sent',sent_at=?,attempts=attempts+1,next_attempt_at=NULL,provider_message_id=?,provider_error_code=NULL,updated_at=? WHERE id=? AND user_id=?").bind(now,sent.providerMessageId,now,delivery.id,user.user_id).run();return"sent";}catch(error){const code=(error instanceof Error?error.message:"provider_error").slice(0,80);await db.prepare("UPDATE notification_deliveries SET status='failed',attempts=attempts+1,next_attempt_at=?,provider_error_code=?,updated_at=? WHERE id=? AND user_id=?").bind(now+NOTIFICATION_LIMITS.retryDelayMs,code,now,delivery.id,user.user_id).run();return"failed";}
}

export async function processReminderBatch(db:D1DatabaseLike,now=Date.now(),fetcher:typeof fetch=fetch){
  const users=await db.prepare("SELECT * FROM notification_preferences WHERE email_enabled=1 AND paused=0 AND account_email IS NOT NULL ORDER BY updated_at LIMIT ?").bind(NOTIFICATION_LIMITS.batchSize).all<UserRow>();
  const result={processed:0,sent:0,failed:0,suppressed:0,duplicates:0};
  for(const user of users.results){result.processed++;const preferences=prefs(user);const signals=await loadSignals(db,user.user_id,preferences,now);const candidate=getBestReminderForUser(signals,preferences,"email");if(candidate)await safeEvent(db,user.user_id,"reminder_eligible",candidate.type,now);
    const [daily,weekly]=await Promise.all([db.prepare("SELECT COUNT(*) count FROM notification_deliveries WHERE user_id=? AND channel='email' AND local_date=? AND status IN ('pending','sent')").bind(user.user_id,signals.localDate).first<{count:number}>(),db.prepare("SELECT COUNT(*) count FROM notification_deliveries WHERE user_id=? AND channel='email' AND sent_at>=? AND status='sent'").bind(user.user_id,now-7*86_400_000).first<{count:number}>()]);
    if(!candidate||!externalTimingAllowed(signals,preferences)||signals.studiedToday&&candidate.type!=="weekly_progress"||Number(daily?.count||0)>=NOTIFICATION_LIMITS.externalPerDay||Number(weekly?.count||0)>=NOTIFICATION_LIMITS.externalPerWeek){result.suppressed++;if(candidate)await safeEvent(db,user.user_id,"reminder_suppressed",candidate.type,now);continue;}
    const status=await deliver(db,user,candidate,now,fetcher);if(status==="sent"){result.sent++;await safeEvent(db,user.user_id,"reminder_sent",candidate.type,now);}else if(status==="failed")result.failed++;else result.duplicates++;
  }return result;
}
