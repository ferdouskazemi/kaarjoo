import { Page } from 'playwright-core';
import {
  AtsType,
  ApplicationStatus,
  StopReason,
  FormField,
  FilledFieldValue,
  ReviewChecklistItem,
  UserProfile,
} from '@kaarjoo/shared';

export interface FormFillerContext {
  profile: UserProfile;
  tailoredResumePath?: string;
  coverLetterPath?: string;
  coverLetterText?: string;
  answers?: Record<string, string>;
  /**
   * Academic documents as PDF paths, by kind (ADR 0002, Phase 7): cv, cover_letter,
   * teaching_philosophy, research_statement, diversity_statement, references_document,
   * equivalency_document, other_document; and the user's own uploaded files: transcripts,
   * evaluation_document, license_document, certificate_document, photo, teaching_evaluations, recommendation_letters. A field asking for one
   * Kaarjoo does not have is left for the user, never filled with the résumé.
   */
  academicDocuments?: Record<string, string>;
  /** The employer the form belongs to (for "have you worked for us before?"). */
  company?: string;
  jobTitle?: string;
  jobDescription?: string;
  /** Optional local-AI helper for questions the rules cannot answer (see assistant.ts). */
  assistant?: import('./assistant.js').FormAnswerAssistant;
  mode?: 'review' | 'auto';
  autoSubmitMinConfidence?: number;
  userEditedSelectors?: Set<string>;
}

export interface SubmitFormResult {
  success: boolean;
  status: 'verified' | 'unverified' | 'failed';
  submitButtonNotFound?: boolean;
  confirmationText?: string;
  screenshotConfirmation?: string;
}

export interface FillResult {
  success: boolean;
  status: ApplicationStatus;
  stopReason: StopReason;
  stopMessage?: string;
  filledFields: FilledFieldValue[];
  reviewChecklist: ReviewChecklistItem[];
  screenshotBeforeSubmit?: string;
  screenshotConfirmation?: string;
  missingRequiredFields: string[];
  /** The answers this fill used per selector (kept by the engine for read-back and submit). */
  mappedValues?: Map<string, import('./mapper.js').MappedFieldInfo>;
  /** Draft answers for open questions, per selector, shown to the applicant (never filled). */
  suggestions?: Map<string, string>;
  submissionConfirmationText?: string;
}

export interface AtsFiller {
  name: string;
  atsType: AtsType;
  canHandle(url: string, html?: string): boolean;
  detectFields(page: Page): Promise<FormField[]>;
  fillForm(page: Page, context: FormFillerContext): Promise<FillResult>;
  /** Fills one question with an already resolved answer (used for answers given in the app). */
  fillOneField(page: Page, field: FormField, mapping: import('./mapper.js').MappedFieldInfo): Promise<void>;
  readBackChecklist(
    page: Page,
    fields: FormField[],
    mappedValues?: Map<string, any>,
    fillErrors?: Map<string, string>,
    userEditedSelectors?: Set<string>,
    suggestions?: Map<string, string>
  ): Promise<{ reviewChecklist: ReviewChecklistItem[]; missingRequiredFields: string[] }>;
  submitForm(page: Page): Promise<SubmitFormResult>;
  /** Error messages the form shows after a refused submit, for the user. */
  readFormErrors(page: Page): Promise<string[]>;
}

export interface CaptchaCheckResult {
  detected: boolean;
  type?: 'recaptcha' | 'hcaptcha' | 'turnstile' | 'arkose' | 'generic';
  selector?: string;
}
