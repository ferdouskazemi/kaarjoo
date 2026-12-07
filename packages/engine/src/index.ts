import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { StdioRpcServer, RpcError } from './rpc.js';
import { discoverSystemBrowsers } from './utils/discovery.js';
import { resolveAllowedEnginePath, resolveExportPath } from './utils/pathGuard.js';
import {
  getModelManifestWithStatus,
  downloadModelWithResume,
  type DownloadProgressEvent,
} from './ai/modelManifest.js';
import { defaultLlamaRuntime } from './ai/llamaRuntime.js';
import {
  generateCoverLetterWithLlm,
  generateScreeningAnswerWithLlm,
} from './ai/prompts.js';
import { processAndExtractProfile, refineProfileWithAi, applyAiReading, aiWouldHelp } from './ingestion/pipeline.js';
import { extractAcademicProfile } from './academic/extractProfile.js';
import { academicProfileFrom } from './matching/academic.js';
import { ACADEMIC_DOC_KINDS, academicMarkdownToHtml, generateAcademicDocument, type AcademicDocKind } from './academic/documents.js';
import { academicFormAnswers, readyDraftsFor, type AcademicFillContext } from './academic/formAnswers.js';
import { readDepartmentPage } from './academic/contacts.js';
import { classifyDocument, documentFacts, readCertificate, readTranscript } from './ingestion/documents.js';
import { parseDocument, type ParsedDocument } from './ingestion/parsers/index.js';
import { mergeProfiles } from './ingestion/merger.js';
import { defaultJobSourcesManager } from './sources/handler.js';
import { toJobPostingDto } from './sources/dto.js';
import { defaultCompanyLogoService } from './companies/logos.js';
import { importJobFromUrl } from './sources/importUrl.js';
import { jobFromPastedText } from './sources/importText.js';
import { defaultMatchingService } from './matching/handler.js';
import {
  tailorResume,
  generateCoverLetter,
  TruthfulnessGuard,
  defaultAnswerBank,
  exportResumeToPdf,
  exportCoverLetterToPdf,
  exportToPdf,
  exportResumeToDocx,
  renderResumeHtml,
} from './documents/index.js';
import { ApplicationEngine } from '@kaarjoo/ats';
import { createFormAnswerAssistant } from './ai/formAssistant.js';
import { canWriteWithModel } from './ai/writingPolicy.js';
import {
  loadBundledDirectory,
  checkDirectoryUpdate,
  defaultPoliteClient,
  checkPostingStatus,
  RobotsDisallowedError,
} from '@kaarjoo/adapters';
import {
  z,
  cleanJobText,
  UserProfileSchema,
  JobPostingSchema,
  JobStubSchema,
  SearchQuerySchema,
  UserPreferencesSchema,
  ApplicationModeSchema,
  RpcErrorCode,
  loadCollegeDirectory,
  distanceFromHome,
  inferCareerTrack,
  mergeAcademicReading,
  mergeDocumentFacts,
  parseAcademicProfile,
  type DocumentFacts,
  type HardwareSpecs,
} from '@kaarjoo/shared';

const server = new StdioRpcServer();
const applicationEngine = new ApplicationEngine({
  maxConcurrentContexts: 1,
  // Local AI for questions the rules cannot answer; does nothing until a model is downloaded.
  answerAssistant: createFormAnswerAssistant(),
  onFieldChanged: (appId, reviewChecklist) => {
    server.sendNotification('application.fieldChanged', { appId, reviewChecklist });
  },
  onSessionClosed: (record) => {
    server.sendNotification('application.sessionClosed', {
      id: record.id,
      status: record.status,
      stopReason: record.stopReason,
      stopMessage: record.stopMessage,
    });
  },
});

// --- Ping & System Specs ---
server.register('system.ping', {
  inputSchema: z.unknown().optional(),
  handler: () => ({
    status: 'ok',
    timestamp: Date.now(),
    platform: os.platform(),
    arch: os.arch(),
  }),
});

server.register('system.discoverBrowsers', {
  inputSchema: z.unknown().optional(),
  handler: () => discoverSystemBrowsers(),
});

interface ActiveModelDownload {
  controller: AbortController;
  last?: DownloadProgressEvent;
}
/** Model downloads running in the background, keyed by model id (one at most per model). */
const activeModelDownloads = new Map<string, ActiveModelDownload>();

server.register('models.getStatus', {
  inputSchema: z.unknown().optional(),
  handler: () => getModelManifestWithStatus(),
});

server.register('models.detectHardware', {
  inputSchema: z.unknown().optional(),
  handler: () => defaultLlamaRuntime.getHardwareReport(),
});

server.register('models.getDiagnostics', {
  inputSchema: z.unknown().optional(),
  handler: () => defaultLlamaRuntime.getRuntimeDiagnostics(),
});

server.register('models.unloadAll', {
  inputSchema: z.unknown().optional(),
  handler: async () => {
    await defaultLlamaRuntime.unloadAll();
    return { unloaded: true };
  },
});

server.register('models.download', {
  inputSchema: z.object({
    modelId: z.string().min(1),
  }),
  // Starts (or joins) a background download and returns the model's status right away, so a
  // multi-gigabyte file is never cut off by the RPC timeout. Progress, pause, completion and
  // errors arrive as 'models.downloadProgress' notifications.
  handler: async ({ modelId }) => {
    const status = getModelManifestWithStatus().find((m) => m.id === modelId);
    if (!status) throw new Error(`Unknown model id '${modelId}' in manifest`);
    if (!status.installed && !activeModelDownloads.has(modelId)) {
      const job: ActiveModelDownload = { controller: new AbortController() };
      activeModelDownloads.set(modelId, job);
      void downloadModelWithResume(
        modelId,
        (ev) => {
          job.last = ev;
          server.sendNotification('models.downloadProgress', ev);
        },
        job.controller.signal
      )
        .catch((err) => {
          // The failure (or pause) was already sent as a progress event with its message.
          console.warn(`[models] download ${modelId} stopped:`, err instanceof Error ? err.message : String(err));
        })
        .finally(() => activeModelDownloads.delete(modelId));
    }
    return status;
  },
});

