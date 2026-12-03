import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, GraduationCap, Mail, MessageSquare, Users } from "lucide-react";
import {
  ACADEMIC_STAGES,
  academicReminders,
  classifyAcademicRole,
  followUpsDue,
  matchApplicationForEmail,
  parseNetworking,
  parseAcademicTracker,
  readAcademicEmail,
  readAcademicPosting,
  type AcademicStage,
  type AcademicTracker,
  type AcademicTrackerEntry,
  type EmailReading,
} from "@kaarjoo/shared";
import { commands, type ApplicationRecordDto } from "../../bindings.js";
import { useSavedJobs, useSettings } from "../../queries/index.js";
import { Button } from "../ui/Button.js";
import { formatNumber } from "../../utils/formatters.js";
import { DepartmentContactsDialog } from "./DepartmentContactsDialog.js";
import { InterviewCoachDialog, type CoachJob } from "./InterviewCoachDialog.js";

const selectClass =
  "min-h-[32px] px-2 rounded-[var(--radius-md)] bg-surface border border-border text-xs text-text";

/** Changes the stored tracker from its latest saved version. */
async function updateTracker(
  change: (t: AcademicTracker) => AcademicTracker,
): Promise<void> {
  const res = await commands.settingsGetAll();
  const current = parseAcademicTracker(
    res.status === "ok"
      ? (res.data as Record<string, string>)["academic.tracker"]
      : null,
  );
  await commands.settingsSet(
    "academic.tracker",
    JSON.stringify(change(current)),
  );
}

/**
 * The academic side of the tracker (ADR 0002, Phase 6): each academic application's stage and
 * pool expiry, reminders for pools that lapse and deadlines that come close, and the reading of
 * a university e-mail the user pastes. Nothing reads a mailbox; the user confirms every change.
 */
