import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  CircleDot,
  FileDown,
  Loader2,
  MessageSquare,
  Presentation,
  Sparkles,
  Timer,
  X,
} from "lucide-react";
import {
  answerFeedback,
  disciplinesInText,
  institutionTypeOf,
  interviewQuestions,
  readAcademicPosting,
  teachingDemoPlan,
  type AnswerFeedback,
  type DisciplineField,
  type InstitutionType,
  type InterviewQuestion,
  type TeachingDemoInput,
} from "@kaarjoo/shared";
import { commands } from "../../bindings.js";
import { useProfile, useSettings } from "../../queries/index.js";
import { Button } from "../ui/Button.js";
import { academicCall } from "../../utils/academic.js";
import { formatNumber } from "../../utils/formatters.js";

export interface CoachJob {
  title: string;
  company: string;
  descriptionMarkdown?: string | null;
}

interface PracticeState {
  answers: Record<string, { text: string; score?: number; updatedAt?: string }>;
  demo?: { markdown: string; input: TeachingDemoInput };
}

function parsePractice(json?: string | null): PracticeState {
  try {
    const v = JSON.parse(json ?? "{}") as Partial<PracticeState>;
    return {
      answers: v.answers && typeof v.answers === "object" ? v.answers : {},
      demo: v.demo,
    };
  } catch {
    return { answers: {} };
  }
}

/** Changes the stored practice from its latest saved version (read, change, write). */
async function updatePractice(
  change: (s: PracticeState) => PracticeState,
): Promise<void> {
  const res = await commands.settingsGetAll();
  const current = parsePractice(
    res.status === "ok"
      ? (res.data as Record<string, string>)["academic.interview"]
      : null,
  );
  await commands.settingsSet(
    "academic.interview",
    JSON.stringify(change(current)),
  );
}

const FIELDS: DisciplineField[] = [
  "life_sciences",
  "physical_sciences",
  "math_computing",
  "engineering",
  "health",
  "social_sciences",
  "humanities",
  "languages",
  "arts",
  "business",
  "education",
  "career_technical",
];
const INSTITUTIONS: InstitutionType[] = [
  "community_college",
  "teaching_college",
  "research_university",
];
const PART_TIME = [
  "adjunct",
  "part_time",
  "faculty_pool",
  "lecturer",
  "substitute",
];
const selectClass =
  "min-h-[32px] px-2 rounded-[var(--radius-md)] bg-surface border border-border text-xs text-text";
const inputClass =
  "min-h-[34px] w-full px-2.5 rounded-[var(--radius-md)] bg-surface border border-border text-sm text-text focus:outline-none focus:border-accent";

interface AiFeedback {
  available: boolean;
  strengths?: string[];
  improvements?: string[];
  followUpQuestion?: string;
}

/**
 * Interview and teaching-demonstration coach (ADR 0002, Phase 9): questions for the posting's
 * setting, practice answers with a timer and instant rule-based feedback (optional suggestions
 * from the local model), and a teaching demonstration planner. Everything stays on this computer.
 */