server.register('models.downloadCancel', {
  inputSchema: z.object({ modelId: z.string().min(1) }),
  handler: async ({ modelId }) => {
    const job = activeModelDownloads.get(modelId);
    job?.controller.abort();
    return { cancelled: Boolean(job) };
  },
});

server.register('models.activeDownloads', {
  inputSchema: z.unknown().optional(),
  handler: () =>
    Array.from(activeModelDownloads.entries()).map(([modelId, job]) => ({
      modelId,
      downloadedBytes: 0,
      totalBytes: 0,
      percent: 0,
      bytesPerSec: 0,
      etaSec: null,
      connections: 0,
      status: 'downloading',
      ...job.last,
    })),
});

server.register('system.getHardwareSpecs', {
  inputSchema: z.unknown().optional(),
  handler: (): HardwareSpecs => {
    const totalMemoryBytes = os.totalmem();
    const totalMemoryGb = Math.round(totalMemoryBytes / (1024 * 1024 * 1024));
    const cpus = os.cpus();
    const cpuCores = cpus.length;
    const cpuModel = cpus[0]?.model || 'Unknown CPU';
    const isAppleSilicon = os.platform() === 'darwin' && os.arch() === 'arm64';

    let recommendedTier: 'lite' | 'standard' | 'pro' = 'lite';
    if (totalMemoryGb >= 32) {
      recommendedTier = 'pro';
    } else if (totalMemoryGb >= 16 || isAppleSilicon) {
      recommendedTier = 'standard';
    }

    return {
      totalMemoryBytes,
      totalMemoryGb,
      cpuCores,
      cpuModel,
      isAppleSilicon,
      hasGpuAcceleration: isAppleSilicon,
      recommendedTier,
    };
  },
});

// --- Phase 1: Ingestion & Profile Extraction ---
/** Parsed résumés kept for the AI step that follows the first reading (newest few only). */
const parsedResumes = new Map<string, ParsedDocument>();
const rememberParsed = (id: string, doc: ParsedDocument) => {
  parsedResumes.set(id, doc);
  while (parsedResumes.size > 3) parsedResumes.delete(parsedResumes.keys().next().value!);
};

server.register('profile.parseAndExtract', {
  inputSchema: z.object({
    filePath: z.string().min(1, 'filePath is required'),
    /** Return the rules' reading at once; the app asks for the AI step separately (profile.refineWithAi). */
    aiLater: z.boolean().optional(),
  }),
  handler: async ({ filePath, aiLater }) => {
    let safePath: string;
    try {
      safePath = resolveAllowedEnginePath(filePath, ['sources']);
    } catch (err: any) {
      throw new RpcError(RpcErrorCode.InvalidParams, err.message);
    }
    try {
      const sourceFileId = `src_${Date.now()}`;
      const res = await processAndExtractProfile(safePath, {
        sourceFileId,
        useLlm: aiLater ? false : undefined,
        onProgress: (ev) => server.sendNotification('profile.progress', ev),
      });
      // What the file is (owner, 2026-12-03: a photo, a certificate and a résumé are all read):
      // a résumé fills the profile; a certificate or license, a transcript, an evaluation or a
      // photo is kept apart by the app and never merged into the profile as if it were a résumé.
      const isImage = /\.(png|jpe?g|webp)$/i.test(safePath);
      const documentKind = classifyDocument(res.document.rawText, { isImage });
      let credentials = res.credentials ?? [];
      let holder: string | undefined;
      let transcript: ReturnType<typeof readTranscript> | undefined;
      let photoDataUrl: string | undefined;
      let facts: ReturnType<typeof documentFacts>['facts'] | undefined;
      let summary: string | undefined;
      if (documentKind === 'certificate' || documentKind === 'license') {
        const read = readCertificate(res.document.rawText);
        holder = read.holder;
        credentials = read.credential ? [{ ...read.credential, kind: documentKind === 'license' ? 'license' : read.credential.kind }] : [];
      } else if (documentKind === 'transcript') {
        transcript = readTranscript(res.document.rawText);
      } else if (documentKind === 'photo') {
        const bytes = await fs.readFile(safePath);
        const mime = /\.png$/i.test(safePath) ? 'image/png' : /\.webp$/i.test(safePath) ? 'image/webp' : 'image/jpeg';
        if (bytes.length <= 600_000) photoDataUrl = `data:${mime};base64,${bytes.toString('base64')}`;
      } else if (documentKind !== 'resume') {
        credentials = [];
        // An employment letter, article, award, recommendation, evaluation, statement...: what it adds.
        const read = documentFacts(documentKind, res.document.rawText);
        facts = read.facts;
        summary = read.summary;
        holder = read.holder;
      }
      if (aiLater && documentKind === 'resume') rememberParsed(sourceFileId, res.document);
      return {
        ...res,
        sourceFileId,
        sourceFileName: res.document.fileName,
        pagesCount: res.document.pageCount,
        rawText: res.document.rawText,
        documentKind,
        credentials,
        holder,
        transcript,
        photoDataUrl,
        facts,
        summary,
        aiPending: aiLater && documentKind === 'resume' ? await aiWouldHelp(res.profile).catch(() => false) : false,
      };
    } catch (err: any) {
      throw new RpcError(RpcErrorCode.DocumentParseError, `Failed to parse and extract profile: ${err.message}`);
    }
  },
});

