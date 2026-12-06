# ADR 0002: Academic Job Application Assistant

- **Status:** Accepted; Phase 1 built (2026-12-03), Phases 2-10 planned
- **Owner request:** add a broad, specialised assistant for applying to faculty roles (adjunct, part-time, lecturer, instructor, faculty pool, full-time) at US colleges and universities, next to the existing job search, and split the work into phases.

## Context

Academic hiring differs from company hiring in ways the current pipeline does not model:

- Postings live on higher-education boards and on each institution's own portal (Workday, PeopleAdmin, PageUp, NEOGOV/SchoolJobs, Interfolio, UC Recruit), rarely on Greenhouse/Lever/Ashby.
- Eligibility is defined by **discipline minimum qualifications** (e.g. California community colleges: a master's in the discipline, or a bachelor's plus a master's in a named related field, "or the equivalent"), not by job title or years of experience.
- Many postings are **faculty pools** (a standing list for future terms, not an opening), with an expiry date and re-application cycle.
- Applications need a **document set** (academic CV, cover letter per institution, teaching philosophy, research statement, diversity statement when asked, references, transcripts), and degrees earned outside the US often need a **foreign credential evaluation** (NACES member) and sometimes an **equivalency** request.
- Pay is often per lecture hour equivalent, per unit, per credit hour or per course; part-time faculty commonly teach at several colleges.

Today every teaching role falls into one `education` role family together with school teachers, librarians and childcare, and there is no notion of a subject (discipline).

## Decision

Build academic support as its own module (`packages/shared/src/academic/`, academic source adapters, an academic section in the UI) that plugs into the existing search, ranking, documents, tracker and form filling. It is **general**: every discipline and every applicant, never tuned to one person's résumé (see the owner's rule in memory). It follows the existing non-negotiables:

1. No paid or keyed APIs; all AI local.
2. Truthful documents only: every claim checked against the profile (`TruthfulnessGuard`), JSON-schema grammars for model output.
3. Polite, permitted sources only: public feeds and the anonymous endpoints a portal serves its own visitors; robots.txt and terms respected; no CAPTCHA or bot-check bypass.
4. Nothing is sent without the user: no automatic submission, no automatic e-mail. Networking messages are drafts the user sends from their own mail client.
5. Personal data stays on the device; contact details of faculty are taken only from the institution's own public pages and only on the user's request.

A career-track setting (Industry / Academic / Both) decides which sources and views are used; Kaarjoo suggests Academic when the profile has a graduate degree or teaching experience.

## Phases

