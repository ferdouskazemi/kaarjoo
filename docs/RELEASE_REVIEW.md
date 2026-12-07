# Kaarjoo release review (2026-12-05 / 2026-12-06)

A full review before production (owner request: "review the whole program, list everything, test
it, and give me the final result; it must search every source; it is going to production").
Everything below was checked on Windows 11 (x64) with the build installed on the owner's computer.

## 1. What the app does

### Profile and documents
| Part | What it does |
|---|---|
| Résumé reading | PDF, Word, text and images (OCR); English and Persian; Persian (Jalali) dates; contact, jobs, degrees, skills, certifications |
| AI review of the résumé | Local model in the background after the fast reading. With a working GPU every part is reviewed; on the CPU only the parts the rules could not read completely (30–60 s per question) |
| Several files at once | "Add documents", "Add several files at once", or dragging files or a folder onto the profile page (at most 40) |
| Document kinds (14) | Résumé, certificate, license, transcript, credential evaluation, employment letter, publication, award, recommendation, teaching / research / diversity statement, teaching evaluation, photo, other; each read for what it adds to the profile |
| Holder check | A document about someone else adds nothing; a Persian and a Latin name are "unknown", not a mismatch |
| Academic profile | Publications, teaching posts and courses, references (with their letters), coursework, credentials |
| Clear profile / wipe all data | Clear Profile: a fresh start for another résumé (it asks first; the résumé, its documents, the jobs found for it and the chosen career track go; AI models, company boards and typed application answers stay). Wipe all data: everything except the AI models |

### Preferences
Career track (industry / academic / both; **chosen automatically from the desired job titles when
the person has not chosen one**), desired titles, locations, home ZIP and driving speed,
application answers (including "willing to relocate", which decides whether distance counts).

### Where jobs are searched
| Track | Sources |
|---|---|
| Academic | Inside Higher Ed; HigherEdJobs (public RSS feeds only); Academic Jobs Online; MathJobs (mathematics searches only); EconJobMarket (economics searches only); UC Recruit (10 UC campuses); CSU Careers (23 CSU campuses); university Workday career sites (15 listed + 125 found by the college pass, 24 per search in turn, one shared slow pace, left alone for 15 minutes after a 429); university Oracle career sites (16, all per search). Always the whole United States |
| Industry | 7,206 company job boards in the bundled directory (Greenhouse 3,757, Ashby 2,383, Lever 1,066), up to 40 per search chosen for the role; boards the person adds by link (Greenhouse, Lever, Ashby, Workable, Workday, SmartRecruiters, Recruitee, Personio, Teamtailor, BambooHR, Breezy, JazzHR, Pinpoint, Rippling, Join); We Work Remotely; for remote searches Himalayas, Remote OK, Working Nomads, Jobicy; Hacker News for tech roles; EURES for searches in Europe; ACBAR for Afghanistan |
| Both | All of the above |
| Every college | "College job pages": all 4,059 US colleges, 1,932 with their job page (from a one-time pass over their websites), opened by the person when the app may not read them |
| LinkedIn | Not read (its robots.txt forbids automated access). "Search on LinkedIn" opens its job search in the person's browser with their titles and place; a job found there is added with "Add a job › Paste the text" and scored like any other |

Checked and **not** read because their rules forbid it: The Chronicle, AcademicKeys, AcademicCareers,
HERC, Diverse / The EDU Ledger, GovernmentJobs / SchoolJobs (NEOGOV), Interfolio, UniversityJobs,
PeopleAdmin and iCIMS hiring sites (most), UltiPro search, the shared `jobs.…/jobs/search` platform.
CCC Registry is allowed but unmaintained (newest posting July 2024).

**No longer asked (checked live 2026-12-06):** UN Jobs (robots.txt now disallows everything),
Jobs.af (robots.txt disallows `/jobs`; its RSS feed is gone), ReliefWeb (API v1 retired; v2 answers
only appnames ReliefWeb has approved; the site refuses automated reading), Remotive (robots.txt
disallows `/api/*`). Before, these returned nothing and were still shown as "ok".

### Matching and ranking
Rules plus local AI (bge-m3 embeddings; Qwen re-ranking of the top jobs with a GPU); academic
posts judged by each subject's minimum qualifications (degree names are not subjects, the subject
comes from the post's title, foreign degrees and evaluations, equivalency); distance only for a
person not willing to relocate; newer postings slightly first; hard filters (excluded companies,
role family).

### Jobs page
One search bar (tall with the globe of the 4,059 colleges while searching, then a thin summary with
"Details"); the stage word of its title ("Asking", "Scoring") larger and coloured; counters that
count up over about 6 s (silently); one list (jobs found during a search arrive at its top); "Show all jobs"
pulses while jobs are being scored; tabs, filters (apply method, posted, remote, new, fillable),
institution tags, college job pages, add a job by link, sources.

### Sounds
Soft and short, made by the app (no audio files): a chime when a résumé or documents are read and a
two-note chime when a job becomes applied. Settings > Appearance > Sounds turns them off. Nothing
plays during a search (a ping and counter ticks were tried and removed at the owner's request).

### Applying and tracking
Tailored résumé and cover letter (truthfulness check), browser co-pilot (Playwright in the real
browser, Review mode pauses before every submit; never submits on its own), batch prepare and fill,
academic portal forms and uploads, application answers; applications tracker, academic tracker
(pools, deadlines, college emails), networking drafts (sent by the person), interview and
teaching-demo coach, income planner.

### App
Persian (RTL) and English (LTR), light and dark themes, everything stored on the device, local AI
models, installer for Windows (macOS bundle built in CI).

## 2. Changes made in this review
- **One job could stop a whole ranking.** The engine read requests line by line with a reader
  that also ends a line at the Unicode separators U+2028/U+2029, which JSON leaves inside strings.
  One Inside Higher Ed posting contained one: the ranking request of a 300-job biology search
  arrived in two broken pieces, and the app waited until its 180 s limit with no ranking. Requests
  are now cut only at a real line break, those characters are written as escapes, and a request
  that still cannot be read is answered with an error at once.
- **A GPU that fails or hangs no longer stops or empties the ranking.** Starting the GPU has 30 s and
  loading a model 120 s; every model call waits at most until the ranking's time ends; a model
  that never answers is set aside for the session; when the GPU fails during the ranking (out of
  video memory), the slow language-model step is skipped on the CPU so the embeddings refine the
  jobs instead (live: 180 of 300 jobs refined in 110 s, before: none).
- **Every source checked live.** ACBAR had moved its job list (the app found nothing for weeks):
  new reader for its job cards and job pages (191 jobs). UN Jobs, Jobs.af, ReliefWeb and Remotive
  are no longer asked (their rules forbid it or the service is gone).
- **Honest source status.** A source that caught its own error and returned nothing was shown as
  "ok"; it is now "failed" with the reason (robots.txt, 404, a changed page).
- **Workday's "slow down" is obeyed.** When Workday answered "429 Too Many Requests", the app's
  web client turned it into its own error, so the 15-minute pause for all Workday sites never
  started and the next sites were still asked (seen in the installed app's log). The pause now
  starts at the first 429, without retries.
- The career track follows the desired titles when none is chosen (search, ranking, Jobs page,
  profile card). Before, an empty choice searched only company boards (Layla's biology search
  asked 40 tech company boards and no academic source).
- MathJobs and EconJobMarket are asked only for their subjects.
- **The installer no longer deletes the person's data** on install or update (it had done so since
  2026-11-29, a testing-time choice; in production every update would have erased every user's
  profile, documents and applications).
- Jobs page stage words, slower counters, "Show all jobs" hint, and soft sounds (owner request).
- **"Clear Profile" is a fresh start.** After clearing and reading another résumé, the jobs found
  for the earlier person (254 nursing posts) were still listed and the career track stayed
  "academic". Clearing now removes them too, after asking.
- `cargo clippy -D warnings` is clean, so CI passes; `pnpm eval:matching` runs again.

## 3. Test results (2026-12-06)

| Check | Result |
|---|---|
| `pnpm test` (Vitest, all packages) | 686 / 686 passed (129 files) |
| `pnpm lint` (TypeScript, every package) | clean |
| `cargo test` | 31 / 31 passed |
| `cargo clippy --all-targets -D warnings`, `cargo fmt --check` | clean |
| `pnpm eval` (résumé reading, 34 résumés) | 100% contact fields, 100% experience items (targets 98% / 92%) |
| `pnpm eval:ci` | all CI gates pass: extraction F1 0.93–1.00, Precision@10 0.896, NDCG@10 0.937, truthfulness guard 48/48 with 0 false alarms; discovery passes for all 10 profiles (100% top-10 role family, 0% cross-family overlap) |
| Smoke test (review-mode form fill) | 100% |
| `pnpm eval:matching` (strict tech matching) | 71.4% against 80% (known limit, unchanged by this review) |

**Live checks (made-up people, nothing sent to any employer):**

| Run | Result |
|---|---|
| Each source asked once (24 sources, one at a time, robots.txt kept) | 17 answered with jobs; ACBAR fixed and re-checked (20 jobs a page, 191 in all); 4 retired (see above); university Workday/Oracle sites and Greenhouse/Lever answered (no match for the single test query on the one site asked, which is normal) |
| Layla (biology adjunct, track chosen automatically = academic) | 47 sources (7 academic boards + 40 university sites), 300 jobs, search 105 s; ranking 110 s; top 15 all biology instructor/adjunct posts; 69 jobs ≥ 70 |
| Parisa (chemistry, automatic = academic) | 45 sources, all answered, 283 jobs, 235 ≥ 70 |
| Backend engineer (automatic = industry) | 46 sources (40 company boards + 6 boards), all answered, 300 jobs |
| The installed app on the owner's computer (after installing this build) | its own search finished in 106 s and the ranking in 110 s; the data folder was the same before and after installing (79–81 files, every hash equal), AI models kept |

## 4. Before production (owner actions)
- Code signing: the Windows installer and the macOS bundle are unsigned (Windows SmartScreen and
  macOS Gatekeeper warn). A signing certificate is needed.
- Updates: `TAURI_SIGNING_PRIVATE_KEY` is not on this computer, so update files are not signed and
  the auto-updater cannot install them.
- macOS: built and checked in CI on Apple Silicon and Intel Macs (installed like a downloaded copy,
  opened, engine and local AI checked; 2026-12-07), and published as a test version (`mac-test-1`).
  Not used on a real Mac yet: the first tester's results are pending. An Apple Developer ID would
  remove the one-time "Open Anyway" step.
- Optional: ReliefWeb can return if the owner requests an appname from ReliefWeb (free, but an
  identifier ReliefWeb must approve).

## 5. Known limits
- Industry matching for tech roles: the strict labelled benchmark (`pnpm eval:matching`) gives
  71.4% precision against an 80% target; the same as before this review. The CI matching gate
  passes (Precision@10 0.90). In the live backend search one mining-engineering post ranked high.
- NGO and Afghan searches now rely on ACBAR and humanitarian company boards only.
- Most colleges' own hiring systems forbid automated reading; the app links to them instead.
- HigherEdJobs postings carry only title, employer and city (the full ad opens on the site).
- A search keeps at most 300 jobs; a ranking refines as many as fit in about 110 s on the CPU.
- On this computer the GPU failed to load the model on 2026-12-01, so the AI runs on the CPU until
  2026-12-15 and reviews only incompletely read résumé parts.