// The AI step after the first reading: improves `profile` (which may hold the user's edits).
server.register('profile.refineWithAi', {
  inputSchema: z.object({
    filePath: z.string().min(1),
    sourceFileId: z.string().optional(),
    profile: UserProfileSchema,
  }),
  handler: async ({ filePath, sourceFileId, profile }) => {
    let document = sourceFileId ? parsedResumes.get(sourceFileId) : undefined;
    if (!document) {
      let safePath: string;
      try {
        safePath = resolveAllowedEnginePath(filePath, ['sources']);
      } catch (err: any) {
        throw new RpcError(RpcErrorCode.InvalidParams, err.message);
      }
      document = await parseDocument(safePath);
    }
    const res = await refineProfileWithAi(document, profile as any, {
      onProgress: (ev) => server.sendNotification('profile.progress', ev),
    });
    return { profile: res.profile, changed: res.changed, ai: res.ai };
  },
});

// Merges an AI reading into a newer version of the profile (the user edited it meanwhile).
server.register('profile.mergeAi', {
  inputSchema: z.object({ profile: UserProfileSchema, ai: z.any() }),
  handler: ({ profile, ai }) => {
    const res = applyAiReading(profile as any, ai);
    return { profile: res.profile, changed: res.changed };
  },
});

server.register('profile.merge', {
  inputSchema: z.object({
    profiles: z.array(UserProfileSchema),
    sourceNames: z.array(z.string()).optional(),
  }),
  handler: ({ profiles, sourceNames }) => {
    return mergeProfiles(profiles as any, sourceNames);
  },
});

// What one uploaded document adds to the profile's jobs and the academic profile (owner,
// 2026-12-05): the app stores the result. Facts already there are completed, never repeated.
server.register('profile.mergeDocumentFacts', {
  inputSchema: z.object({
    profile: UserProfileSchema,
    academic: z.any().optional(),
    facts: z.any(),
    docId: z.string().min(1),
  }),
  handler: ({ profile, academic, facts, docId }) => {
    const out = mergeDocumentFacts({
      experiences: profile.experiences as any,
      academic: parseAcademicProfile(academic ? JSON.stringify(academic) : null),
      // A recommendation letter is kept with its writer, for forms that ask for letters.
      facts: { ...((facts ?? {}) as DocumentFacts), references: ((facts as DocumentFacts | undefined)?.references ?? []).map((r) => ({ ...r, letterDocumentId: docId })) },
      docId,
      fullName: profile.contact?.fullName,
    });
    return { ...out, profile: { ...profile, experiences: out.experiences } };
  },
});

// --- Phase 2: Sources & Job Discovery ---
server.register('jobs.getCompanyBoards', {
  inputSchema: z.unknown().optional(),
  handler: () => defaultJobSourcesManager.getCompanyBoards(),
});

server.register('jobs.addCompanyBoard', {
  inputSchema: z.object({
    board: z.record(z.unknown()),
  }),
  handler: ({ board }) => {
    defaultJobSourcesManager.addCompanyBoard(board as any);
    return { success: true };
  },
});

server.register('jobs.detectAts', {
  inputSchema: z.object({
    url: z.string().url('A valid URL is required'),
  }),
  handler: async ({ url }) => {
    return defaultJobSourcesManager.detectAts(url);
  },
});

server.register('jobs.checkHealth', {
  inputSchema: z.unknown().optional(),
  handler: async () => defaultJobSourcesManager.checkHealth(),
});

server.register('jobs.search', {
  inputSchema: z
    .object({
      query: SearchQuerySchema.optional(),
      adapterId: z.string().optional(),
      companySlug: z.string().optional(),
      keywords: z.array(z.string()).nullable().optional(),
      titles: z.array(z.string()).nullable().optional(),
      skills: z.array(z.string()).nullable().optional(),
      locations: z.array(z.string()).nullable().optional(),
      remoteOnly: z.boolean().nullable().optional(),
      company: z.string().nullable().optional(),
      atsType: z.string().nullable().optional(),
      limit: z.number().int().positive().nullable().optional(),
    })
    .optional(),
  handler: async (params) => {
    const normalized = params?.query
      ? params
      : {
          adapterId: params?.adapterId || params?.atsType || undefined,
          companySlug: params?.companySlug || params?.company || undefined,
          query: {
            keywords: params?.keywords || [],
            titles: params?.titles || [],
            skills: params?.skills || [],
            locations: params?.locations || [],
            remoteOnly: params?.remoteOnly ?? false,
            company: params?.company ?? undefined,
            limit: params?.limit ?? 300,
          },
        };
    // Each source's jobs go to the app as soon as it answers, so the list fills in live.
    const res = await defaultJobSourcesManager.searchJobsWithStatus({
      ...(normalized as any),
      // The sources about to be asked, for the search animation (only what is really read).
      onPlan: (plan) => server.sendNotification('jobs.searchPlan', plan),
      onSourceDone: (ev) =>
        server.sendNotification('jobs.searchProgress', {
          source: ev.source,
          status: ev.status,
          done: ev.done,
          total: ev.total,
          jobs: ev.jobs.slice(0, 40).map((j) => {
            const dto = toJobPostingDto(j);
            return {
              id: dto.id,
              title: dto.title,
              company: dto.company,
              location: dto.location,
              remoteType: dto.remoteType,
              canonicalUrl: dto.canonicalUrl,
              applyUrl: dto.applyUrl,
              atsType: dto.atsType,
              postedAt: dto.postedAt,
              companyLogoUrl: dto.companyLogoUrl,
            };
          }),
        }),
    });
    return {
      jobs: res.jobs.map(toJobPostingDto),
      sources: res.sources,
    };
  },
});

// Company logos for the job list, from the job's own pages and the employer's site (cached on disk).
// --- Academic job assistant (ADR 0002) ---
// Phase 2: the academic sections of the résumé (publications, teaching, courses, references...).
server.register('academic.extractProfile', {
  inputSchema: z.object({ filePath: z.string().min(1), profile: z.any().optional(), existing: z.any().optional() }),
  handler: async ({ filePath, profile, existing }) => {
    let safePath: string;
    try {
      safePath = resolveAllowedEnginePath(filePath, ['sources']);
    } catch (err: any) {
      throw new RpcError(RpcErrorCode.InvalidParams, err.message);
    }
    const document = await parseDocument(safePath);
    const fresh = extractAcademicProfile(document.rawText, profile ?? null);
    // A new reading never loses what is stored: items from documents, the user's own, a first CV's.
    return existing ? mergeAcademicReading(parseAcademicProfile(JSON.stringify(existing)), fresh) : fresh;
  },
});