export const InterviewCoachDialog: React.FC<{
  job?: CoachJob | null;
  onClose: () => void;
}> = ({ job, onClose }) => {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"practice" | "demo">("practice");

  const fromJob = useMemo(() => {
    if (!job) return null;
    const posting = readAcademicPosting(
      job.title,
      job.descriptionMarkdown ?? "",
      job.company,
    );
    const appointments = posting.role.appointments;
    return {
      institution: institutionTypeOf(
        job.company,
        appointments,
        job.descriptionMarkdown ?? "",
      ),
      appointment:
        appointments.some((a) => PART_TIME.includes(a)) ||
        !appointments.some((a) => a === "full_time" || a === "tenure_track")
          ? ("part_time" as const)
          : ("full_time" as const),
      field: disciplinesInText(job.title)[0]?.discipline.field ?? null,
      online: posting.modality === "online" || appointments.includes("online"),
      topicHint: disciplinesInText(job.title)[0]?.discipline.name ?? "",
    };
  }, [job]);
  const [institution, setInstitution] = useState<InstitutionType>(
    fromJob?.institution ?? "community_college",
  );
  const [appointment, setAppointment] = useState<"part_time" | "full_time">(
    fromJob?.appointment ?? "part_time",
  );
  const [field, setField] = useState<DisciplineField | "">(
    fromJob?.field ?? "",
  );
  const online = fromJob?.online ?? false;

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t("academic.coach.title")}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-5xl h-[85vh] rounded-2xl border border-border-strong bg-surface-2 shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-border">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-text">
              {t("academic.coach.title")}
            </div>
            {job && (
              <div className="text-xs text-muted truncate" dir="ltr">
                {job.title} · {job.company}
              </div>
            )}
          </div>
          <div
            className="flex items-center gap-1"
            role="tablist"
            aria-label={t("academic.coach.title")}
          >
            {(["practice", "demo"] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className={`text-xs px-3 py-1.5 rounded-full inline-flex items-center gap-1.5 cursor-pointer ${tab === k ? "bg-accent/15 text-text" : "text-text-2 hover:bg-surface-3"}`}
              >
                {k === "practice" ? (
                  <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Presentation className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {t(`academic.coach.tab.${k}`)}
              </button>
            ))}
            <button
              type="button"
              onClick={onClose}
              aria-label={t("common.close")}
              className="ms-2 p-1.5 rounded-full text-muted hover:text-text cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        {tab === "practice" ? (
          <>
            <div className="flex items-center gap-2 flex-wrap px-5 py-2 border-b border-border">
              <select
                value={institution}
                onChange={(e) =>
                  setInstitution(e.target.value as InstitutionType)
                }
                className={selectClass}
                aria-label={t("academic.coach.institution")}
              >
                {INSTITUTIONS.map((k) => (
                  <option key={k} value={k}>
                    {t(`academic.coach.inst.${k}`)}
                  </option>
                ))}
              </select>
              <select
                value={appointment}
                onChange={(e) =>
                  setAppointment(e.target.value as "part_time" | "full_time")
                }
                className={selectClass}
                aria-label={t("academic.coach.appointment")}
              >
                <option value="part_time">
                  {t("academic.coach.appt.part_time")}
                </option>
                <option value="full_time">
                  {t("academic.coach.appt.full_time")}
                </option>
              </select>
              <select
                value={field}
                onChange={(e) =>
                  setField(e.target.value as DisciplineField | "")
                }
                className={selectClass}
                aria-label={t("academic.coach.field")}
              >
                <option value="">{t("academic.coach.anyField")}</option>
                {FIELDS.map((f) => (
                  <option key={f} value={f}>
                    {t(`academic.coach.fieldName.${f}`)}
                  </option>
                ))}
              </select>
            </div>
            <PracticePane
              key={`${institution}-${appointment}-${field}`}
              questions={interviewQuestions(
                { institution, appointment, field: field || null, online },
                12,
              )}
            />
          </>
        ) : (
          <DemoPane
            job={job ?? null}
            topicHint={fromJob?.topicHint ?? ""}
            online={online}
          />
        )}
      </div>
    </div>
  );
};

