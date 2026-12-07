import { usageRequestContext, usageResponse } from '../../services/usageRoute';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  const c = await usageRequestContext(request);
  if (!c.actor.userId) return usageResponse(c, { chats: [] });
  await c.db.prepare('CREATE TABLE IF NOT EXISTS study_chats (id TEXT NOT NULL, user_id TEXT NOT NULL, payload TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(user_id,id))').run();
  const rows = await c.db.prepare('SELECT payload FROM study_chats WHERE user_id=? ORDER BY updated_at DESC LIMIT 30').bind(c.actor.userId).all<{payload:string}>();
  const chats = rows.results.flatMap((row) => {
    try { return [JSON.parse(row.payload)]; } catch { return []; }
  });
  return usageResponse(c, { chats });
}
export async function PUT(request: Request) {
  const c = await usageRequestContext(request);
  if (!c.actor.userId) return usageResponse(c, { error: 'Sign in to save chat history.' },401);
  const raw = await request.text();
  if (raw.length > 2_000_000) return usageResponse(c,{error:'Chat is too large to save.'},413);
  let chat;
  try { chat=JSON.parse(raw); } catch { return usageResponse(c,{error:'Invalid chat.'},400); }
  if (!chat || typeof chat.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(chat.id) || typeof chat.title !== 'string' || chat.title.length > 120 || !Array.isArray(chat.messages) || chat.messages.length>100 || chat.messages.some((m: {role:string;content:string}) => !m || !['user','assistant'].includes(m.role) || typeof m.content!=='string' || m.content.length>16000) || (chat.notes !== undefined && (typeof chat.notes !== 'string' || chat.notes.length > 500_000))) return usageResponse(c,{error:'Invalid chat.'},400);
  await c.db.prepare('CREATE TABLE IF NOT EXISTS study_chats (id TEXT NOT NULL, user_id TEXT NOT NULL, payload TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(user_id,id))').run();
  await c.db.prepare('INSERT INTO study_chats (id,user_id,payload,updated_at) VALUES (?,?,?,?) ON CONFLICT(user_id,id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at').bind(chat.id,c.actor.userId,raw,Date.now()).run();
  return usageResponse(c,{saved:true});
}

export async function DELETE(request: Request) {
 const c=await usageRequestContext(request);
 if(!c.actor.userId)return usageResponse(c,{error:'Sign in required.'},401);
 const id=new URL(request.url).searchParams.get('id');
 if(!id||!/^[a-f0-9-]{36}$/i.test(id))return usageResponse(c,{error:'Invalid chat.'},400);
 const stored=await c.db.prepare('SELECT payload FROM study_chats WHERE user_id=? AND id=?').bind(c.actor.userId,id).first<{payload:string}>();
 let isProject=false;
 try { isProject=JSON.parse(stored?.payload||'null')?.project===true; } catch { /* A damaged row can still be removed. */ }
 if(isProject){
  await c.db.batch([
   c.db.prepare("DELETE FROM study_chats WHERE user_id=? AND json_valid(payload) AND json_extract(payload,'$.projectId')=?").bind(c.actor.userId,id),
   c.db.prepare('DELETE FROM study_chats WHERE user_id=? AND id=?').bind(c.actor.userId,id),
  ]);
 } else await c.db.prepare('DELETE FROM study_chats WHERE user_id=? AND id=?').bind(c.actor.userId,id).run();
 return usageResponse(c,{deleted:true});
}