// Phase 3: academic documents from the profile's facts, with [prompts] where only the user can write.
server.register('academic.documents.generate', {
  inputSchema: z.object({
    kind: z.string().refine((k) => (ACADEMIC_DOC_KINDS as string[]).includes(k), 'unknown document kind'),
    profile: z.any(),
    academic: z.any().optional(),
    job: z.object({ title: z.string(), company: z.string(), description: z.string().nullable().optional() }).nullable().optional(),
    institution: z.string().optional(),
    subject: z.string().optional(),
    recipient: z.object({ name: z.string().min(1), title: z.string().optional(), role: z.string().optional(), department: z.string().optional() }).nullable().optional(),
    foreignDegree: z.boolean().nullable().optional(),
  }),
  handler: ({ kind, profile, academic, job, institution, subject, recipient, foreignDegree }) => {
    const doc = generateAcademicDocument({
      kind: kind as AcademicDocKind,
      profile: profile ?? {},
      academic: academicProfileFrom(academic) ?? academicProfileFrom('{}')!,
      job: job ?? null,
      institution,
      subject,
      recipient: recipient ?? null,
      foreignDegree: foreignDegree ?? null,
    });
    return { ...doc, html: academicMarkdownToHtml(doc.markdown, doc.title) };
  },
});

/**
 * Suggestions from the local model on a practice interview answer (ADR 0002, Phase 9): optional,
 * on top of the instant rule-based feedback; JSON grammar, short items, nothing about the
 * applicant's record is claimed. Unavailable when no model is installed.
 */
const INTERVIEW_FEEDBACK_SCHEMA = {
  type: 'object',
  properties: {
    strengths: { type: 'array', items: { type: 'string', maxLength: 180 }, maxItems: 3 },
    improvements: { type: 'array', items: { type: 'string', maxLength: 180 }, maxItems: 3 },
    followUpQuestion: { type: 'string', maxLength: 200 },
  },
  required: ['strengths', 'improvements', 'followUpQuestion'],
} as const;

server.register('academic.interview.aiAvailable', {
  inputSchema: z.object({}).optional(),
  handler: async () => ({
    available: defaultLlamaRuntime.isInstructModelAvailable(),
    cpuOnly: defaultLlamaRuntime.isInstructModelAvailable() ? await defaultLlamaRuntime.usesCpuOnly().catch(() => true) : false,
  }),
});

server.register('academic.interview.aiFeedback', {
  inputSchema: z.object({ question: z.string().min(5).max(400), answer: z.string().min(20).max(6000) }),
  handler: async ({ question, answer }) => {
    if (!defaultLlamaRuntime.isInstructModelAvailable()) return { available: false };
    const res = await defaultLlamaRuntime.generateStructured<{ strengths: string[]; improvements: string[]; followUpQuestion: string }>({
      systemPrompt:
        'You coach a candidate for a US college faculty interview. Judge only the answer given: clarity, a concrete classroom example, focus on students, and a result. Be specific and brief. Do not invent facts about the candidate.',
      userPrompt: `Interview question: ${question}\n\nCandidate answer: ${answer}`,
      jsonSchema: INTERVIEW_FEEDBACK_SCHEMA,
      maxTokens: 360,
      temperature: 0.2,
    });
    const clean = (xs: unknown) => (Array.isArray(xs) ? xs.filter((x): x is string => typeof x === 'string' && x.trim().length > 3).map((x) => x.trim()).slice(0, 3) : []);
    return {
      available: true,
      strengths: clean(res.data.strengths),
      improvements: clean(res.data.improvements),
      followUpQuestion: typeof res.data.followUpQuestion === 'string' ? res.data.followUpQuestion.trim() : '',
    };
  },
});

/** The people a public department page lists (ADR 0002, Phase 8): only a page the user gives, robots.txt respected. */
server.register('academic.networking.readPage', {
  inputSchema: z.object({ url: z.string().url().max(2000) }),
  handler: async ({ url }) => {
    const parsed = new URL(url);
    if (!/^https?:$/.test(parsed.protocol)) throw new RpcError(RpcErrorCode.InvalidParams, 'Only web pages (http or https) can be read.');
    try {
      const res = await defaultPoliteClient.fetch(parsed.toString(), { useCache: true, maxRetries: 1, headers: { Accept: 'text/html,application/xhtml+xml' } });
      if (res.status >= 400) throw new Error(`The page answered with status ${res.status}.`);
      const html = (await res.text()).slice(0, 3_000_000);
      return readDepartmentPage(html, parsed.toString());
    } catch (err: any) {
      if (err instanceof RobotsDisallowedError) throw new RpcError(RpcErrorCode.InvalidParams, 'robots_disallowed');
      throw new RpcError(RpcErrorCode.InvalidParams, err?.message ?? String(err));
    }
  },
});

server.register('academic.documents.render', {
  inputSchema: z.object({ markdown: z.string().max(200_000), title: z.string().max(200) }),
  handler: ({ markdown, title }) => ({ html: academicMarkdownToHtml(markdown, title) }),
});

server.register('companies.logos', {
  inputSchema: z.object({
    items: z
      .array(
        z.object({
          company: z.string(),
          canonicalUrl: z.string().nullable().optional(),
          applyUrl: z.string().nullable().optional(),
          atsType: z.string().nullable().optional(),
          logoUrl: z.string().nullable().optional(),
        })
      )
      .max(60),
  }),
  handler: async ({ items }) => ({ logos: await defaultCompanyLogoService.logos(items) }),
});

