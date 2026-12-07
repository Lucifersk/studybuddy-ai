# Buddy AI smoke test plan

Run this checklist on the same build and URL that you intend to share with users. Use a disposable test account, a small digital PDF, a scanned PDF, and a disposable lecture recording. Record the date, browser, environment, result, and any failing request or screenshot for each run. Never put API keys, OTPs, or private lecture content in the record.

## Before the browser checks

1. Run `npm test` and `npm run build:vercel` from the project root. Both must finish successfully.
2. Confirm Supabase, the database connection, and the AI/transcription provider are configured for this environment. For email login outside the Supabase project team, use a configured mail sender.
3. Open the app in Chrome with DevTools Network and Console available. Use an incognito window for the guest steps.

## 1. Sign in, profile, and sign out

1. As a guest, open `/settings/profile`. **Pass:** the app sends you to login and returns to the profile after sign-in.
2. Try Google sign-in and, separately, email six-digit code sign-in with test accounts. **Pass:** each method reaches the app without a callback error. Check the real email template contains a code before testing the email path.
3. Complete the profile with a name, study level, institution, course, year, subject, and goal. Save, leave the page, and reopen it. **Pass:** the same values load; the account badge shows the saved name. Email is read-only.
4. Log out, revisit `/settings/profile`, then sign in again. **Pass:** the protected page requires login while signed out, and saved profile details remain after signing back in.
5. Open **Settings** in the navbar. **Pass:** the original Study reminders page opens. Open the account badge. **Pass:** the separate Profile page opens.

## 2. PDF to grounded study material

1. Upload a digital PDF whose text you can inspect. **Pass:** extracted text and page range match the PDF before generation.
2. Generate five flashcards and five quiz questions. **Pass:** each answer is supported by the uploaded material, quiz options have one clear correct answer, and no unrelated or invented topic appears.
3. Save the study set, refresh, and open Ask Buddy for it. Ask one answerable question and one question absent from the PDF. **Pass:** the first response uses relevant source passages; the second identifies the missing support rather than inventing a passage.
4. Repeat with a scanned PDF. **Pass:** OCR produces readable text for the selected pages, or the UI clearly explains why extraction cannot continue. Do not score quiz quality until the extracted text is correct.
5. Repeat with a PDF above the old 2,000-word note limit. **Pass:** page/chunk selection is clear and the generated result stays grounded in the selected source.

## 3. Lecture recording to transcript

1. Permit the microphone and record a disposable lecture for at least five minutes. Stop at a time you choose. **Pass:** recording stops immediately and transcription starts without a `413` request error.
2. Check the transcript against several spoken sentences, edit one error, and save. **Pass:** the saved lecture reopens with the edited transcript.
3. Generate notes, then ask Buddy a question about a spoken point and one unrelated question. **Pass:** the grounded reply points to a relevant transcript passage; an unsupported point is identified as such.
4. With another disposable recording, test an interrupted transcription and its retry control. **Pass:** the UI explains the failure and preserves retryable audio in the current tab. Do not use a valuable lecture for this destructive test.

## Result record

| Date / build | Environment / browser | Flow | Pass or fail | Evidence / issue |
| --- | --- | --- | --- | --- |
|  |  | Sign in and profile |  |  |
|  |  | Digital and scanned PDF |  |  |
|  |  | Lecture recording |  |  |

Do not mark the build ready to share if a core flow fails, generated answers are unsupported, or the same sign-in method fails on a fresh session.
