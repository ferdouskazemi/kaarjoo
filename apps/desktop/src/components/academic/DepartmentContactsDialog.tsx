import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  CheckCircle2,
  ClipboardCopy,
  Globe,
  Loader2,
  Mail,
  RefreshCw,
  Save,
  Send,
  ShieldOff,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  CONTACT_STATUSES,
  NETWORKING_LIMITS,
  ROLE_ORDER,
  canContact,
  contactRoleOf,
  followUpNote,
  followUpsDue,
  letterAsPlainText,
  mailtoLink,
  parseNetworking,
  type AcademicContact,
  type ContactRole,
  type ContactStatus,
  type NetworkingState,
} from "@kaarjoo/shared";
import { commands } from "../../bindings.js";
import { useProfile, useSettings } from "../../queries/index.js";
import { Button } from "../ui/Button.js";
import { academicCall } from "../../utils/academic.js";
import { formatNumber } from "../../utils/formatters.js";
import { placeholdersOf } from "./AcademicDocumentsDialog.js";

/** Changes the stored networking state from its latest saved version (read, change, write). */
async function updateNetworking(
  change: (s: NetworkingState) => NetworkingState,
): Promise<void> {
  const res = await commands.settingsGetAll();
  const current = parseNetworking(
    res.status === "ok"
      ? (res.data as Record<string, string>)["academic.networking"]
      : null,
  );
  await commands.settingsSet(
    "academic.networking",
    JSON.stringify(change(current)),
  );
}

interface Candidate {
  name: string;
  title?: string;
  role: ContactRole;
  email?: string;
}
interface PageResult {
  institution?: string;
  department?: string;
  contacts: Candidate[];
}

const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const inputClass =
  "min-h-[34px] w-full px-2.5 rounded-[var(--radius-md)] bg-surface border border-border text-sm text-text focus:outline-none focus:border-accent";
const ROLE_TONE: Record<ContactRole, string> = {
  chair: "bg-accent/15 text-accent",
  coordinator: "bg-success/15 text-success",
  dean: "bg-accent/10 text-accent",
  faculty: "bg-surface-3 text-text-2",
  staff: "bg-surface-3 text-muted",
  other: "bg-surface-3 text-muted",
};
const FIRST_PICKS: ContactRole[] = ["chair", "coordinator", "dean"];

/** The part of a letter that goes in an e-mail: from the greeting on (no postal address block). */
function emailBodyOf(markdown: string): string {
  const plain = letterAsPlainText(markdown);
  const start = plain.search(/^Dear\b/m);
  return start > 0 ? plain.slice(start) : plain;
}

/**
 * Academic networking (ADR 0002, Phase 8): people at a department, read from a public page the
 * user gives or added by hand, a letter of interest per person, and outreach limits. Kaarjoo
 * never sends anything: the letter opens in the user's own e-mail app (or is copied) and the
 * user marks it as sent.
 */