server.register('jobs.checkOpen', {
  inputSchema: z.object({
    job: z.object({
      id: z.string().min(1),
      atsType: z.string().optional(),
      canonicalUrl: z.string().optional(),
      applyUrl: z.string().optional(),
      expiresAt: z.string().nullable().optional(),
    }),
  }),
  handler: async ({ job }) => checkPostingStatus(job, defaultPoliteClient),
});

server.register('jobs.fetchDetail', {
  inputSchema: z.object({
    stub: JobStubSchema,
  }),
  handler: async ({ stub }) => {
    return defaultJobSourcesManager.fetchDetail(stub as any);
  },
});

// One job added by pasting its link (board API for Greenhouse/Lever/Ashby, JobPosting data otherwise).
server.register('jobs.importFromUrl', {
  inputSchema: z.object({ url: z.string().min(1).max(4096) }),
  handler: async ({ url }) => toJobPostingDto(await importJobFromUrl(url)),
});

// A job the person pasted (2026-12-06): for postings the app may not read, such as LinkedIn's.
server.register('jobs.importFromText', {
  inputSchema: z.object({
    text: z.string().min(1).max(200_000),
    title: z.string().min(1).max(500),
    company: z.string().min(1).max(500),
    location: z.string().max(500).nullish(),
    url: z.string().max(4096).nullish(),
  }),
  handler: async (input) => toJobPostingDto(jobFromPastedText(input)),
});

server.register('jobs.importFromHtml', {
  inputSchema: z.object({
    html: z.string().min(1, 'html is required'),
    url: z.string().min(1, 'url is required'),
  }),
  handler: async ({ html, url }) => {
    return defaultJobSourcesManager.importFromHtml({ html, url });
  },
});

// --- Company Directory Ingestion & Updates ---
server.register('directory.loadBundled', {
  inputSchema: z.record(z.unknown()).optional(),
  handler: () => {
    return loadBundledDirectory();
  },
});

server.register('directory.checkUpdate', {
  inputSchema: z.object({
    currentVersion: z.string(),
  }),
  handler: async ({ currentVersion }) => {
    return checkDirectoryUpdate(currentVersion, defaultPoliteClient);
  },
});

function toMatchResultDto(m: any) {
  return {
    jobId: m.jobId,
    profileId: m.profileId,
    score: m.overallScore ?? m.score ?? 0,
    overallScore: m.overallScore ?? m.score ?? 0,
    breakdown: {
      hardFilter: m.breakdown?.hardFilter ?? m.breakdown?.hardFilterScore ?? 0,
      semantic: m.breakdown?.semantic ?? m.breakdown?.semanticScore ?? 0,
      skillCoverage: m.breakdown?.skillCoverage ?? m.breakdown?.skillCoverageScore ?? 0,
      rerank: m.breakdown?.rerank ?? m.breakdown?.llmRerankScore ?? 0,
    },
    topReasons: Array.isArray(m.topReasons) ? m.topReasons : [],
    matchedSkills: Array.isArray(m.matchedSkills) ? m.matchedSkills : [],
    missingSkills: Array.isArray(m.missingSkills) ? m.missingSkills : [],
    whyNotHigher: m.whyNotHigher ?? null,
    userFeedback: m.userFeedback ?? null,
    scoringMode: m.scoringMode,
    embeddingMode: m.embeddingMode,
  };
}

// --- Phase 3: Matching and Ranking ---
server.register('matching.scoreJob', {
  inputSchema: z.object({
    profile: UserProfileSchema,
    job: JobPostingSchema,
    preferences: UserPreferencesSchema.optional(),
  }),
  handler: async ({ profile, job, preferences }) => {
    const res = await defaultMatchingService.scoreJobAsync(profile as any, job as any, preferences as any);
    return toMatchResultDto(res);
  },
});

/**
 * A job saved with remote type "unknown" (a source that did not say) is ranked as on-site, so one
 * such job never fails the ranking of a whole search (found 2026-12-03 with new academic sources).
 */
const withKnownRemoteType = (job: unknown) => {
  if (!job || typeof job !== 'object') return job;
  const j = job as Record<string, unknown>;
  const out: Record<string, unknown> = !['remote', 'hybrid', 'on-site'].includes(String(j.remoteType)) ? { ...j, remoteType: 'on-site' } : { ...j };
  // A description saved with HTML in it is ranked without its tags (owner, 2026-12-03).
  if (typeof out.descriptionMarkdown === 'string') out.descriptionMarkdown = cleanJobText(out.descriptionMarkdown);
  return out;
};

server.register('matching.rankAllJobs', {
  inputSchema: z.object({
    profile: UserProfileSchema,
    jobs: z.array(z.preprocess(withKnownRemoteType, JobPostingSchema)),
    preferences: UserPreferencesSchema.optional(),
    /** "academic" or "both" turns on academic scoring for faculty postings (ADR 0002). */
    careerTrack: z.enum(['industry', 'academic', 'both']).optional(),
    /** The `academic.profile` setting (teaching years, courses taught). */
    academicProfile: z.any().optional(),
    /** Home for distances (`pref.academic.home`: a US ZIP and the usual driving speed). */
    home: z.object({ zip: z.string().optional(), speedMph: z.number().positive().optional() }).nullish(),
    /**
     * The person's answer to "Are you willing to relocate?" (`pref.answers`). Only a "No" makes the
     * drive from home count in the ranking (owner, 2026-12-05: "location may not matter to the person").
     */
    willingToRelocate: z.boolean().nullish(),
  }),
  handler: async ({ profile, jobs, preferences, careerTrack, academicProfile, home, willingToRelocate }) => {
    // No track chosen: from the profile's desired titles (2026-12-05), like the search.
    const track = careerTrack ?? inferCareerTrack(profile.targetTitles ?? []);
    const academicTrack = track === 'academic' || track === 'both';
    const colleges = academicTrack ? await loadCollegeDirectory().catch(() => null) : null;
    const forJob = (j: { company: string; location?: string | null; applyUrl?: string | null; canonicalUrl?: string | null }) =>
      colleges?.forJob({ company: j.company, location: j.location, urls: [j.applyUrl, j.canonicalUrl].filter(Boolean) as string[] });
    // Home from the saved ZIP, else from the city on the profile ("Irvine, CA").
    const homePlace = colleges ? ((home?.zip ? colleges.homeFromZip(home.zip) : null) ?? colleges.placeOf(profile.contact?.location)) : null;
    const ranked = await defaultMatchingService.rankAllJobsAsync(profile as any, jobs as any, preferences as any, {
      onProgress: (done, total) => server.sendNotification('matching.rankProgress', { done, total }),
      academicTrack,
      academicProfile: academicProfileFrom(academicProfile),
      institutionOf: colleges ? (j) => forJob(j)?.name : undefined,
      commuteMinutesOf:
        colleges && homePlace && willingToRelocate === false
          ? (j) => {
              const place = forJob(j) ?? colleges.placeOf(j.location);
              return place ? distanceFromHome(homePlace, place, home?.speedMph).minutes : undefined;
            }
          : undefined,
    });
    return ranked.map((item) => toMatchResultDto(item.match));
  },
});