export const AcademicTrackerPanel: React.FC<{
  applications: ApplicationRecordDto[];
}> = ({ applications }) => {
  const { t, i18n } = useTranslation();
  const n = (v: number) => formatNumber(v, i18n.language);
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const { data: savedJobs = [] } = useSavedJobs();
  const tracker = useMemo(
    () => parseAcademicTracker(settings?.["academic.tracker"]),
    [settings],
  );
  const [email, setEmail] = useState("");
  const [reading, setReading] = useState<EmailReading | null>(null);
  const [target, setTarget] = useState<string>("");
  const [netOpen, setNetOpen] = useState(false);
  const [coachJob, setCoachJob] = useState<CoachJob | null>(null);
  const networking = useMemo(
    () => parseNetworking(settings?.["academic.networking"]),
    [settings],
  );
  const followUps = useMemo(() => followUpsDue(networking), [networking]);

  const academicApps = useMemo(
    () =>
      applications.filter(
        (a) => classifyAcademicRole(a.jobTitle, "", a.company).isAcademic,
      ),
    [applications],
  );
  const postings = useMemo(() => {
    const map = new Map<string, ReturnType<typeof readAcademicPosting>>();
    for (const j of savedJobs) {
      const p = readAcademicPosting(
        j.title,
        j.descriptionMarkdown || "",
        j.company,
      );
      if (p.role.isAcademic) map.set(j.id, p);
    }
    return map;
  }, [savedJobs]);

  const reminders = useMemo(
    () =>
      academicReminders(
        tracker,
        academicApps.map((a) => ({
          id: a.id,
          jobId: a.jobId,
          title: a.jobTitle,
          company: a.company,
        })),
        savedJobs
          .filter((j) => postings.has(j.id))
          .map((j) => ({
            jobId: j.id,
            title: j.title,
            company: j.company,
            date: postings.get(j.id)?.deadline?.date,
          })),
      ),
    [tracker, academicApps, savedJobs, postings],
  );

  const setEntry = async (id: string, patch: Partial<AcademicTrackerEntry>) => {
    await updateTracker((cur) => ({
      ...cur,
      [id]: {
        ...(cur[id] ?? { stage: "submitted" as const }),
        ...patch,
        updatedAt: new Date().toISOString(),
      },
    }));
    void queryClient.invalidateQueries({ queryKey: ["settings"] });
  };

  const readEmail = () => {
    const r = readAcademicEmail(email);
    setReading(r);
    setTarget(
      matchApplicationForEmail(
        r,
        email,
        academicApps.map((a) => ({ ...a, title: a.jobTitle })),
      )?.id ?? "",
    );
  };

  if (
    academicApps.length === 0 &&
    reminders.length === 0 &&
    networking.contacts.length === 0
  )
    return null;

  return (
    <section
      className="rounded-2xl border border-accent/30 bg-accent/5 p-5 flex flex-col gap-4"
      aria-label={t("academic.tracker.title")}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="text-sm font-semibold text-text inline-flex items-center gap-2">
          <GraduationCap className="w-4 h-4 text-accent" aria-hidden="true" />
          {t("academic.tracker.title")}
        </h2>
        <Button variant="ghost" size="sm" onClick={() => setNetOpen(true)}>
          <Users className="w-4 h-4" aria-hidden="true" />
          <span>{t("academic.net.title")}</span>
          {followUps.length > 0 && (
            <span className="text-[10px] rounded-full bg-warning/20 text-warning px-1.5">
              {n(followUps.length)}
            </span>
          )}
        </Button>
      </div>
      {netOpen && (
        <DepartmentContactsDialog onClose={() => setNetOpen(false)} />
      )}
      {coachJob && (
        <InterviewCoachDialog
          job={coachJob}
          onClose={() => setCoachJob(null)}
        />
      )}

      {reminders.length > 0 && (
        <ul
          className="flex flex-col gap-1.5"
          aria-label={t("academic.tracker.reminders")}
        >
          {reminders.map((r) => (
            <li
              key={`${r.kind}-${r.id}`}
              className={`text-xs rounded-lg border px-3 py-2 flex items-center gap-2 ${r.kind === "pool_expired" ? "border-danger/40 bg-danger/10" : "border-warning/40 bg-warning-weak/40"}`}
            >
              <Bell className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="text-text" dir="ltr">
                {r.title} · {r.company}
              </span>
              <span className="text-text-2">
                —{" "}
                {t(`academic.tracker.reminder.${r.kind}`, {
                  days: n(Math.abs(r.days)),
                  date: r.date,
                })}
              </span>
            </li>
          ))}
        </ul>
      )}

      {academicApps.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-muted">
                <th className="text-start font-normal py-1">
                  {t("academic.tracker.col.position")}
                </th>
                <th className="text-start font-normal">
                  {t("academic.tracker.col.stage")}
                </th>
                <th className="text-start font-normal">
                  {t("academic.tracker.col.poolExpires")}
                </th>
              </tr>
            </thead>
            <tbody>
              {academicApps.map((a) => {
                const entry = tracker[a.id];
                const suggested = postings.get(a.jobId)?.pool?.expires;
                return (
                  <tr key={a.id} className="border-t border-border">
                    <td className="py-2 pe-3">
                      <div className="text-text" dir="ltr">
                        {a.jobTitle}
                      </div>
                      <div className="text-muted" dir="ltr">
                        {a.company}
                      </div>
                    </td>
                    <td className="pe-3">
                      <div className="flex items-center gap-1.5">
                        <select
                          value={entry?.stage ?? "submitted"}
                          onChange={(e) =>
                            void setEntry(a.id, {
                              stage: e.target.value as AcademicStage,
                            })
                          }
                          className={selectClass}
                          aria-label={t("academic.tracker.col.stage")}
                        >
                          {ACADEMIC_STAGES.map((s) => (
                            <option key={s} value={s}>
                              {t(`academic.tracker.stage.${s}`)}
                            </option>
                          ))}
                        </select>
                        {(entry?.stage === "interview" ||
                          entry?.stage === "teaching_demo") && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              const j = savedJobs.find((x) => x.id === a.jobId);
                              setCoachJob({
                                title: a.jobTitle,
                                company: a.company,
                                descriptionMarkdown:
                                  j?.descriptionMarkdown ?? "",
                              });
                            }}
                          >
                            <MessageSquare
                              className="w-3.5 h-3.5"
                              aria-hidden="true"
                            />
                            <span>{t("academic.coach.open")}</span>
                          </Button>
                        )}
                      </div>
                    </td>
                    <td>
                      <input
                        type="date"
                        value={
                          entry?.poolExpires ??
                          (suggested && /^\d{4}-\d{2}-\d{2}$/.test(suggested)
                            ? suggested
                            : "")
                        }
                        onChange={(e) =>
                          void setEntry(a.id, {
                            poolExpires: e.target.value || undefined,
                          })
                        }
                        className={selectClass}
                        aria-label={t("academic.tracker.col.poolExpires")}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <label
          className="text-xs font-medium text-muted inline-flex items-center gap-1.5"
          htmlFor="academic-email"
        >
          <Mail className="w-3.5 h-3.5" aria-hidden="true" />
          {t("academic.tracker.emailLabel")}
        </label>
        <textarea
          id="academic-email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          rows={3}
          dir="ltr"
          placeholder={t("academic.tracker.emailPlaceholder")}
          className="w-full rounded-[var(--radius-md)] bg-surface border border-border p-2 text-xs text-text focus:outline-none focus:border-accent"
        />
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="secondary"
            size="sm"
            onClick={readEmail}
            disabled={!email.trim()}
          >
            {t("academic.tracker.readEmail")}
          </Button>
          {reading && (
            <span className="text-xs text-text-2">
              {reading.stage
                ? t("academic.tracker.emailSays", {
                    stage: t(
                      reading.stage === "materials_requested"
                        ? "academic.tracker.materials"
                        : `academic.tracker.stage.${reading.stage}`,
                    ),
                  })
                : t("academic.tracker.emailUnknown")}
            </span>
          )}
        </div>
        {reading?.stage &&
          reading.stage !== "materials_requested" &&
          academicApps.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                className={selectClass}
                aria-label={t("academic.tracker.col.position")}
              >
                <option value="">
                  {t("academic.tracker.pickApplication")}
                </option>
                {academicApps.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.jobTitle} · {a.company}
                  </option>
                ))}
              </select>
              <Button
                variant="primary"
                size="sm"
                disabled={!target}
                onClick={() => {
                  void setEntry(target, {
                    stage: reading.stage as AcademicStage,
                  });
                  setEmail("");
                  setReading(null);
                }}
              >
                {t("academic.tracker.applyStage")}
              </Button>
            </div>
          )}
        {reading?.evidence && (
          <blockquote
            className="text-[11px] text-muted border-s-2 border-border ps-2"
            dir="ltr"
          >
            {reading.evidence}
          </blockquote>
        )}
        <p className="text-[11px] text-muted">
          {t("academic.tracker.emailPrivacy")}
        </p>
      </div>
    </section>
  );
};