const PracticePane: React.FC<{ questions: InterviewQuestion[] }> = ({
  questions,
}) => {
  const { t, i18n } = useTranslation();
  const n = (v: number) => formatNumber(v, i18n.language);
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const practice = useMemo(
    () => parsePractice(settings?.["academic.interview"]),
    [settings],
  );
  const [index, setIndex] = useState(0);
  const q = questions[index];
  const [answer, setAnswer] = useState(
    () => practice.answers[q?.id ?? ""]?.text ?? "",
  );
  const [feedback, setFeedback] = useState<AnswerFeedback | null>(null);
  const [ai, setAi] = useState<AiFeedback | null>(null);
  const [aiState, setAiState] = useState<{
    available: boolean;
    cpuOnly: boolean;
  } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const tick = useRef<number | null>(null);

  useEffect(() => {
    academicCall<{ available: boolean; cpuOnly: boolean }>(
      "academic.interview.aiAvailable",
      {},
    )
      .then(setAiState)
      .catch(() => setAiState({ available: false, cpuOnly: false }));
  }, []);
  useEffect(() => {
    if (startedAt === null) return;
    tick.current = window.setInterval(
      () => setElapsed(Math.floor((Date.now() - startedAt) / 1000)),
      500,
    );
    return () => {
      if (tick.current) window.clearInterval(tick.current);
    };
  }, [startedAt]);

  const choose = (i: number) => {
    setIndex(i);
    setAnswer(practice.answers[questions[i].id]?.text ?? "");
    setFeedback(null);
    setAi(null);
    setAiError(null);
    setStartedAt(null);
    setElapsed(0);
  };

  const check = async () => {
    if (!q) return;
    const f = answerFeedback(q, answer);
    setFeedback(f);
    setStartedAt(null);
    await updatePractice((s) => ({
      ...s,
      answers: {
        ...s.answers,
        [q.id]: {
          text: answer,
          score: f.score,
          updatedAt: new Date().toISOString(),
        },
      },
    }));
    void queryClient.invalidateQueries({ queryKey: ["settings"] });
  };

  const askAi = async () => {
    if (!q) return;
    setAiBusy(true);
    setAiError(null);
    try {
      setAi(
        await academicCall<AiFeedback>("academic.interview.aiFeedback", {
          question: q.text,
          answer,
        }),
      );
    } catch (err) {
      setAiError(err instanceof Error ? err.message : String(err));
    } finally {
      setAiBusy(false);
    }
  };

  if (!q) return null;
  const mmss = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
  return (
    <div className="flex-1 min-h-0 flex">
      <nav
        className="w-72 shrink-0 border-e border-border p-3 overflow-y-auto"
        aria-label={t("academic.coach.questions")}
      >
        <ol className="flex flex-col gap-1">
          {questions.map((x, i) => {
            const saved = practice.answers[x.id];
            return (
              <li key={x.id}>
                <button
                  type="button"
                  onClick={() => choose(i)}
                  aria-current={i === index}
                  className={`w-full text-start text-xs px-2.5 py-2 rounded-lg flex items-start gap-2 cursor-pointer ${i === index ? "bg-accent/15 text-text" : "text-text-2 hover:bg-surface-3"}`}
                >
                  {saved?.score !== undefined && saved.score >= 70 ? (
                    <CheckCircle2
                      className="w-3.5 h-3.5 mt-0.5 shrink-0 text-success"
                      aria-label={t("academic.coach.practised")}
                    />
                  ) : (
                    <CircleDot
                      className="w-3.5 h-3.5 mt-0.5 shrink-0 text-muted"
                      aria-hidden="true"
                    />
                  )}
                  <span dir="ltr" className="text-start">
                    {x.text}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <div className="flex-1 min-w-0 flex flex-col overflow-y-auto p-4 gap-3">
        <div className="text-base text-text font-medium" dir="ltr">
          {q.text}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-muted">{t("academic.coach.covers")}</span>
          {q.lookFor.map((l) => (
            <span
              key={l}
              className="rounded-full bg-surface-3 px-2 py-0.5 text-text-2"
              title={t(`academic.coach.tip.${l}`)}
            >
              {t(`academic.coach.look.${l}`)}
            </span>
          ))}
        </div>
        <textarea
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          rows={9}
          dir="ltr"
          spellCheck
          placeholder={t("academic.coach.answerPlaceholder")}
          aria-label={t("academic.coach.answer")}
          className="w-full rounded-[var(--radius-md)] bg-surface border border-border p-3 text-sm leading-relaxed text-text focus:outline-none focus:border-accent"
        />
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              startedAt === null
                ? (setElapsed(0), setStartedAt(Date.now()))
                : setStartedAt(null)
            }
          >
            <Timer className="w-4 h-4" aria-hidden="true" />
            <span>
              {startedAt === null
                ? t("academic.coach.timerStart")
                : t("academic.coach.timerStop")}
            </span>
            <span className="tabular-nums" dir="ltr">
              {mmss}
            </span>
          </Button>
          <span className="text-[11px] text-muted">
            {t("academic.coach.timerTarget")}
          </span>
          <div className="flex-1" />
          <Button
            variant="primary"
            size="sm"
            onClick={() => void check()}
            disabled={!answer.trim()}
          >
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            <span>{t("academic.coach.check")}</span>
          </Button>
          {aiState?.available && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void askAi()}
              disabled={aiBusy || answer.trim().split(/\s+/).length < 20}
            >
              {aiBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{t("academic.coach.aiAsk")}</span>
            </Button>
          )}
        </div>
        {aiState?.available && aiState.cpuOnly && (
          <p className="text-[11px] text-muted">{t("academic.coach.aiSlow")}</p>
        )}

        {feedback && (
          <section
            className="rounded-lg border border-border bg-surface p-3 flex flex-col gap-2"
            aria-label={t("academic.coach.feedback")}
          >
            <div className="flex items-center gap-3 flex-wrap text-xs">
              <span
                className={`text-sm font-semibold ${feedback.score >= 75 ? "text-success" : feedback.score >= 50 ? "text-warning" : "text-danger"}`}
              >
                {t("academic.coach.score", { score: n(feedback.score) })}
              </span>
              <span className="text-muted">
                {t("academic.coach.length", {
                  words: n(feedback.words),
                  minutes: n(feedback.minutes),
                })}
              </span>
            </div>
            {feedback.covered.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-success">
                  {t("academic.coach.coveredLabel")}
                </span>
                {feedback.covered.map((l) => (
                  <span
                    key={l}
                    className="rounded-full bg-success/15 text-success px-2 py-0.5"
                  >
                    {t(`academic.coach.look.${l}`)}
                  </span>
                ))}
              </div>
            )}
            {feedback.missing.length > 0 && (
              <ul className="flex flex-col gap-1">
                {feedback.missing.map((l) => (
                  <li key={l} className="text-xs text-text-2">
                    • {t(`academic.coach.tip.${l}`)}
                  </li>
                ))}
              </ul>
            )}
            {feedback.notes.map((note) => (
              <div key={note} className="text-xs text-warning">
                {t(`academic.coach.note.${note}`)}
              </div>
            ))}
          </section>
        )}

        {aiError && <p className="text-xs text-danger">{aiError}</p>}
        {ai?.available && (
          <section
            className="rounded-lg border border-accent/30 bg-accent/5 p-3 flex flex-col gap-2"
            aria-label={t("academic.coach.aiTitle")}
          >
            <h3 className="text-xs font-semibold text-text inline-flex items-center gap-1.5">
              <Sparkles
                className="w-3.5 h-3.5 text-accent"
                aria-hidden="true"
              />
              {t("academic.coach.aiTitle")}
            </h3>
            {[
              ["aiStrengths", ai.strengths ?? []],
              ["aiImprove", ai.improvements ?? []],
            ].map(([label, items]) =>
              (items as string[]).length ? (
                <div key={label as string}>
                  <div className="text-[11px] text-muted">
                    {t(`academic.coach.${label as string}`)}
                  </div>
                  <ul
                    className="text-xs text-text-2 flex flex-col gap-0.5"
                    dir="ltr"
                  >
                    {(items as string[]).map((s) => (
                      <li key={s}>• {s}</li>
                    ))}
                  </ul>
                </div>
              ) : null,
            )}
            {ai.followUpQuestion && (
              <div>
                <div className="text-[11px] text-muted">
                  {t("academic.coach.aiFollowUp")}
                </div>
                <div className="text-xs text-text" dir="ltr">
                  {ai.followUpQuestion}
                </div>
              </div>
            )}
            <p className="text-[11px] text-muted">
              {t("academic.coach.aiNote")}
            </p>
          </section>
        )}
        <p className="text-[11px] text-muted mt-auto">
          {t("academic.coach.privacy")}
        </p>
      </div>
    </div>
  );
};

const DemoPane: React.FC<{
  job: CoachJob | null;
  topicHint: string;
  online: boolean;
}> = ({ job, topicHint, online }) => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const { data: profile } = useProfile();
  const saved = useMemo(
    () => parsePractice(settings?.["academic.interview"]).demo,
    [settings],
  );
  const [input, setInput] = useState<TeachingDemoInput>(
    () =>
      saved?.input ?? {
        topic: "",
        course: topicHint ? `Introduction to ${topicHint}` : "",
        minutes: 15,
        level: "intro",
        modality: online ? "online" : "in_person",
      },
  );
  const [markdown, setMarkdown] = useState(saved?.markdown ?? "");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{
    tone: "ok" | "bad";
    text: string;
  } | null>(null);

  const write = async () => {
    const md = teachingDemoPlan({
      ...input,
      presenter: profile?.contact?.fullName ?? undefined,
    });
    setMarkdown(md);
    await updatePractice((s) => ({ ...s, demo: { markdown: md, input } }));
    void queryClient.invalidateQueries({ queryKey: ["settings"] });
  };
  const exportPdf = async () => {
    setBusy(true);
    setStatus(null);
    try {
      await updatePractice((s) => ({ ...s, demo: { markdown, input } }));
      const { html } = await academicCall<{ html: string }>(
        "academic.documents.render",
        { markdown, title: t("academic.coach.tab.demo") },
      );
      const name =
        `teaching-demo-${input.topic || "plan"}${job ? `-${job.company}` : ""}`
          .replace(/[^\w.-]+/g, "-")
          .slice(0, 80);
      const res = await commands.documentsExportPdf(html, `${name}.pdf`);
      if (res.status === "error") throw new Error(res.error);
      setStatus({
        tone: "ok",
        text: t("academic.docs.exported", { path: res.data }),
      });
    } catch (err) {
      setStatus({
        tone: "bad",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex">
      <aside className="w-72 shrink-0 border-e border-border p-4 flex flex-col gap-3 overflow-y-auto">
        <p className="text-[11px] text-muted leading-relaxed">
          {t("academic.coach.demoHint")}
        </p>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted">
            {t("academic.coach.topic")}
          </span>
          <input
            value={input.topic}
            onChange={(e) => setInput({ ...input, topic: e.target.value })}
            dir="ltr"
            className={inputClass}
            placeholder={t("academic.coach.topicPlaceholder")}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted">
            {t("academic.coach.course")}
          </span>
          <input
            value={input.course ?? ""}
            onChange={(e) => setInput({ ...input, course: e.target.value })}
            dir="ltr"
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted">
            {t("academic.coach.minutes")}
          </span>
          <select
            value={input.minutes}
            onChange={(e) =>
              setInput({ ...input, minutes: Number(e.target.value) })
            }
            className={selectClass}
          >
            {[10, 15, 20, 30, 45].map((m) => (
              <option key={m} value={m}>
                {t("academic.coach.minutesValue", {
                  count: m,
                  n: formatNumber(m, i18n.language),
                })}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted">
            {t("academic.coach.level")}
          </span>
          <select
            value={input.level}
            onChange={(e) =>
              setInput({
                ...input,
                level: e.target.value as "intro" | "advanced",
              })
            }
            className={selectClass}
          >
            <option value="intro">{t("academic.coach.levelIntro")}</option>
            <option value="advanced">
              {t("academic.coach.levelAdvanced")}
            </option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted">
            {t("academic.coach.modality")}
          </span>
          <select
            value={input.modality}
            onChange={(e) =>
              setInput({
                ...input,
                modality: e.target.value as "in_person" | "online",
              })
            }
            className={selectClass}
          >
            <option value="in_person">{t("academic.coach.inPerson")}</option>
            <option value="online">{t("academic.coach.online")}</option>
          </select>
        </label>
        <Button
          variant="primary"
          size="sm"
          onClick={() => void write()}
          disabled={!input.topic.trim()}
        >
          <Presentation className="w-4 h-4" aria-hidden="true" />
          <span>{t("academic.coach.writePlan")}</span>
        </Button>
      </aside>
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="flex items-center justify-end gap-2 px-4 py-2 border-b border-border">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void exportPdf()}
            disabled={busy || !markdown}
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <FileDown className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{t("academic.docs.exportPdf")}</span>
          </Button>
        </div>
        {markdown ? (
          <textarea
            value={markdown}
            onChange={(e) => setMarkdown(e.target.value)}
            dir="ltr"
            spellCheck
            aria-label={t("academic.coach.tab.demo")}
            className="flex-1 min-h-0 w-full resize-none bg-surface p-4 font-mono text-[13px] leading-relaxed text-text focus:outline-none"
          />
        ) : (
          <div className="flex-1 flex items-center justify-center text-sm text-muted p-8 text-center">
            {t("academic.coach.demoEmpty")}
          </div>
        )}
        {status && (
          <div
            className={`px-4 py-2 text-[11px] ${status.tone === "ok" ? "text-success" : "text-danger"}`}
          >
            {status.text}
          </div>
        )}
      </div>
    </div>
  );
};