server.register('matching.recordFeedback', {
  inputSchema: z.object({
    jobId: z.string().min(1),
    profileId: z.string().min(1),
    feedback: z.enum(['relevant', 'irrelevant']),
  }),
  handler: ({ jobId, profileId, feedback }) => {
    return defaultMatchingService.recordFeedback(jobId, profileId, feedback);
  },
});

server.register('matching.getWeights', {
  inputSchema: z
    .object({
      profileId: z.string().optional(),
    })
    .optional(),
  handler: (params) => {
    return defaultMatchingService.getWeights(params?.profileId);
  },
});

// --- Phase 4: Tailored Documents & Truthfulness Guard ---
server.register('documents.tailor', {
  inputSchema: z.object({
    profile: UserProfileSchema,
    job: JobPostingSchema,
    templateId: z.string().optional(),
    language: z.string().optional(),
  }),
  handler: async ({ profile, job, templateId = 'ats-clean', language = 'en' }) => {
    const tailored = tailorResume(profile as any, job as any, {
      templateId: templateId as any,
      language: language as any,
    });
    const check = TruthfulnessGuard.verifyTailoredResume(profile as any, tailored);
    let coverLetter = generateCoverLetter(profile as any, job as any, language as any);

    // On the CPU the template letter is used (see ai/writingPolicy.ts).
    if (await canWriteWithModel(defaultLlamaRuntime)) {
      try {
        const llmLetter = await generateCoverLetterWithLlm(
          profile as any,
          job as any,
          (language as 'en' | 'fa') || 'en'
        );
        if (llmLetter && llmLetter.paragraphs.length > 0) {
          const fullText = [llmLetter.greeting, ...llmLetter.paragraphs, llmLetter.closing].join('\n\n');
          const letterCheck = TruthfulnessGuard.verifyTextClaims(profile as any, fullText);
          if (letterCheck.score >= 85) {
            coverLetter = {
              ...coverLetter,
              opening: llmLetter.greeting,
              bodyParagraphs: llmLetter.paragraphs,
              closing: llmLetter.closing,
              fullText,
            };
          }
        }
      } catch {
        // Fallback cleanly to deterministic cover letter template
      }
    }

    const resumeHtml = renderResumeHtml(tailored);

    return {
      jobId: job.id,
      templateId,
      language,
      resumeHtml,
      coverLetterText: coverLetter.fullText,
      truthfulnessScore: check.score,
      truthfulnessPassed: check.score >= 85,
      warnings: check.unsupportedClaims.map((c) => `Unsupported claim: ${c.claim}`),
    };
  },
});

server.register('documents.tailorResume', {
  inputSchema: z.object({
    profile: UserProfileSchema,
    job: JobPostingSchema,
    options: z.record(z.unknown()).optional(),
  }),
  handler: ({ profile, job, options }) => {
    const tailored = tailorResume(profile as any, job as any, options as any);
    const check = TruthfulnessGuard.verifyTailoredResume(profile as any, tailored);
    tailored.truthfulnessScore = check.score;
    tailored.unsupportedClaimsCount = check.unsupportedClaims.length;
    return { tailored, check };
  },
});

server.register('documents.generateCoverLetter', {
  inputSchema: z.object({
    profile: UserProfileSchema,
    job: JobPostingSchema,
    language: z.string().optional(),
  }),
  handler: ({ profile, job, language }) => {
    return generateCoverLetter(profile as any, job as any, language as any);
  },
});

server.register('documents.getScreeningAnswer', {
  inputSchema: z.object({
    question: z.string().min(1),
    profile: UserProfileSchema,
  }),
  handler: async ({ question, profile }) => {
    if (defaultLlamaRuntime.isInstructModelAvailable()) {
      try {
        const llmAns = await generateScreeningAnswerWithLlm(question, profile as any);
        if (llmAns) {
          return {
            answer: llmAns.answer,
            confidence: llmAns.confidence,
            evidenceSpan: llmAns.evidenceSpan,
            source: 'local-ai',
          };
        }
      } catch {
        // Fallback to rule-based AnswerBank
      }
    }
    return defaultAnswerBank.getAnswer(question, profile as any);
  },
});

server.register('documents.verifyTruthfulness', {
  inputSchema: z.object({
    profile: UserProfileSchema,
    tailored: z.record(z.unknown()),
  }),
  handler: ({ profile, tailored }) => {
    return TruthfulnessGuard.verifyTailoredResume(profile as any, tailored as any);
  },
});