| Phase | Scope | Priority |
| --- | --- | --- |
| 1. Find and understand academic jobs | Faculty title and appointment detection (adjunct, part-time, lecturer, instructor, associate faculty, faculty pool, visiting, full-time, tenure-track, postdoc; higher-ed vs K-12); discipline taxonomy with minimum-qualification summaries and related disciplines; academic search plan from the profile's degrees; academic conditions read from each ad (pool vs opening, deadline / open until filled / pool expiry, minimum qualifications, foreign degree evaluation, equivalency, documents required, pay unit and amount, online/hybrid/on-site, day/evening/weekend, start term); discipline qualification check with reasons; academic job sources; career-track setting; academic filters and an academic panel on the Jobs page | Essential |
| 2. Academic profile | Read academic CVs: publications, grants, presentations, courses taught (institution, term, units), teaching years, research areas, lab methods, licenses, references; foreign-degree flag and evaluation status entered by the user; "courses I can teach" | Essential |
| 3. Academic documents | Per-institution, per-posting: academic CV, cover letter, teaching philosophy / statement, research statement, diversity statement (only when asked, from the user's own experiences), letter of interest, equivalency statement, references list, teaching portfolio outline (sample syllabus, lesson plan); document checklist from the ad; all verified before export | Essential |
| 4. Equivalency and foreign credentials | Per-posting and per-district rules, NACES evaluation checklist and status, equivalency request drafting, transcript translation notes | Essential |
| 5. Institution directory at scale | IPEDS-based list of US institutions (website, coordinates, sector, 2-year/4-year), portal discovery (Workday, PeopleAdmin, PageUp, NEOGOV, Interfolio, UC Recruit), rotating polite crawl like the company directory; California community colleges, CSU and UC first | Essential |
| 6. Faculty pools and academic tracker | Statuses for pools, submitted, under review, interview, teaching demo, offer, classes assigned; pool expiry and renewal reminders; deadline calendar; per-term view; optional status updates from university e-mails only with explicit permission (local IMAP or imported .eml, never a cloud API) | Very high |
| 7. Portal form filling and uploads | Review-mode prefill and document upload on PeopleAdmin, Workday, PageUp, NEOGOV/SchoolJobs, Interfolio, UC Recruit; accounts and final submission by the user | Essential |
| 8. Academic networking | On request, department chair / dean / hiring coordinator from the institution's own public directory; a tailored letter of interest per person; the user sends it; per-institution limits and a do-not-contact list | Very high |
| 9. Interview and teaching-demo coach | Question bank by discipline and institution type, mock interview with the local model and feedback, teaching demonstration planner (lesson plan, slide outline), optional pronunciation practice with a local speech model (downloaded only with approval) | High |
| 10. Life and income filters | Distance from home (straight line from IPEDS coordinates, no map API), modality and schedule filters, pay normalised per course and per unit, term and monthly income estimate across several colleges, part-time load limits, commute estimate from the user's own speed | High |

## Consequences

- New shared module and adapters; the `education` role family stays for matching, academic detail is added next to it.
- Academic conditions are computed from the posting text (like `jobConditions.ts`), so no database change is needed for Phase 1.
- Some boards and portals may not allow automated reading; they are left out or opened in the browser for the user rather than read.
- Measured with an academic fixture set (postings and profiles across disciplines) in `eval/`, alongside the existing evals.

## Sources (checked live on 2026-12-03, generic queries, no personal data)

| Source | How it is read | Status |
| --- | --- | --- |
| Inside Higher Ed Careers (Madgex) | Job-seeker RSS `/jobsrss/?keywords=<subject> faculty[ <state>]`, relevance order; job pages' JSON-LD for the full ad | On (robots allows `/jobsrss/`, `/job/`; terms: personal use) |
| AcademicJobsOnline, MathJobs | RSS 1.0 with `ads:` fields, read at most every 6 h (`Crawl-delay: 5`); MathJobs only for mathematics/statistics | On |
| EconJobMarket | Documented public JSON feed, every 6 h, economics only | On |
| Chronicle, Physics Today, Science Careers (Madgex) | Same feed format | Off: terms forbid automated access or are unclear; ask the publishers first |
| HigherEdJobs, HERC, AcademicCareers | Bot challenge or 403 | Not used |
| Nature Careers, Times Higher Education, SchoolJobs, Diverse Jobs, Interview Exchange | robots.txt disallows | Not used |
| CCC Registry | No feed; newest postings from 2024 | Not used |

Institution portals, for Phase 5 (research notes, not built yet):

| Platform | Public endpoint | Verdict |
| --- | --- | --- |
| Workday | `POST /wday/cxs/{tenant}/{site}/jobs`; per-tenant robots.txt lists each site Allow/Disallow | Only sites the tenant allows (e.g. Miami U faculty, Penn State academic, Grossmont-Cuyamaca CCD); never Disallowed sites (Cornell, Yale, UVA, Dallas College, UCF main) |
| UC Recruit (10 UC campuses) | HTML `/apply` (every open recruitment) and `/JPF#####` JSON-LD | OK |
| PageUp (CSU = instance 873, VT, JMU, Alabama) | HTML search `/{id}/cw/en-us/search/?search-keyword=` (the RSS ignores keywords and is up to 24 MB) | OK with care, daily at most |
| Interfolio | `logic.interfolio.com/byc-search/{tenant}/public_job_boards` and `/feed` | OK with care: show listings only |
| Oracle Recruiting Cloud, Taleo, iCIMS | Public JSON/HTML endpoints per tenant | OK with care, robots.txt per tenant |
| EdJoin (California) | `/Home/LoadJobs` JSON (robots allows) | Possible route to some community college adjunct posts |
| PeopleAdmin, NEOGOV/SchoolJobs/GovernmentJobs, Cornerstone API, UKG search | robots.txt `Disallow: /` or a guest token | Not read: the user opens the district's portal in the browser |

Most California community college districts post on PeopleAdmin or NEOGOV, which forbid automated reading, so Phase 5 links to each district's portal (from a curated list keyed by IPEDS `UNITID`) instead of reading it.
