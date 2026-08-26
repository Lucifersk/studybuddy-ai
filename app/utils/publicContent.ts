export type PublicPageKey =
  | "features" | "study-tools" | "pdf-to-flashcards" | "pdf-to-quiz"
  | "lecture-to-notes" | "lecture-transcription" | "ai-tutor-for-lectures"
  | "adaptive-practice" | "biology" | "computer-science";

export type PublicPage = {
  key: PublicPageKey;
  path: string;
  eyebrow: string;
  title: string;
  description: string;
  intro: string;
  audience: string;
  steps: readonly string[];
  benefits: readonly string[];
  limitation: string;
  example: string;
  faqs: readonly { question: string; answer: string }[];
  related: readonly PublicPageKey[];
  source: string;
};

export const PUBLIC_PAGES: Record<PublicPageKey, PublicPage> = {
  features: {
    key: "features", path: "/features", eyebrow: "A focused study workspace", title: "Study tools that stay connected",
    description: "Explore Buddy AI features for turning notes, PDFs and lectures into flashcards, quizzes, review sessions and study plans.",
    intro: "Buddy AI keeps the path from source material to active recall in one private workspace, so you can generate, study, review mistakes and return to due cards without rebuilding your material.",
    audience: "Students who want practical study outputs from material they already have.",
    steps: ["Add notes, a PDF or a lecture recording.", "Choose the output and difficulty that fit your goal.", "Study, review mistakes and revisit cards when they are due."],
    benefits: ["Flashcards and quizzes from your material", "Lecture transcription, chapters and grounded tutor answers", "Adaptive practice, spaced repetition and a mistake notebook", "Saved decks, exports and user-controlled reminders"],
    limitation: "AI output can be incomplete or inaccurate. Check important facts against your original material, especially for exams or professional subjects.",
    example: "Upload a biology handout, create 15 focused flashcards, take a quiz and send missed concepts to your review queue.",
    faqs: [{ question: "Does Buddy AI replace my notes?", answer: "No. It creates study aids from your material; your original source remains the reference." }, { question: "Can I use it without an account?", answer: "You can explore the public pages and try a private session. An account is required to save study sets and history." }],
    related: ["study-tools", "pdf-to-flashcards", "lecture-to-notes"], source: "features",
  },
  "study-tools": {
    key: "study-tools", path: "/study-tools", eyebrow: "Choose a study workflow", title: "AI study tools built around your material",
    description: "Compare Buddy AI tools for PDFs, lectures, flashcards, quizzes, adaptive practice and spaced repetition.",
    intro: "Start with the format you already have. Buddy AI extracts or transcribes the source, then helps you turn it into active recall instead of leaving it as another long document.",
    audience: "Learners deciding whether to study from notes, documents or recorded lectures.",
    steps: ["Pick a source workflow.", "Generate only the study output you need.", "Save useful material and continue from your dashboard."],
    benefits: ["PDF to flashcards and quizzes", "Lecture to transcript, notes and chapters", "Lecture-aware AI tutor", "Adaptive quizzes and daily review"],
    limitation: "Scanned PDFs may require OCR and very large sources can take longer. You can select pages to keep a study set focused.",
    example: "Use a lecture transcript for notes today, then generate flashcards from the same lecture before review day.",
    faqs: [{ question: "Which tool should I start with?", answer: "Choose the page that matches your source: PDF, pasted notes or lecture audio." }, { question: "Are tools connected?", answer: "Yes. Saved outputs can feed review, adaptive practice, analytics and your study plan." }],
    related: ["pdf-to-quiz", "lecture-transcription", "adaptive-practice"], source: "study_tools",
  },
  "pdf-to-flashcards": {
    key: "pdf-to-flashcards", path: "/pdf-to-flashcards", eyebrow: "PDF study tool", title: "Turn a PDF into focused flashcards",
    description: "Upload a digital or scanned PDF and create editable, exportable flashcards from selected pages with Buddy AI.",
    intro: "Buddy AI reads digital text and can use OCR for image-only pages. For long documents, select the useful range instead of forcing an entire textbook into one deck.",
    audience: "Students studying from handouts, readings, reports or scanned class material.",
    steps: ["Upload a PDF and let Buddy AI inspect its pages.", "Choose the full document or a focused page range.", "Generate flashcards, save the deck and review due cards."],
    benefits: ["Digital text and OCR support", "Page selection for large PDFs", "Difficulty and subject controls", "CSV and Anki-compatible export"],
    limitation: "OCR quality depends on scan clarity. Always compare important cards with the source before memorising them.",
    example: "Select pages 12–24 of a chemistry chapter and create cards for definitions, reactions and common exam traps.",
    faqs: [{ question: "What happens with a PDF over 2,000 words?", answer: "Buddy AI can process larger documents in sections. Choose relevant pages so each generation stays focused; the original PDF is not reduced to a 2,000-word text box." }, { question: "Can it read scanned PDFs?", answer: "It can try OCR on image-only pages. Clear, upright scans work best." }],
    related: ["pdf-to-quiz", "study-tools", "biology"], source: "pdf_flashcards",
  },
  "pdf-to-quiz": {
    key: "pdf-to-quiz", path: "/pdf-to-quiz", eyebrow: "PDF practice tool", title: "Create a quiz from your PDF",
    description: "Generate a focused practice quiz from chosen PDF pages, then review answers and weaknesses in Buddy AI.",
    intro: "Convert a passive reading into questions you must answer. Page selection, subject and difficulty controls help keep the quiz aligned with the part you are actually studying.",
    audience: "Students who want quick self-testing after reading a handout or chapter.",
    steps: ["Upload the document and select the relevant pages.", "Choose quiz settings and generate questions.", "Answer, inspect mistakes and practise weak areas again."],
    benefits: ["Focused page ranges", "Immediate answer review", "Mistake notebook integration", "Adaptive follow-up practice"],
    limitation: "Generated questions are study aids, not official exam questions. Verify ambiguous answers against your source.",
    example: "After reading a computer networks chapter, generate a medium-difficulty quiz and revisit missed protocol concepts.",
    faqs: [{ question: "Can I choose question difficulty?", answer: "Yes. Generation controls include difficulty and study focus." }, { question: "Does a wrong answer affect my notes?", answer: "No. It is recorded in your private practice history and can guide later review." }],
    related: ["pdf-to-flashcards", "adaptive-practice", "computer-science"], source: "pdf_quiz",
  },
  "lecture-to-notes": {
    key: "lecture-to-notes", path: "/lecture-to-notes", eyebrow: "Lecture learning", title: "Turn a lecture into structured study notes",
    description: "Transcribe a lecture, organise it into chapters and generate concise study notes grounded in the transcript.",
    intro: "Buddy AI keeps the transcript as the source and builds structured notes around detected topics, key concepts and study-relevant sections.",
    audience: "Students who record classes or have lecture audio they need to revisit efficiently.",
    steps: ["Record or upload lecture audio.", "Review the transcript and detected chapters.", "Generate notes, flashcards or a quiz from the lecture."],
    benefits: ["Editable transcript", "Topic chapters with timestamps", "Grounded lecture notes", "Connected flashcards and quizzes"],
    limitation: "Transcription accuracy varies with audio quality, accents, overlap and technical vocabulary. Review important names and formulas.",
    example: "Convert a 40-minute physiology lecture into chapter summaries, key concepts and a short recall deck.",
    faqs: [{ question: "Can I edit the transcript?", answer: "Yes. Correcting the transcript improves later lecture notes and tutor answers." }, { question: "Are notes copied from somewhere else?", answer: "They are generated from the lecture transcript you provide." }],
    related: ["lecture-transcription", "ai-tutor-for-lectures", "features"], source: "lecture_notes",
  },
  "lecture-transcription": {
    key: "lecture-transcription", path: "/lecture-transcription", eyebrow: "Audio to text", title: "Private lecture transcription for studying",
    description: "Record or upload a lecture and create an editable transcript ready for notes, chapters, flashcards and quizzes.",
    intro: "Transcription is the foundation of the lecture workspace. Once the words are reviewable, Buddy AI can organise topics and support grounded study actions.",
    audience: "Learners who need a searchable record of spoken classes or explanations.",
    steps: ["Record in the browser or add supported audio.", "Wait for transcription and correct important terms.", "Use the saved transcript for notes, tutor questions or practice."],
    benefits: ["Saved editable transcripts", "Timestamps and topic chapters", "Clear failure and retry states", "User-controlled deletion"],
    limitation: "Do not record people without permission. Audio quality and background noise affect accuracy, and provider limits may apply.",
    example: "Record a seminar, correct specialist vocabulary and jump back to the chapter where a concept was explained.",
    faqs: [{ question: "Is the transcript public?", answer: "No. Saved lectures are private to your signed-in workspace unless you explicitly use a separate sharing feature." }, { question: "Can it identify every speaker?", answer: "Buddy AI does not promise reliable speaker identification." }],
    related: ["lecture-to-notes", "ai-tutor-for-lectures", "study-tools"], source: "lecture_transcription",
  },
  "ai-tutor-for-lectures": {
    key: "ai-tutor-for-lectures", path: "/ai-tutor-for-lectures", eyebrow: "Ask your lecture", title: "Ask an AI tutor about your lecture",
    description: "Ask questions about a saved lecture and receive answers grounded in its transcript and topic chapters.",
    intro: "Buddy AI retrieves relevant transcript sections before answering, so you can inspect which parts of your lecture support the response.",
    audience: "Students who want explanations, hints and active recall based on a class they attended.",
    steps: ["Open a saved, transcribed lecture.", "Ask about the full lecture or a chapter.", "Use citations to revisit the relevant transcript section."],
    benefits: ["Transcript-grounded answers", "Chapter-level scope", "Socratic, hint and active-recall modes", "Clear answer citations"],
    limitation: "The tutor can misunderstand the transcript and should say when the lecture lacks enough evidence. Verify high-stakes answers.",
    example: "Ask why a lecturer contrasted two algorithms, then request a hint before explaining the difference yourself.",
    faqs: [{ question: "Does it search the open web?", answer: "The lecture tutor is designed to answer from your lecture context, not silently add unrelated sources." }, { question: "Can I ask about one chapter?", answer: "Yes. Chapter scope keeps retrieval focused." }],
    related: ["lecture-to-notes", "lecture-transcription", "adaptive-practice"], source: "lecture_tutor",
  },
  "adaptive-practice": {
    key: "adaptive-practice", path: "/adaptive-practice", eyebrow: "Target weak areas", title: "Adaptive practice that responds to your answers",
    description: "Practise with questions that adjust to your performance and focus on weak topics from saved Buddy AI material.",
    intro: "Adaptive practice uses your selected scope and recent responses to choose useful follow-up questions instead of repeating a fixed quiz forever.",
    audience: "Students who have studied once and need targeted practice before an exam.",
    steps: ["Choose a saved study set, lecture or weak topic.", "Answer a short sequence at an appropriate level.", "Review explanations and send mistakes to your next study loop."],
    benefits: ["Topic or study-set scope", "Difficulty adjustment", "Hints and explanations", "Weakness analytics without exposing study content"],
    limitation: "Difficulty estimates are approximate and improve with more responses. They are not a formal assessment score.",
    example: "After missing database normalisation questions, practise that topic until explanations are consistently correct.",
    faqs: [{ question: "Is adaptive practice the same as spaced repetition?", answer: "No. Adaptive practice changes question selection; spaced repetition schedules flashcard reviews over time." }, { question: "Can I use it as a guest?", answer: "A temporary session may work from generated material, while saved history requires an account." }],
    related: ["pdf-to-quiz", "ai-tutor-for-lectures", "computer-science"], source: "adaptive_practice",
  },
  biology: {
    key: "biology", path: "/study/biology", eyebrow: "Study biology", title: "Build active-recall biology study sets",
    description: "Turn biology notes, diagrams described in text, PDFs and lectures into focused flashcards, quizzes and review sessions.",
    intro: "Biology mixes vocabulary, processes and relationships. Buddy AI helps separate these into recallable prompts while keeping the source available for verification.",
    audience: "School, college and independent biology learners using their own course material.",
    steps: ["Add the chapter, handout or lecture.", "Choose a biology focus and suitable difficulty.", "Mix definition cards with process questions and review mistakes."],
    benefits: ["Cards for terms and functions", "Questions for pathways and comparisons", "Focused page ranges for large textbooks", "Spaced review of saved decks"],
    limitation: "Generated text cannot reliably interpret every unlabeled diagram or replace lab and clinical guidance. Verify scientific detail.",
    example: "Create cards that distinguish mitosis stages, then quiz the sequence and consequences of errors.",
    faqs: [{ question: "Can it study from a biology textbook PDF?", answer: "Use material you are allowed to upload and select the relevant pages. Clear text works better than complex diagram-only pages." }, { question: "Will it make medical advice?", answer: "Buddy AI is a study aid, not a source of medical diagnosis or treatment." }],
    related: ["pdf-to-flashcards", "pdf-to-quiz", "features"], source: "subject_biology",
  },
  "computer-science": {
    key: "computer-science", path: "/study/computer-science", eyebrow: "Study computer science", title: "Practise computer science concepts from your notes",
    description: "Create flashcards, quizzes and adaptive practice for algorithms, systems, databases and programming concepts.",
    intro: "Use Buddy AI for the concepts and explanations around code: definitions, trade-offs, complexity, architectures and step-by-step reasoning from your own course material.",
    audience: "Computer science students preparing from lecture notes, documentation excerpts and course PDFs.",
    steps: ["Add a focused topic or lecture.", "Generate questions that test reasoning, not only definitions.", "Practise weak areas and verify code examples by running them."],
    benefits: ["Concept and trade-off flashcards", "Scenario-based quizzes", "Lecture-aware tutor explanations", "Adaptive follow-up questions"],
    limitation: "Generated code may contain bugs or unsafe patterns. Run, test and review code in an appropriate environment.",
    example: "Turn indexing notes into cards for B-trees and hashing, then practise choosing an index for a query pattern.",
    faqs: [{ question: "Can it execute my code?", answer: "The study workspace focuses on learning material; do not assume generated snippets have been executed." }, { question: "Can I study one lecture chapter?", answer: "Yes. Chapter-scoped tools keep questions tied to that part of the transcript." }],
    related: ["pdf-to-quiz", "adaptive-practice", "ai-tutor-for-lectures"], source: "subject_computer_science",
  },
};

export const PUBLIC_PAGE_LIST = Object.values(PUBLIC_PAGES);
export const SUBJECT_KEYS = new Set<PublicPageKey>(["biology", "computer-science"]);

export function publicPage(key: PublicPageKey) { return PUBLIC_PAGES[key]; }
export function subjectPage(slug: string) {
  return slug === "biology" || slug === "computer-science" ? PUBLIC_PAGES[slug] : null;
}