server.register('documents.exportPdf', {
  inputSchema: z.object({
    resume: z.record(z.unknown()).optional(),
    coverLetter: z.record(z.unknown()).optional(),
    html: z.string().optional(),
    filename: z.string().optional(),
  }),
  handler: async ({ resume, coverLetter, html, filename }) => {
    let resolvedPath: string;
    try {
      resolvedPath = resolveExportPath(filename, '.pdf');
    } catch (err: any) {
      throw new RpcError(RpcErrorCode.InvalidParams, err.message);
    }
    await fs.mkdir(path.dirname(resolvedPath), { recursive: true });

    if (html) {
      const buffer = await exportToPdf(html, { outputPath: resolvedPath });
      return { success: true, size: buffer.length, outputPath: resolvedPath, filePath: resolvedPath };
    } else if (resume) {
      const buffer = await exportResumeToPdf(resume as any, { outputPath: resolvedPath });
      return { success: true, size: buffer.length, outputPath: resolvedPath, filePath: resolvedPath };
    } else if (coverLetter) {
      const buffer = await exportCoverLetterToPdf(coverLetter as any, { outputPath: resolvedPath });
      return { success: true, size: buffer.length, outputPath: resolvedPath, filePath: resolvedPath };
    }
    throw new RpcError(RpcErrorCode.InvalidParams, 'Neither html, resume, nor coverLetter provided for PDF export');
  },
});

server.register('documents.exportDocx', {
  inputSchema: z.object({
    resume: z.record(z.unknown()).optional(),
    contentJson: z.string().optional(),
    filename: z.string().optional(),
  }),
  handler: async ({ resume, contentJson, filename }) => {
    let resolvedPath: string;
    try {
      resolvedPath = resolveExportPath(filename, '.docx');
    } catch (err: any) {
      throw new RpcError(RpcErrorCode.InvalidParams, err.message);
    }
    await fs.mkdir(path.dirname(resolvedPath), { recursive: true });
    const targetResume = resume || (contentJson ? JSON.parse(contentJson) : null);
    if (!targetResume) {
      throw new RpcError(RpcErrorCode.InvalidParams, 'Neither resume nor contentJson provided for DOCX export');
    }
    const buffer = await exportResumeToDocx(targetResume as any, { outputPath: resolvedPath });
    return { success: true, size: buffer.length, outputPath: resolvedPath, filePath: resolvedPath };
  },
});

// --- Phase 5: Application Engine & ATS Automation ---
server.register('application.queue', {
  inputSchema: z.object({
    job: JobPostingSchema,
    profile: UserProfileSchema,
    tailoredResumePath: z.string().optional(),
    coverLetterText: z.string().optional(),
    mode: ApplicationModeSchema.optional(),
    answers: z.record(z.string()).optional(),
  }),
  handler: (params) => {
    if (params.tailoredResumePath) {
      try {
        params.tailoredResumePath = resolveAllowedEnginePath(params.tailoredResumePath, ['sources', 'exports']);
      } catch (err: any) {
        throw new RpcError(RpcErrorCode.InvalidParams, err.message);
      }
    }
    return applicationEngine.queueApplication(params as any);
  },
});

server.register('application.getAll', {
  inputSchema: z.unknown().optional(),
  handler: () => applicationEngine.getAllApplications(),
});

server.register('application.get', {
  inputSchema: z.object({
    id: z.string().min(1),
  }),
  handler: ({ id }) => applicationEngine.getApplication(id),
});

server.register('application.closeAll', {
  inputSchema: z.unknown().optional(),
  handler: async () => {
    const closedCount = await applicationEngine.closeAllSessions();
    return { closedCount };
  },
});

/** The finished academic drafts for a job, exported as PDFs, by form upload kind. */
/** The uploaded files the app sends, as form upload kinds (only files inside the app's own sources folder). */
function uploadedFilesFrom(documents: unknown): Record<string, string> {
  const map: Record<string, string> = {
    transcript: 'transcripts',
    evaluation: 'evaluation_document',
    license: 'license_document',
    certificate: 'certificate_document',
    photo: 'photo',
    // Owner, 2026-12-05: the applicant's own statements, letters and evaluations, for their own fields.
    recommendation: 'recommendation_letters',
    teaching_statement: 'teaching_philosophy',
    research_statement: 'research_statement',
    diversity_statement: 'diversity_statement',
    teaching_evaluation: 'teaching_evaluations',
  };
  const out: Record<string, string> = {};
  if (!documents || typeof documents !== 'object') return out;
  for (const [kind, field] of Object.entries(map)) {
    const p = (documents as Record<string, unknown>)[kind];
    if (typeof p !== 'string' || !p) continue;
    try {
      out[field] = resolveAllowedEnginePath(p, ['sources']);
    } catch {
      // A path outside the app's folders is never uploaded.
    }
  }
  return out;
}

async function exportAcademicDrafts(drafts: unknown, jobId: string, company: string): Promise<Record<string, string> | undefined> {
  const ready = readyDraftsFor(drafts, jobId);
  if (ready.length === 0) return undefined;
  const out: Record<string, string> = {};
  const base = company.replace(/[^\w.-]+/g, '-').slice(0, 40) || 'application';
  for (const d of ready) {
    try {
      const filePath = resolveExportPath(`academic-${d.kind}-${base}.pdf`, '.pdf');
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await exportToPdf(academicMarkdownToHtml(d.markdown, d.kind), { outputPath: filePath });
      out[d.fillKind] = filePath;
    } catch {
      // A document that cannot be exported is left for the user to upload.
    }
  }
  return Object.keys(out).length ? out : undefined;
}

