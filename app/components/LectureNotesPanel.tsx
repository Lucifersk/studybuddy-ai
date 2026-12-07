"use client";

import { useEffect, useState } from "react";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { LectureNotesConcept, LectureNotesDepth, LectureNotesDocument, SavedLectureNotes } from "../services/lectureNotesTypes";
import { generateLectureNotesRequest, saveLectureNotesRequest, TranscriptionRequestError } from "../services/lectureClient";
import { trackProductEvent } from "../utils/productAnalytics";

type Settings = { depth: LectureNotesDepth; subject: string; examType: string; includeBuddyExamples: boolean };
type RestoredNotes = { notes: LectureNotesDocument; settings: Settings; provider: string; model: string | null };
type Props = {
  user: ChatGPTUser | null;
  transcript?: string;
  lectureId?: string;
  initialNotes?: SavedLectureNotes | null;
  restored?: RestoredNotes | null;
  onSignInToSave?: () => void;
  onNotesChange?: (value: RestoredNotes | null) => void;
};

const stages = ["Reading the full transcript…", "Organizing topics and evidence…", "Building Learning Boost…", "Finalizing grounded study notes…"];
const defaultSettings: Settings = { depth: "standard", subject: "Auto-detect", examType: "General revision", includeBuddyExamples: false };
const subjectOptions = ["Auto-detect", "Computer Science", "Mathematics", "Physics", "Chemistry", "Biology", "English", "History", "Geography", "Economics", "Business Studies"];

function lines(value: string) { return value.split("\n").map((item) => item.trim()).filter(Boolean); }
function join(value: string[]) { return value.join("\n"); }

function ListEditor({ label, value, onChange, placeholder }: { label: string; value: string[]; onChange: (value: string[]) => void; placeholder?: string }) {
  if (!value.length) return null;
  return <section className="notes-section editable-list"><div className="notes-section-heading"><h3>{label}</h3><button type="button" onClick={() => onChange([])}>Remove section</button></div><textarea value={join(value)} placeholder={placeholder} onChange={(event) => onChange(lines(event.target.value))} /></section>;
}

function blankConcept(): LectureNotesConcept {
  return { title: "New concept", explanation: "", detailedPoints: [], simpleExplanation: "", whyItMatters: "", commonConfusion: null, connections: [], activeRecallQuestions: [""] };
}