export const DepartmentContactsDialog: React.FC<{
  institution?: string;
  subject?: string;
  onClose: () => void;
}> = ({
  institution: initialInstitution,
  subject: initialSubject,
  onClose,
}) => {
  const { t, i18n } = useTranslation();
  const n = (v: number) => formatNumber(v, i18n.language);
  const queryClient = useQueryClient();
  const { data: settings } = useSettings();
  const state = useMemo(
    () => parseNetworking(settings?.["academic.networking"]),
    [settings],
  );
  const [subject, setSubject] = useState(initialSubject ?? "");
  const [url, setUrl] = useState("");
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [page, setPage] = useState<PageResult | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [pageInstitution, setPageInstitution] = useState(
    initialInstitution ?? "",
  );
  const [manual, setManual] = useState({
    name: "",
    title: "",
    email: "",
    institution: initialInstitution ?? "",
  });
  const [blockEntry, setBlockEntry] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const save = async (change: (s: NetworkingState) => NetworkingState) => {
    await updateNetworking(change);
    await queryClient.invalidateQueries({ queryKey: ["settings"] });
  };
  const changeContact = (
    id: string,
    change: (c: AcademicContact) => AcademicContact,
  ) =>
    save((s) => ({
      ...s,
      contacts: s.contacts.map((c) => (c.id === id ? change(c) : c)),
    }));

  const readPage = async () => {
    setReading(true);
    setReadError(null);
    setPage(null);
    try {
      const r = await academicCall<PageResult>("academic.networking.readPage", {
        url: url.trim(),
      });
      setPage(r);
      setPageInstitution((prev) => prev || r.institution || "");
      // The chair, coordinators and deans with an address are picked to start with.
      setPicked(
        new Set(
          r.contacts.flatMap((c, i) =>
            c.email && FIRST_PICKS.includes(c.role) ? [i] : [],
          ),
        ),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setReadError(
        msg.includes("robots_disallowed")
          ? t("academic.net.robots")
          : t("academic.net.readFailed", { error: msg }),
      );
    } finally {
      setReading(false);
    }
  };

  const addPicked = async () => {
    const inst = pageInstitution.trim();
    if (!page || !inst) return;
    const now = new Date().toISOString();
    const chosen = page.contacts.filter((_, i) => picked.has(i));
    await save((s) => {
      const known = new Set(
        s.contacts.map((c) =>
          (c.email || `${c.name}|${c.institution}`).toLowerCase(),
        ),
      );
      const added: AcademicContact[] = chosen
        .filter(
          (c) => !known.has((c.email || `${c.name}|${inst}`).toLowerCase()),
        )
        .map((c) => ({
          id: newId(),
          name: c.name,
          title: c.title,
          role: c.role,
          email: c.email,
          institution: inst,
          department: page.department,
          sourceUrl: url.trim(),
          status: "to_contact",
          followUps: 0,
          addedAt: now,
        }));
      return { ...s, contacts: [...s.contacts, ...added] };
    });
    setPage(null);
    setPicked(new Set());
    setUrl("");
  };

  const addManual = async () => {
    const name = manual.name.trim();
    const inst = manual.institution.trim();
    if (!name || !inst) return;
    const title = manual.title.trim() || undefined;
    await save((s) => ({
      ...s,
      contacts: [
        ...s.contacts,
        {
          id: newId(),
          name,
          title,
          role: contactRoleOf(title),
          email: manual.email.trim() || undefined,
          institution: inst,
          status: "to_contact",
          followUps: 0,
          addedAt: new Date().toISOString(),
        },
      ],
    }));
    setManual({ name: "", title: "", email: "", institution: inst });
  };

  const addBlock = async () => {
    const entry = blockEntry.trim();
    if (!entry) return;
    await save((s) => ({
      ...s,
      doNotContact: [...new Set([...s.doNotContact, entry])],
    }));
    setBlockEntry("");
  };

  const groups = useMemo(() => {
    const map = new Map<string, AcademicContact[]>();
    for (const c of state.contacts)
      map.set(c.institution, [...(map.get(c.institution) ?? []), c]);
    const first = (initialInstitution ?? "").toLowerCase();
    return [...map.entries()]
      .map(
        ([inst, list]) =>
          [
            inst,
            [...list].sort(
              (a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role),
            ),
          ] as const,
      )
      .sort(
        ([a], [b]) =>
          Number(b.toLowerCase() === first) -
            Number(a.toLowerCase() === first) || a.localeCompare(b),
      );
  }, [state, initialInstitution]);
  const due = useMemo(() => followUpsDue(state), [state]);
  const open = state.contacts.find((c) => c.id === openId) ?? null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t("academic.net.title")}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-5xl h-[85vh] rounded-2xl border border-border-strong bg-surface-2 shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-border">
          <div className="min-w-0 inline-flex items-center gap-2">
            <Users
              className="w-4 h-4 text-accent shrink-0"
              aria-hidden="true"
            />
            <div className="text-sm font-semibold text-text">
              {t("academic.net.title")}
            </div>
            {initialInstitution && (
              <span className="text-xs text-muted truncate" dir="ltr">
                · {initialInstitution}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="p-1.5 rounded-full text-muted hover:text-text cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex">
          <aside className="w-80 shrink-0 border-e border-border p-4 flex flex-col gap-5 overflow-y-auto">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted">
                {t("academic.net.subject")}
              </span>
              <input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                dir="ltr"
                placeholder={t("academic.net.subjectPlaceholder")}
                className={inputClass}
              />
            </label>

            <section
              className="flex flex-col gap-2"
              aria-label={t("academic.net.readTitle")}
            >
              <h3 className="text-xs font-semibold text-text inline-flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                {t("academic.net.readTitle")}
              </h3>
              <p className="text-[11px] text-muted leading-relaxed">
                {t("academic.net.readHint")}
              </p>
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                dir="ltr"
                type="url"
                placeholder={t("academic.net.urlPlaceholder")}
                className={inputClass}
                aria-label={t("academic.net.readTitle")}
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void readPage()}
                disabled={reading || !/^https?:\/\/\S+\.\S+/i.test(url.trim())}
              >
                {reading ? (
                  <Loader2
                    className="w-4 h-4 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Globe className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{t("academic.net.read")}</span>
              </Button>
              {readError && (
                <p className="text-[11px] text-danger leading-relaxed">
                  {readError}
                </p>
              )}
              {page && (
                <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-2">
                  {page.contacts.length === 0 ? (
                    <p className="text-[11px] text-muted">
                      {t("academic.net.nobody")}
                    </p>
                  ) : (
                    <>
                      <div className="text-[11px] text-muted">
                        {t("academic.net.found", {
                          count: page.contacts.length,
                          n: n(page.contacts.length),
                        })}
                      </div>
                      <ul className="flex flex-col gap-1 max-h-56 overflow-y-auto">
                        {page.contacts.map((c, i) => (
                          <li key={`${c.email ?? c.name}-${i}`}>
                            <label className="flex items-start gap-2 text-xs cursor-pointer">
                              <input
                                type="checkbox"
                                className="mt-0.5"
                                checked={picked.has(i)}
                                onChange={(e) =>
                                  setPicked((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(i);
                                    else next.delete(i);
                                    return next;
                                  })
                                }
                              />
                              <span className="min-w-0">
                                <span className="text-text" dir="ltr">
                                  {c.name}
                                </span>{" "}
                                <span
                                  className={`text-[10px] px-1.5 rounded-full ${ROLE_TONE[c.role]}`}
                                >
                                  {t(`academic.net.role.${c.role}`)}
                                </span>
                                {c.title && (
                                  <span
                                    className="block text-muted truncate"
                                    dir="ltr"
                                  >
                                    {c.title}
                                  </span>
                                )}
                                <span
                                  className="block text-muted truncate"
                                  dir="ltr"
                                >
                                  {c.email ?? t("academic.net.noEmail")}
                                </span>
                              </span>
                            </label>
                          </li>
                        ))}
                      </ul>
                      <input
                        value={pageInstitution}
                        onChange={(e) => setPageInstitution(e.target.value)}
                        dir="ltr"
                        placeholder={t("academic.net.institution")}
                        aria-label={t("academic.net.institution")}
                        className={inputClass}
                      />
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => void addPicked()}
                        disabled={picked.size === 0 || !pageInstitution.trim()}
                      >
                        <UserPlus className="w-4 h-4" aria-hidden="true" />
                        <span>
                          {t("academic.net.addSelected", {
                            count: picked.size,
                            n: n(picked.size),
                          })}
                        </span>
                      </Button>
                    </>
                  )}
                </div>
              )}
            </section>

            <section
              className="flex flex-col gap-2"
              aria-label={t("academic.net.manualTitle")}
            >
              <h3 className="text-xs font-semibold text-text inline-flex items-center gap-1.5">
                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                {t("academic.net.manualTitle")}
              </h3>
              <input
                value={manual.name}
                onChange={(e) => setManual({ ...manual, name: e.target.value })}
                dir="ltr"
                placeholder={t("academic.net.name")}
                aria-label={t("academic.net.name")}
                className={inputClass}
              />
              <input
                value={manual.title}
                onChange={(e) =>
                  setManual({ ...manual, title: e.target.value })
                }
                dir="ltr"
                placeholder={t("academic.net.jobTitle")}
                aria-label={t("academic.net.jobTitle")}
                className={inputClass}
              />
              <input
                value={manual.email}
                onChange={(e) =>
                  setManual({ ...manual, email: e.target.value })
                }
                dir="ltr"
                type="email"
                placeholder={t("academic.net.email")}
                aria-label={t("academic.net.email")}
                className={inputClass}
              />
              <input
                value={manual.institution}
                onChange={(e) =>
                  setManual({ ...manual, institution: e.target.value })
                }
                dir="ltr"
                placeholder={t("academic.net.institution")}
                aria-label={t("academic.net.institution")}
                className={inputClass}
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void addManual()}
                disabled={!manual.name.trim() || !manual.institution.trim()}
              >
                <span>{t("academic.net.add")}</span>
              </Button>
            </section>

            <section
              className="flex flex-col gap-2"
              aria-label={t("academic.net.dncTitle")}
            >
              <h3 className="text-xs font-semibold text-text inline-flex items-center gap-1.5">
                <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
                {t("academic.net.dncTitle")}
              </h3>
              <p className="text-[11px] text-muted leading-relaxed">
                {t("academic.net.dncHint")}
              </p>
              <div className="flex gap-2">
                <input
                  value={blockEntry}
                  onChange={(e) => setBlockEntry(e.target.value)}
                  dir="ltr"
                  placeholder={t("academic.net.dncPlaceholder")}
                  aria-label={t("academic.net.dncTitle")}
                  className={inputClass}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void addBlock()}
                  disabled={!blockEntry.trim()}
                >
                  <span>{t("academic.net.add")}</span>
                </Button>
              </div>
              {state.doNotContact.length > 0 && (
                <ul className="flex flex-wrap gap-1.5">
                  {state.doNotContact.map((entry) => (
                    <li
                      key={entry}
                      className="text-[11px] rounded-full bg-surface-3 ps-2 pe-1 py-0.5 inline-flex items-center gap-1"
                      dir="ltr"
                    >
                      {entry}
                      <button
                        type="button"
                        aria-label={t("academic.net.remove")}
                        className="p-0.5 rounded-full hover:text-danger cursor-pointer"
                        onClick={() =>
                          void save((s) => ({
                            ...s,
                            doNotContact: s.doNotContact.filter(
                              (x) => x !== entry,
                            ),
                          }))
                        }
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <p className="text-[11px] text-muted leading-relaxed">
              {t("academic.net.limits", {
                perInstitution: n(NETWORKING_LIMITS.perInstitution),
                months: n(Math.round(NETWORKING_LIMITS.windowDays / 30)),
                days: n(NETWORKING_LIMITS.followUpAfterDays),
              })}
            </p>
          </aside>

          <div className="flex-1 min-w-0 flex flex-col">
            {open ? (
              <LetterEditor
                key={`${open.id}-${open.followUps}`}
                contact={open}
                state={state}
                subject={subject}
                onBack={() => setOpenId(null)}
                onChange={(change) => changeContact(open.id, change)}
              />
            ) : (
              <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
                {due.length > 0 && (
                  <section
                    className="rounded-lg border border-warning/40 bg-warning-weak/40 p-3 flex flex-col gap-1.5"
                    aria-label={t("academic.net.followUpsDue")}
                  >
                    <h3 className="text-xs font-semibold text-text inline-flex items-center gap-1.5">
                      <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                      {t("academic.net.followUpsDue")}
                    </h3>
                    {due.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setOpenId(d.id)}
                        className="text-start text-xs text-text-2 hover:text-text cursor-pointer"
                      >
                        {t("academic.net.followUpDue", {
                          name: d.name,
                          institution: d.institution,
                          days: n(d.days),
                        })}
                      </button>
                    ))}
                  </section>
                )}
                {groups.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center gap-2 text-center text-sm text-muted p-8">
                    <Users
                      className="w-8 h-8 text-border-strong"
                      aria-hidden="true"
                    />
                    {t("academic.net.empty")}
                  </div>
                ) : (
                  groups.map(([inst, list]) => (
                    <section
                      key={inst}
                      className="flex flex-col gap-2"
                      aria-label={inst}
                    >
                      <h3 className="text-xs font-semibold text-text" dir="ltr">
                        {inst}
                      </h3>
                      <ul className="flex flex-col gap-2">
                        {list.map((c) => (
                          <ContactRow
                            key={c.id}
                            contact={c}
                            state={state}
                            onOpen={() => setOpenId(c.id)}
                            onStatus={(s) =>
                              void changeContact(c.id, (x) => ({
                                ...x,
                                status: s,
                              }))
                            }
                            onRemove={() =>
                              void save((s) => ({
                                ...s,
                                contacts: s.contacts.filter(
                                  (x) => x.id !== c.id,
                                ),
                              }))
                            }
                          />
                        ))}
                      </ul>
                    </section>
                  ))
                )}
              </div>
            )}
            <div className="px-4 py-2 border-t border-border text-[11px] text-muted leading-relaxed">
              {t("academic.net.privacy")}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const ContactRow: React.FC<{
  contact: AcademicContact;
  state: NetworkingState;
  onOpen: () => void;
  onStatus: (s: ContactStatus) => void;
  onRemove: () => void;
}> = ({ contact: c, state, onOpen, onStatus, onRemove }) => {
  const { t } = useTranslation();
  const check = canContact(c, state);
  return (
    <li className="rounded-lg border border-border bg-surface p-3 flex items-start justify-between gap-3">
      <div className="min-w-0 flex flex-col gap-0.5">
        <div className="text-sm text-text inline-flex items-center gap-2 flex-wrap">
          <span dir="ltr">{c.name}</span>
          <span
            className={`text-[10px] px-1.5 rounded-full ${ROLE_TONE[c.role]}`}
          >
            {t(`academic.net.role.${c.role}`)}
          </span>
        </div>
        {c.title && (
          <div className="text-xs text-muted truncate" dir="ltr">
            {c.title}
          </div>
        )}
        <div
          className="text-xs text-muted truncate inline-flex items-center gap-2"
          dir="ltr"
        >
          {c.email ?? t("academic.net.noEmail")}
          {c.sourceUrl && (
            <a
              href={c.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="text-accent hover:underline"
            >
              {t("academic.net.source")}
            </a>
          )}
        </div>
        {!check.ok && check.block && (
          <div className="text-[11px] text-warning">
            {t(`academic.net.block.${check.block}`, {
              count: NETWORKING_LIMITS.perInstitution,
              days: check.waitDays ?? 0,
            })}
          </div>
        )}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <select
          value={c.status}
          onChange={(e) => onStatus(e.target.value as ContactStatus)}
          aria-label={t("academic.net.statusLabel")}
          className="min-h-[30px] px-2 rounded-[var(--radius-md)] bg-surface-2 border border-border text-xs text-text"
        >
          {CONTACT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`academic.net.status.${s}`)}
            </option>
          ))}
        </select>
        <Button variant="secondary" size="sm" onClick={onOpen}>
          <Mail className="w-4 h-4" aria-hidden="true" />
          <span>{t("academic.net.letter")}</span>
        </Button>
        <button
          type="button"
          onClick={onRemove}
          aria-label={t("academic.net.remove")}
          className="p-1.5 rounded-full text-muted hover:text-danger cursor-pointer"
        >
          <Trash2 className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </li>
  );
};