server.register('application.execute', {
  inputSchema: z.object({
    id: z.string().min(1),
    profile: UserProfileSchema,
    job: JobPostingSchema.optional(),
    mode: ApplicationModeSchema.optional(),
    resumePath: z.string().optional(),
    tailoredResumePath: z.string().optional(),
    coverLetterText: z.string().optional(),
    coverLetterPath: z.string().optional(),
    answers: z.record(z.string()).optional(),
    windowBounds: z
      .object({
        x: z.number(),
        y: z.number(),
        width: z.number(),
        height: z.number(),
      })
      .optional(),
    /** The academic settings (ADR 0002, Phase 7): answers and finished documents for faculty forms. */
    academic: z.any().optional(),
    /** The user's own uploaded files by kind: { transcript, evaluation, license, certificate, photo } -> path. */
    documents: z.any().optional(),
  }),
  handler: async (params) => {
    try {
      if (params.windowBounds) {
        applicationEngine.setWindowBounds(params.windowBounds);
      }
      const academicCtx = (params.academic ?? null) as AcademicFillContext | null;
      let academicDocuments: Record<string, string> | undefined;
      if (academicCtx && params.job) {
        // The user's own answers win over the academic ones.
        params.answers = { ...academicFormAnswers(params.job as any, params.profile as any, academicCtx), ...(params.answers ?? {}) };
        academicDocuments = await exportAcademicDrafts(academicCtx.drafts, params.job.id, params.job.company);
      }
      // The user's own uploaded transcript, evaluation, license, certificate and photo (2026-12-03).
      const ownFiles = uploadedFilesFrom(params.documents);
      if (Object.keys(ownFiles).length) academicDocuments = { ...ownFiles, ...(academicDocuments ?? {}) };
      let targetId = params.id;
      let resumePath = params.tailoredResumePath || params.resumePath;
      if (resumePath) {
        try {
          resumePath = resolveAllowedEnginePath(resumePath, ['sources', 'exports']);
        } catch (err: any) {
          throw new RpcError(RpcErrorCode.InvalidParams, err.message);
        }
      }
      let coverLetterPath = params.coverLetterPath;
      if (coverLetterPath) {
        try {
          coverLetterPath = resolveAllowedEnginePath(coverLetterPath, ['exports']);
        } catch (err: any) {
          throw new RpcError(RpcErrorCode.InvalidParams, err.message);
        }
      }
      if (!applicationEngine.getApplication(targetId) && params.job) {
        const queued = applicationEngine.queueApplication({
          id: targetId,
          job: params.job as any,
          profile: params.profile as any,
          tailoredResumePath: resumePath,
          coverLetterText: params.coverLetterText,
          coverLetterPath,
          mode: params.mode || 'review',
          answers: params.answers,
          academicDocuments,
        });
        targetId = queued.id;
      }
      return await applicationEngine.executeApplication(targetId, {
        ...params,
        tailoredResumePath: resumePath,
        // A finished academic cover letter when the application has none of its own.
        coverLetterPath: coverLetterPath || academicDocuments?.cover_letter,
        academicDocuments,
      } as any);
    } catch (err: any) {
      throw new RpcError(RpcErrorCode.BrowserAutomationError, `Application execution failed: ${err.message}`);
    }
  },
});

server.register('application.resume', {
  inputSchema: z.object({
    id: z.string().min(1),
    profile: UserProfileSchema.optional(),
    tailoredResumePath: z.string().optional(),
    coverLetterText: z.string().optional(),
    answers: z.record(z.string()).optional(),
  }),
  handler: async ({ id, profile, tailoredResumePath, coverLetterText, answers }) => {
    try {
      let safeResumePath = tailoredResumePath;
      if (safeResumePath) {
        safeResumePath = resolveAllowedEnginePath(safeResumePath, ['sources', 'exports']);
      }
      return await applicationEngine.resumeApplication(id, {
        profile: profile as any,
        tailoredResumePath: safeResumePath,
        coverLetterText,
        answers,
      });
    } catch (err: any) {
      throw new RpcError(RpcErrorCode.BrowserAutomationError, `Failed to resume application: ${err.message}`);
    }
  },
});

server.register('application.submitReviewed', {
  inputSchema: z.object({
    id: z.string().min(1),
    submitAttemptId: z.string().optional(),
    profile: UserProfileSchema.optional(),
    job: JobPostingSchema.optional(),
    tailoredResumePath: z.string().optional(),
    coverLetterText: z.string().optional(),
    acceptedMismatchIds: z.array(z.string()).optional(),
  }),
  handler: async ({ id, submitAttemptId, profile, job, tailoredResumePath, coverLetterText, acceptedMismatchIds }) => {
    try {
      return await applicationEngine.submitReviewedApplication(id, {
        submitAttemptId,
        profile: profile as any,
        job: job as any,
        tailoredResumePath,
        coverLetterText,
        acceptedMismatchIds,
      });
    } catch (err: any) {
      throw new RpcError(RpcErrorCode.BrowserAutomationError, `Failed to submit reviewed application: ${err.message}`);
    }
  },
});

// Fills specific questions in the open review window with answers the applicant gave in the app.
server.register('application.answerFields', {
  inputSchema: z.object({
    id: z.string().min(1),
    answers: z
      .array(z.object({ fieldId: z.string().min(1), label: z.string().optional(), value: z.string() }))
      .min(1),
  }),
  handler: async ({ id, answers }) => {
    try {
      return await applicationEngine.answerFields(id, answers);
    } catch (err: any) {
      throw new RpcError(RpcErrorCode.BrowserAutomationError, `Failed to fill the answers: ${err.message}`);
    }
  },
});

server.register('application.cancel', {
  inputSchema: z.object({
    id: z.string().min(1),
  }),
  handler: async ({ id }) => {
    return applicationEngine.cancelApplication(id);
  },
});

server.register('system.shutdown', async () => {
  setTimeout(() => process.exit(0), 50);
  return { status: 'shutting_down' };
});

// Start listening on stdio. When the app's end closes (it quit, crashed or was force-quit), nobody
// is left to answer, so the engine stops: before, it kept running on its own, with a loaded AI
// model holding 2-4 GB, which an 8 GB Mac cannot spare (2026-12-07). Browsers it opened close with it.
server.start(() => {
  console.error('[engine] the app closed its connection; stopping.');
  setTimeout(() => {
    void applicationEngine
      .closeAllSessions()
      .catch(() => 0)
      .finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  }, 200).unref();
});

// Handle graceful termination
process.on('SIGTERM', () => {
  server.stop();
  process.exit(0);
});

process.on('SIGINT', () => {
  server.stop();
  process.exit(0);
});

export { server };