function ReadList({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return <section className="notes-read-section"><h3>{title}</h3><ul>{items.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul></section>;
}

export function LectureNotesPanel({ user, transcript, lectureId, initialNotes, restored, onSignInToSave, onNotesChange }: Props) {
  const [notes, setNotes] = useState<LectureNotesDocument | null>(restored?.notes || initialNotes?.notes || null);
  const [settings, setSettings] = useState<Settings>(restored?.settings || (initialNotes ? { depth: initialNotes.notesDepth, subject: initialNotes.subject, examType: initialNotes.examType, includeBuddyExamples: initialNotes.includeBuddyExamples } : defaultSettings));
  const [customSubject, setCustomSubject] = useState(!subjectOptions.includes(restored?.settings.subject || initialNotes?.subject || defaultSettings.subject) ? (restored?.settings.subject || initialNotes?.subject || "") : "");
  const [provider, setProvider] = useState(restored?.provider || initialNotes?.provider || "smart-fallback");
  const [model, setModel] = useState<string | null>(restored?.model || initialNotes?.model || null);
  const [status, setStatus] = useState<"idle" | "generating" | "saving" | "saved">("idle");
  const [stage, setStage] = useState(0);
  const [error, setError] = useState("");
  const [revealed, setRevealed] = useState<Set<number>>(new Set());
  const [readingMode, setReadingMode] = useState(Boolean(restored?.notes || initialNotes?.notes));

  useEffect(() => {
    if (status !== "generating") return;
    const timer = window.setInterval(() => setStage((current) => Math.min(current + 1, stages.length - 1)), 2_200);
    return () => window.clearInterval(timer);
  }, [status]);

  useEffect(() => {
    onNotesChange?.(notes ? { notes, settings, provider, model } : null);
  }, [model, notes, onNotesChange, provider, settings]);

  const sourceLabel = provider === "smart-fallback" ? "Organized from your transcript" : "AI notes from your transcript";

  function replace(patch: Partial<LectureNotesDocument>) { setNotes((current) => current ? { ...current, ...patch } : current); setStatus("idle"); }

  async function generate() {
    if (notes && !window.confirm("Generate a new version? Your current notes will stay here unless the new generation finishes successfully.")) return;
    setStatus("generating"); setStage(0); setError("");
    try {
      const result = await generateLectureNotesRequest({ ...(lectureId ? { lectureId, transcript } : { transcript }), ...settings, generationRequestId: crypto.randomUUID() });
      setNotes(result.notes); setProvider(result.provider); setModel(result.model); setStatus("idle"); setRevealed(new Set()); setReadingMode(true);
      trackProductEvent("first_generation_completed", { sourceType: "lecture", studyMode: "lecture-notes" });
      trackProductEvent("first_value_reached", { sourceType: "lecture", studyMode: "lecture-notes" });
    } catch (caught) {
      setStatus("idle");
      setError(caught instanceof TranscriptionRequestError ? caught.message : "We couldn't generate lecture notes. Your transcript and existing notes are unchanged.");
    }
  }

  async function save() {
    if (!notes) return;
    if (!user) { onSignInToSave?.(); return; }
    if (!lectureId) { setError("Save the lecture transcript first, then save these notes."); return; }
    setStatus("saving"); setError("");
    try {
      await saveLectureNotesRequest(lectureId, { notesDepth: settings.depth, subject: settings.subject, examType: settings.examType, includeBuddyExamples: settings.includeBuddyExamples, notes, provider, model });
      setStatus("saved");
    } catch (caught) { setStatus("idle"); setError(caught instanceof Error ? caught.message : "We couldn't save these notes."); }
  }

  return <section id="lecture-ai-notes" className="lecture-notes-card" aria-labelledby="ai-notes-heading">
    <div className="notes-card-heading"><div><span className="step-label">AI study notes</span><h2 id="ai-notes-heading">Turn this lecture into a learning guide</h2><p>Grounded in the edited transcript. Long lectures are processed section by section with no 2,000-word cap.</p></div>{notes && <span className="notes-source">{sourceLabel}</span>}</div>
    {notes && <div className="notes-view-switch"><span>{readingMode ? "Reading view" : "Editing view"}</span><button className="secondary-button" type="button" onClick={() => setReadingMode((current) => !current)}>{readingMode ? "Edit notes" : "Read notes"}</button></div>}
    {(!notes || !readingMode) && <><div className="notes-controls">
      <label><span>Notes depth</span><select value={settings.depth} disabled={status === "generating"} onChange={(event) => setSettings((current) => ({ ...current, depth: event.target.value as LectureNotesDepth }))}><option value="concise">Concise</option><option value="standard">Standard</option><option value="detailed">Detailed</option></select></label>
      <div className="notes-subject-control"><label><span>Subject</span><select value={subjectOptions.includes(settings.subject) ? settings.subject : "__custom__"} disabled={status === "generating"} onChange={(event) => setSettings((current) => ({ ...current, subject: event.target.value === "__custom__" ? customSubject : event.target.value }))}>{subjectOptions.map((subject) => <option key={subject} value={subject}>{subject === "Auto-detect" ? "Auto-detect from transcript" : subject}</option>)}<option value="__custom__">Other subject…</option></select></label></div>
      <label><span>Study context</span><select value={settings.examType} disabled={status === "generating"} onChange={(event) => setSettings((current) => ({ ...current, examType: event.target.value }))}><option>General revision</option><option>School exam</option><option>University exam</option><option>Competitive exam</option><option>Interview preparation</option><option>Certification exam</option></select></label>
      {!subjectOptions.includes(settings.subject) ? <input className="notes-subject-extra" aria-label="Custom subject" placeholder="Type your subject" value={settings.subject} maxLength={80} disabled={status === "generating"} onChange={(event) => { setCustomSubject(event.target.value); setSettings((current) => ({ ...current, subject: event.target.value })); }} /> : settings.subject === "Auto-detect" ? <p className="notes-subject-help">Auto-detect reads the lecture transcript to identify its topics. Choose a subject to guide the notes.</p> : null}
      <label className="buddy-example-toggle"><input type="checkbox" checked={settings.includeBuddyExamples} disabled={status === "generating"} onChange={(event) => setSettings((current) => ({ ...current, includeBuddyExamples: event.target.checked }))} /><span>Add clearly labeled Buddy AI examples</span></label>
    </div>
    <div className="notes-generate-row"><button className="primary-button" type="button" disabled={status === "generating" || !settings.subject.trim() || (!lectureId && !transcript?.trim())} onClick={() => void generate()}>{status === "generating" ? "Generating…" : notes ? "Regenerate notes" : "Generate AI Notes"}</button>{notes && <small>Regeneration never replaces this version until the new one succeeds.</small>}</div></>}
    {status === "generating" && <div className="notes-progress" role="status"><div><span style={{ width: `${(stage + 1) / stages.length * 100}%` }} /></div><b>{stages[stage]}</b><p>Long transcripts may take a few minutes. Keep this tab open.</p></div>}
    {error && <div className="lecture-error" role="alert"><b>Notes need attention</b><p>{error}</p></div>}

    {notes && readingMode && <div className="lecture-notes-reading">
      <section className="notes-read-section notes-read-overview"><h3>Overview</h3><p>{notes.overview}</p></section>
      {notes.keyConcepts.length > 0 && <section className="notes-read-section"><h3>Key concepts</h3><div className="notes-read-concepts">{notes.keyConcepts.map((concept, index) => <article key={`${index}-${concept.title}`}><h4>{index + 1}. {concept.title}</h4><p>{concept.explanation}</p>{concept.detailedPoints.length > 0 && <ul>{concept.detailedPoints.map((point, pointIndex) => <li key={pointIndex}>{point}</li>)}</ul>}{concept.simpleExplanation && <p className="notes-read-simple"><strong>Simply put:</strong> {concept.simpleExplanation}</p>}{concept.whyItMatters && <p><strong>Why it matters:</strong> {concept.whyItMatters}</p>}{concept.commonConfusion && <p><strong>Common confusion:</strong> {concept.commonConfusion}</p>}{concept.connections.length > 0 && <p><strong>Connected to:</strong> {concept.connections.join(", ")}</p>}{concept.activeRecallQuestions.length > 0 && <div className="notes-read-recall"><strong>Think about</strong><ul>{concept.activeRecallQuestions.map((question, questionIndex) => <li key={questionIndex}>{question}</li>)}</ul></div>}</article>)}</div></section>}
      {notes.definitions.length > 0 && <section className="notes-read-section"><h3>Important definitions</h3><dl>{notes.definitions.map((definition, index) => <div key={`${index}-${definition.term}`}><dt>{definition.term}</dt><dd>{definition.definition}{definition.simpleWords && <span>Simply: {definition.simpleWords}</span>}</dd></div>)}</dl></section>}
      <ReadList title="Detailed notes" items={notes.detailedNotes} />
      {notes.lecturerExamples.length > 0 && <section className="notes-read-section"><h3>Lecturer examples</h3>{notes.lecturerExamples.map((example, index) => <article key={index}><h4>{example.title}</h4><p>{example.explanation}</p></article>)}</section>}
      {notes.buddyExamples.length > 0 && <section className="notes-read-section"><h3>Buddy AI examples</h3>{notes.buddyExamples.map((example, index) => <article key={index}><h4>{example.title}</h4><p>{example.explanation}</p></article>)}</section>}
      <ReadList title="Important facts" items={notes.importantFacts} />
      <ReadList title="Lecturer emphasis" items={notes.emphasizedPoints} />
      <ReadList title="Key takeaways" items={notes.keyTakeaways} />
      <ReadList title="Unclear in the transcript" items={notes.unclearPoints} />
      {notes.checkUnderstanding.length > 0 && <section className="notes-read-section"><h3>Check your understanding</h3>{notes.checkUnderstanding.map((question, index) => <article className="notes-read-question" key={index}><p><strong>{index + 1}.</strong> {question.question}</p><button type="button" onClick={() => setRevealed((current) => { const next = new Set(current); if (next.has(index)) next.delete(index); else next.add(index); return next; })}>{revealed.has(index) ? "Hide answer" : "Reveal answer"}</button>{revealed.has(index) && <p className="notes-read-simple">{question.answer}</p>}</article>)}</section>}
      <div className="notes-save-row"><button className="primary-button" type="button" disabled={status === "saving"} onClick={() => void save()}>{status === "saving" ? "Saving…" : status === "saved" ? "✓ Notes saved" : user ? "Save study notes" : "Sign in to save notes"}</button><a className="secondary-button link-button" href="#lecture-study-tools">Generate Flashcards ↓</a></div>
    </div>}
    {notes && !readingMode && <div className="lecture-notes-editor">
      <section className="notes-section"><div className="notes-section-heading"><h3>Overview</h3></div><textarea value={notes.overview} onChange={(event) => replace({ overview: event.target.value })} /></section>
      <section className="notes-section"><div className="notes-section-heading"><h3>Key Concepts + Learning Boost</h3><button type="button" onClick={() => replace({ keyConcepts: [...notes.keyConcepts, blankConcept()] })}>＋ Add concept</button></div>
        <div className="concept-editor-list">{notes.keyConcepts.map((concept, index) => <article className="concept-editor" key={`${concept.title}-${index}`}>
          <div className="concept-title-row"><input aria-label={`Concept ${index + 1} title`} value={concept.title} onChange={(event) => replace({ keyConcepts: notes.keyConcepts.map((item, itemIndex) => itemIndex === index ? { ...item, title: event.target.value } : item) })} /><button type="button" aria-label={`Remove ${concept.title}`} onClick={() => replace({ keyConcepts: notes.keyConcepts.filter((_, itemIndex) => itemIndex !== index) })}>×</button></div>
          <label><span>Lecture explanation</span><textarea value={concept.explanation} onChange={(event) => replace({ keyConcepts: notes.keyConcepts.map((item, itemIndex) => itemIndex === index ? { ...item, explanation: event.target.value } : item) })} /></label>
          {concept.detailedPoints.length > 0 && <label><span>Detailed points</span><textarea value={join(concept.detailedPoints)} onChange={(event) => replace({ keyConcepts: notes.keyConcepts.map((item, itemIndex) => itemIndex === index ? { ...item, detailedPoints: lines(event.target.value) } : item) })} /></label>}
          <label><span>Simple explanation <i>Buddy AI simplification</i></span><textarea value={concept.simpleExplanation} onChange={(event) => replace({ keyConcepts: notes.keyConcepts.map((item, itemIndex) => itemIndex === index ? { ...item, simpleExplanation: event.target.value } : item) })} /></label>
          <label><span>Why it matters</span><textarea value={concept.whyItMatters} onChange={(event) => replace({ keyConcepts: notes.keyConcepts.map((item, itemIndex) => itemIndex === index ? { ...item, whyItMatters: event.target.value } : item) })} /></label>
          {concept.commonConfusion && <label><span>Common confusion</span><textarea value={concept.commonConfusion} onChange={(event) => replace({ keyConcepts: notes.keyConcepts.map((item, itemIndex) => itemIndex === index ? { ...item, commonConfusion: event.target.value || null } : item) })} /></label>}
          {concept.connections.length > 0 && <label><span>Connected to</span><textarea value={join(concept.connections)} onChange={(event) => replace({ keyConcepts: notes.keyConcepts.map((item, itemIndex) => itemIndex === index ? { ...item, connections: lines(event.target.value) } : item) })} /></label>}
          <label><span>Active recall questions</span><textarea value={join(concept.activeRecallQuestions)} onChange={(event) => replace({ keyConcepts: notes.keyConcepts.map((item, itemIndex) => itemIndex === index ? { ...item, activeRecallQuestions: lines(event.target.value).slice(0, 2) } : item) })} /></label>
        </article>)}</div>
      </section>
      {notes.definitions.length > 0 && <section className="notes-section"><div className="notes-section-heading"><h3>Important Definitions</h3><button type="button" onClick={() => replace({ definitions: [] })}>Remove section</button></div><div className="definition-list">{notes.definitions.map((definition, index) => <article key={`${definition.term}-${index}`}><div className="definition-title-row"><input value={definition.term} aria-label={`Definition ${index + 1} term`} onChange={(event) => replace({ definitions: notes.definitions.map((item, itemIndex) => itemIndex === index ? { ...item, term: event.target.value } : item) })} /><button type="button" aria-label={`Remove ${definition.term}`} onClick={() => replace({ definitions: notes.definitions.filter((_, itemIndex) => itemIndex !== index) })}>×</button></div><textarea value={definition.definition} onChange={(event) => replace({ definitions: notes.definitions.map((item, itemIndex) => itemIndex === index ? { ...item, definition: event.target.value } : item) })} />{definition.simpleWords && <textarea aria-label={`${definition.term} in simple words`} value={definition.simpleWords} onChange={(event) => replace({ definitions: notes.definitions.map((item, itemIndex) => itemIndex === index ? { ...item, simpleWords: event.target.value || null } : item) })} />}<span>{definition.sourceType === "lecture" ? "From lecture" : "Buddy AI simplification"}</span></article>)}</div></section>}
      <ListEditor label="Detailed Notes" value={notes.detailedNotes} onChange={(detailedNotes) => replace({ detailedNotes })} />
      {notes.lecturerExamples.length > 0 && <section className="notes-section example-section"><div className="notes-section-heading"><h3>Lecturer Examples</h3><button type="button" onClick={() => replace({ lecturerExamples: [] })}>Remove section</button></div>{notes.lecturerExamples.map((example, index) => <article key={`${example.title}-${index}`}><input value={example.title} onChange={(event) => replace({ lecturerExamples: notes.lecturerExamples.map((item, itemIndex) => itemIndex === index ? { ...item, title: event.target.value } : item) })} /><textarea value={example.explanation} onChange={(event) => replace({ lecturerExamples: notes.lecturerExamples.map((item, itemIndex) => itemIndex === index ? { ...item, explanation: event.target.value } : item) })} /><span>From lecture</span></article>)}</section>}
      {notes.buddyExamples.length > 0 && <section className="notes-section example-section buddy-examples"><div className="notes-section-heading"><h3>Buddy AI Examples</h3><button type="button" onClick={() => replace({ buddyExamples: [] })}>Remove section</button></div>{notes.buddyExamples.map((example, index) => <article key={`${example.title}-${index}`}><input value={example.title} onChange={(event) => replace({ buddyExamples: notes.buddyExamples.map((item, itemIndex) => itemIndex === index ? { ...item, title: event.target.value } : item) })} /><textarea value={example.explanation} onChange={(event) => replace({ buddyExamples: notes.buddyExamples.map((item, itemIndex) => itemIndex === index ? { ...item, explanation: event.target.value } : item) })} /><span>AI-created example</span></article>)}</section>}
      <ListEditor label="Important Facts" value={notes.importantFacts} onChange={(importantFacts) => replace({ importantFacts })} />
      <ListEditor label="Lecturer Emphasis / Exam-Relevant Mentions" value={notes.emphasizedPoints} onChange={(emphasizedPoints) => replace({ emphasizedPoints })} />
      <ListEditor label="Key Takeaways" value={notes.keyTakeaways} onChange={(keyTakeaways) => replace({ keyTakeaways })} />
      <ListEditor label="Unclear in the Transcript" value={notes.unclearPoints} onChange={(unclearPoints) => replace({ unclearPoints })} />
      <section className="notes-section understanding-section"><div className="notes-section-heading"><h3>Check Your Understanding</h3><small>No scoring</small></div>{notes.checkUnderstanding.map((question, index) => <article key={`${question.question}-${index}`}><div><b>{index + 1}. </b><textarea value={question.question} onChange={(event) => replace({ checkUnderstanding: notes.checkUnderstanding.map((item, itemIndex) => itemIndex === index ? { ...item, question: event.target.value } : item) })} /></div><button type="button" onClick={() => setRevealed((current) => { const next = new Set(current); if (next.has(index)) next.delete(index); else next.add(index); return next; })}>{revealed.has(index) ? "Hide answer" : "Reveal answer"}</button>{revealed.has(index) && <textarea className="revealed-answer" value={question.answer} onChange={(event) => replace({ checkUnderstanding: notes.checkUnderstanding.map((item, itemIndex) => itemIndex === index ? { ...item, answer: event.target.value } : item) })} />}</article>)}</section>
      <div className="notes-add-sections" aria-label="Add notes sections"><span>Add section</span>{!notes.definitions.length && <button type="button" onClick={() => replace({ definitions: [{ term: "New term", definition: "", simpleWords: null, sourceType: "lecture" }] })}>Definition</button>}{!notes.detailedNotes.length && <button type="button" onClick={() => replace({ detailedNotes: ["New detailed point"] })}>Detailed notes</button>}{!notes.lecturerExamples.length && <button type="button" onClick={() => replace({ lecturerExamples: [{ title: "Lecturer example", explanation: "", sourceType: "lecture" }] })}>Lecturer example</button>}{!notes.buddyExamples.length && <button type="button" onClick={() => replace({ buddyExamples: [{ title: "Buddy AI example", explanation: "", sourceType: "ai_example" }] })}>Buddy AI example</button>}{!notes.importantFacts.length && <button type="button" onClick={() => replace({ importantFacts: ["New fact"] })}>Important facts</button>}{!notes.emphasizedPoints.length && <button type="button" onClick={() => replace({ emphasizedPoints: ["Only add an explicit lecturer emphasis."] })}>Lecturer emphasis</button>}{!notes.keyTakeaways.length && <button type="button" onClick={() => replace({ keyTakeaways: ["New takeaway"] })}>Takeaways</button>}{!notes.unclearPoints.length && <button type="button" onClick={() => replace({ unclearPoints: ["Unclear transcript point"] })}>Unclear points</button>}</div>
      <div className="notes-save-row"><button className="primary-button" type="button" disabled={status === "saving"} onClick={() => void save()}>{status === "saving" ? "Saving…" : status === "saved" ? "✓ Notes saved" : user ? "Save study notes" : "Sign in to save notes"}</button><a className="secondary-button link-button" href="#lecture-study-tools">Generate Flashcards ↓</a>{user && !lectureId && <small>Save the transcript first to attach these notes to your dashboard lecture.</small>}{!user && <small>Guest notes stay only in this tab.</small>}</div>
    </div>}
  </section>;
}