const LetterEditor: React.FC<{
  contact: AcademicContact;
  state: NetworkingState;
  subject: string;
  onBack: () => void;
  onChange: (change: (c: AcademicContact) => AcademicContact) => Promise<void>;
}> = ({ contact, state, subject, onBack, onChange }) => {
  const { t } = useTranslation();
  const { data: profile } = useProfile();
  const { data: settings } = useSettings();
  const check = canContact(contact, state);
  const followUp = !!check.followUp;
  const applicant = profile?.contact?.fullName ?? "";
  const [text, setText] = useState(followUp ? "" : (contact.letter ?? ""));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{
    tone: "ok" | "bad";
    text: string;
  } | null>(null);

  const write = async () => {
    setStatus(null);
    if (followUp) {
      setText(followUpNote(contact, applicant, subject));
      return;
    }
    setBusy(true);
    try {
      const doc = await academicCall<{ markdown: string }>(
        "academic.documents.generate",
        {
          kind: "letter_of_interest",
          profile: profile ?? {},
          academic: settings?.["academic.profile"] ?? null,
          institution: contact.institution,
          subject: subject.trim() || undefined,
          recipient: {
            name: contact.name,
            title: contact.title,
            role: contact.role,
            department: contact.department,
          },
          foreignDegree:
            settings?.["pref.academic.foreignDegree"] === "yes"
              ? true
              : settings?.["pref.academic.foreignDegree"] === "no"
                ? false
                : null,
        },
      );
      setText(doc.markdown);
    } catch (err) {
      setStatus({
        tone: "bad",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  // A saved letter opens as saved; otherwise a fresh one is written.
  useEffect(() => {
    if (!text) void write();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const prompts = placeholdersOf(text);
  const subjectLine = `${followUp ? "Following up: " : ""}${subject.trim() ? `Part-time ${subject.trim()} teaching` : "Part-time teaching"}${applicant ? ` (${applicant})` : ""}`;

  const saveDraft = async () => {
    await onChange((c) => ({
      ...c,
      letter: text,
      status: c.status === "to_contact" ? "drafted" : c.status,
    }));
    setStatus({ tone: "ok", text: t("academic.net.saved") });
  };
  const copy = async () => {
    await navigator.clipboard.writeText(emailBodyOf(text));
    setStatus({ tone: "ok", text: t("academic.net.copied") });
  };
  const openEmail = async () => {
    const body = emailBodyOf(text);
    const link = contact.email
      ? mailtoLink(contact.email, subjectLine, body)
      : null;
    if (!link) return;
    if (!link.bodyIncluded) await navigator.clipboard.writeText(body);
    const res = await commands.systemOpenUrl(link.href);
    if (res.status === "error") setStatus({ tone: "bad", text: res.error });
    else
      setStatus({
        tone: "ok",
        text: link.bodyIncluded
          ? t("academic.net.emailOpened")
          : t("academic.net.bodyCopied"),
      });
  };
  const markSent = async () => {
    const now = new Date().toISOString();
    await onChange((c) =>
      followUp
        ? {
            ...c,
            letter: text,
            followUps: c.followUps + 1,
            lastFollowUpAt: now,
          }
        : { ...c, letter: text, status: "sent", sentAt: now },
    );
  };

  const canSend = check.ok && prompts.length === 0 && !!text.trim();
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-border flex-wrap">
        <div className="inline-flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label={t("academic.net.back")}
            className="p-1.5 rounded-full text-muted hover:text-text cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
          </button>
          <span className="text-sm font-semibold text-text truncate">
            {t(followUp ? "academic.net.followUpTo" : "academic.net.letterTo", {
              name: contact.name,
            })}
          </span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void write()}
            disabled={busy}
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{t("academic.net.regenerate")}</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void saveDraft()}
            disabled={busy || !text}
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>{t("academic.net.save")}</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void copy()}
            disabled={!text}
          >
            <ClipboardCopy className="w-4 h-4" aria-hidden="true" />
            <span>{t("academic.net.copy")}</span>
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void openEmail()}
            disabled={!canSend || !contact.email}
          >
            <Mail className="w-4 h-4" aria-hidden="true" />
            <span>{t("academic.net.openEmail")}</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void markSent()}
            disabled={!canSend}
          >
            <Send className="w-4 h-4" aria-hidden="true" />
            <span>
              {t(
                followUp
                  ? "academic.net.markFollowUpSent"
                  : "academic.net.markSent",
              )}
            </span>
          </Button>
        </div>
      </div>
      <div className="px-4 py-2 border-b border-border flex flex-col gap-1">
        <div
          className={`text-xs inline-flex items-center gap-1.5 ${prompts.length ? "text-warning" : "text-success"}`}
        >
          {prompts.length ? (
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          {prompts.length
            ? t("academic.docs.promptsLeft", { count: prompts.length })
            : t("academic.docs.noPrompts")}
        </div>
        {!check.ok && check.block && (
          <div className="text-xs text-warning">
            {t(`academic.net.block.${check.block}`, {
              count: NETWORKING_LIMITS.perInstitution,
              days: check.waitDays ?? 0,
            })}
          </div>
        )}
        {!contact.email && (
          <div className="text-xs text-muted">
            {t("academic.net.needEmail")}
          </div>
        )}
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        dir="ltr"
        spellCheck
        aria-label={t(
          followUp ? "academic.net.followUpTo" : "academic.net.letterTo",
          { name: contact.name },
        )}
        className="flex-1 min-h-0 w-full resize-none bg-surface p-4 font-mono text-[13px] leading-relaxed text-text focus:outline-none"
      />
      {status && (
        <div
          className={`px-4 py-2 text-[11px] ${status.tone === "ok" ? "text-success" : "text-danger"}`}
        >
          {status.text}
        </div>
      )}
    </div>
  );
};
