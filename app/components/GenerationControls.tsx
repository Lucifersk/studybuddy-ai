"use client";

import type { Difficulty, ExamType, GenerationSettings, SubjectChoice } from "../types";
import {
  DIFFICULTIES,
  EXAM_TYPES,
  FLASHCARD_COUNTS,
  LARGE_PDF_FLASHCARD_COUNTS,
  LARGE_PDF_QUIZ_COUNTS,
  QUIZ_COUNTS,
  SUBJECTS,
  generationSettingsError,
  labelForDifficulty,
  labelForSubject,
} from "../utils/generationSettings";

type Props = {
  settings: GenerationSettings;
  isLargePdf: boolean;
  largeContentKind?: "PDF" | "lecture";
  onChange: (settings: GenerationSettings) => void;
};

export function GenerationControls({ settings, isLargePdf, largeContentKind = "PDF", onChange }: Props) {
  const flashcardCounts = isLargePdf ? LARGE_PDF_FLASHCARD_COUNTS : FLASHCARD_COUNTS;
  const quizCounts = isLargePdf ? LARGE_PDF_QUIZ_COUNTS : QUIZ_COUNTS;
  const customSubjectError = generationSettingsError(settings);

  function update(patch: Partial<GenerationSettings>) {
    onChange({ ...settings, ...patch });
  }

  return (
    <details className="generation-controls">
      <summary>
        <span><b>Customize generation</b><small>{labelForDifficulty(settings.difficulty)} · {labelForSubject(settings) || "Custom subject"} · {settings.flashcardCount} cards / {settings.quizQuestionCount} questions</small></span>
        <span className="customize-toggle" aria-hidden="true">⌄</span>
      </summary>
      <div className="generation-fields">
        <label>
          <span>Difficulty</span>
          <select value={settings.difficulty} onChange={(event) => update({ difficulty: event.target.value as Difficulty })}>
            {DIFFICULTIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        <label>
          <span>Subject</span>
          <select value={settings.subject} onChange={(event) => update({ subject: event.target.value as SubjectChoice })}>
            {SUBJECTS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        {settings.subject === "other" && (
          <label className="custom-subject-field">
            <span>Custom subject</span>
            <input
              type="text"
              value={settings.customSubject}
              maxLength={60}
              aria-invalid={Boolean(customSubjectError)}
              aria-describedby={customSubjectError ? "custom-subject-error" : undefined}
              onChange={(event) => update({ customSubject: event.target.value })}
            />
            <small>{settings.customSubject.length} / 60</small>
          </label>
        )}
        <label>
          <span>Exam type</span>
          <select value={settings.examType} onChange={(event) => update({ examType: event.target.value as ExamType })}>
            {EXAM_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        <label>
          <span>Number of flashcards</span>
          <select value={settings.flashcardCount} onChange={(event) => update({ flashcardCount: Number(event.target.value) })}>
            {flashcardCounts.map((count) => <option key={count} value={count}>{count}</option>)}
          </select>
        </label>
        <label>
          <span>Number of quiz questions</span>
          <select value={settings.quizQuestionCount} onChange={(event) => update({ quizQuestionCount: Number(event.target.value) })}>
            {quizCounts.map((count) => <option key={count} value={count}>{count}</option>)}
          </select>
        </label>
      </div>
      {customSubjectError && <p className="settings-error" id="custom-subject-error" role="alert">{customSubjectError}</p>}
      {isLargePdf && <p className="generation-help">The total you choose is shared across {largeContentKind} sections, not repeated for every section.</p>}
    </details>
  );
}
