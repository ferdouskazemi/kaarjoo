use serde::{Deserialize, Serialize};
use specta::Type;

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SourceSearchStatusDto {
    pub id: String,
    /// "ok", "partial" (out of time after finding some jobs) or "failed".
    pub status: String,
    pub error: Option<String>,
    /// The source's own name ("CSU Careers (California State University)"), for messages.
    pub name: Option<String>,
    /// It ran out of its time because the site was slow, so some jobs may be missing.
    pub timed_out: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct JobsSearchResponseDto {
    pub jobs: Vec<JobPostingDto>,
    pub sources: Vec<SourceSearchStatusDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct BoundingBoxDto {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct FactProvenanceDto {
    #[serde(rename = "sourceFileId")]
    pub source_file_id: String,
    pub page: i32,
    #[serde(rename = "textSpan")]
    pub text_span: String,
    pub bbox: Option<BoundingBoxDto>,
    pub confidence: f64,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FactEvidenceDto {
    pub source_file_id: String,
    pub page: i32,
    pub char_start: i32,
    pub char_end: i32,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedFactProvenanceDto {
    pub value: String,
    pub confidence: f64,
    pub evidence: Option<FactEvidenceDto>,
    pub method: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ProfileIssueDto {
    pub severity: String,
    pub field_path: String,
    pub message_key: String,
    pub suggested_action: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ContactInfoDto {
    #[serde(rename = "fullName")]
    pub full_name: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub location: Option<String>,
    #[serde(rename = "linkedinUrl")]
    pub linkedin_url: Option<String>,
    #[serde(rename = "githubUrl")]
    pub github_url: Option<String>,
    #[serde(rename = "portfolioUrl")]
    pub portfolio_url: Option<String>,
    pub provenance: Option<FactProvenanceDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ExperienceItemDto {
    pub id: String,
    pub title: Option<String>,
    pub company: Option<String>,
    pub location: Option<String>,
    #[serde(rename = "startDate")]
    pub start_date: Option<String>,
    #[serde(rename = "endDate")]
    pub end_date: Option<String>,
    #[serde(rename = "isCurrent")]
    pub is_current: bool,
    pub description: Option<String>,
    #[serde(default)]
    pub achievements: Vec<String>,
    #[serde(default, rename = "skillsUsed")]
    pub skills_used: Vec<String>,
    pub provenance: Option<FactProvenanceDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct EducationItemDto {
    pub id: String,
    pub institution: String,
    pub degree: String,
    #[serde(rename = "fieldOfStudy")]
    pub field_of_study: Option<String>,
    #[serde(rename = "startDate")]
    pub start_date: Option<String>,
    #[serde(rename = "endDate")]
    pub end_date: Option<String>,
    pub grade: Option<String>,
    pub provenance: Option<FactProvenanceDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct SkillItemDto {
    pub id: String,
    pub name: String,
    #[serde(rename = "escoId")]
    pub esco_id: Option<String>,
    pub category: Option<String>,
    #[serde(rename = "yearsOfExperience")]
    pub years_of_experience: Option<f64>,
    pub level: Option<String>,
    pub confidence: Option<f64>,
    pub provenance: Option<FactProvenanceDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct UserProfileDto {
    pub id: String,
    pub version: i32,
    pub contact: ContactInfoDto,
    pub summary: Option<String>,
    #[serde(default)]
    pub experiences: Vec<ExperienceItemDto>,
    #[serde(default)]
    pub education: Vec<EducationItemDto>,
    #[serde(default)]
    pub skills: Vec<SkillItemDto>,
    #[serde(default, rename = "targetTitles")]
    pub target_titles: Vec<String>,
    #[serde(default, rename = "fieldProvenance")]
    pub field_provenance: std::collections::HashMap<String, ExtractedFactProvenanceDto>,
    #[serde(default)]
    pub issues: Vec<ProfileIssueDto>,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "updatedAt")]
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ProfileExtractionResultDto {
    pub profile: UserProfileDto,
    #[serde(default)]
    pub issues: Vec<ProfileIssueDto>,
    #[serde(rename = "sourceFileId")]
    pub source_file_id: String,
    #[serde(rename = "sourceFileName")]
    pub source_file_name: String,
    #[serde(rename = "pagesCount")]
    pub pages_count: i32,
    #[serde(rename = "rawText")]
    pub raw_text: String,
    /// The local AI is improving this reading in the background ("profile:aiRefined" when done).
    #[serde(rename = "aiPending", default)]
    pub ai_pending: Option<bool>,
    /// What the file was: "resume", "certificate", "license", "transcript", "evaluation",
    /// "photo" or "other" (2026-12-03). Only a résumé changes the profile.
    #[serde(rename = "documentKind", default)]
    pub document_kind: Option<String>,
    /// What was read from a file that is not a résumé, in a few words.
    #[serde(rename = "documentSummary", default)]
    pub document_summary: Option<String>,
}

/// One file of a multi-file upload: what it was and what was read, or why it could not be read.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct DocumentImportResultDto {
    #[serde(rename = "fileName")]
    pub file_name: String,
    pub kind: String,
    pub summary: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct SalaryRangeDto {
    pub min: Option<f64>,
    pub max: Option<f64>,
    pub currency: String,
    pub period: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct JobPostingDto {
    pub id: String,
    #[serde(rename = "sourceId")]
    pub source_id: String,
    #[serde(rename = "sourceName")]
    pub source_name: String,
    #[serde(rename = "canonicalUrl")]
    pub canonical_url: String,
    #[serde(rename = "applyUrl")]
    pub apply_url: String,
    pub title: String,
    pub company: String,
    pub location: Option<String>,
    #[serde(rename = "remoteType")]
    pub remote_type: String,
    #[serde(rename = "employmentType")]
    pub employment_type: Option<String>,
    pub salary: Option<SalaryRangeDto>,
    #[serde(rename = "descriptionMarkdown")]
    pub description_markdown: String,
    #[serde(default)]
    pub requirements: Vec<String>,
    #[serde(rename = "postedAt")]
    pub posted_at: Option<String>,
    #[serde(rename = "expiresAt")]
    pub expires_at: Option<String>,
    #[serde(rename = "atsType")]
    pub ats_type: String,
    #[serde(rename = "contentHash")]
    pub content_hash: String,
    #[serde(rename = "simHash")]
    pub sim_hash: Option<String>,
    #[serde(rename = "matchScore")]
    pub match_score: Option<f64>,
    /// The employer's logo when the job board's feed names one.
    #[serde(rename = "companyLogoUrl", default)]
    pub company_logo_url: Option<String>,
    /// When Kaarjoo first saw the job (UTC "YYYY-MM-DD HH:MM:SS"); None outside the database.
    #[serde(rename = "firstSeen", default)]
    pub first_seen: Option<String>,
}

/// A job the person pasted (2026-12-06): for postings the app may not read itself, such as
/// LinkedIn's. The link, if given, is kept for the person to open and never fetched.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct PastedJobDto {
    pub text: String,
    pub title: String,
    pub company: String,
    pub location: Option<String>,
    pub url: Option<String>,
}

/// One company whose logo the job list wants.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CompanyLogoRequestDto {
    pub company: String,
    #[serde(rename = "canonicalUrl")]
    pub canonical_url: Option<String>,
    #[serde(rename = "applyUrl")]
    pub apply_url: Option<String>,
    #[serde(rename = "atsType")]
    pub ats_type: Option<String>,
    #[serde(rename = "logoUrl")]
    pub logo_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CompanyLogoDto {
    pub company: String,
    /// A data: URL of the image, or None when no logo was found.
    #[serde(rename = "dataUrl")]
    pub data_url: Option<String>,
    /// Still being looked up; ask again later.
    #[serde(default)]
    pub pending: Option<bool>,
    /// A small icon: show it at its own size.
    #[serde(default)]
    pub small: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct JobsSearchQueryDto {
    pub keywords: Option<Vec<String>>,
    #[serde(default)]
    pub titles: Option<Vec<String>>,
    #[serde(default)]
    pub skills: Option<Vec<String>>,
    pub locations: Option<Vec<String>>,
    #[serde(rename = "remoteOnly")]
    pub remote_only: Option<bool>,
    pub company: Option<String>,
    #[serde(rename = "atsType")]
    pub ats_type: Option<String>,
    pub limit: Option<u32>,
    /// "industry", "academic" or "both" (the pref.careerTrack setting when not given).
    #[serde(default, rename = "careerTrack")]
    pub career_track: Option<String>,
    /// The profile's degrees as "degree | field of study", for the academic search plan.
    #[serde(default)]
    pub degrees: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct MatchBreakdownDto {
    #[serde(rename = "hardFilter")]
    pub hard_filter: f64,
    pub semantic: f64,
    #[serde(rename = "skillCoverage")]
    pub skill_coverage: f64,
    pub rerank: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct MatchResultDto {
    #[serde(rename = "jobId")]
    pub job_id: String,
    #[serde(rename = "profileId")]
    pub profile_id: String,
    pub score: f64,
    pub breakdown: MatchBreakdownDto,
    #[serde(rename = "topReasons")]
    pub top_reasons: Vec<String>,
    #[serde(rename = "matchedSkills")]
    pub matched_skills: Vec<String>,
    #[serde(rename = "missingSkills")]
    pub missing_skills: Vec<String>,
    #[serde(rename = "whyNotHigher")]
    pub why_not_higher: Option<String>,
    #[serde(rename = "userFeedback")]
    pub user_feedback: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct TailoredDocumentResultDto {
    #[serde(rename = "jobId")]
    pub job_id: String,
    #[serde(rename = "templateId")]
    pub template_id: String,
    pub language: String,
    #[serde(rename = "resumeHtml")]
    pub resume_html: String,
    #[serde(rename = "coverLetterText")]
    pub cover_letter_text: String,
    #[serde(rename = "truthfulnessScore")]
    pub truthfulness_score: f64,
    #[serde(rename = "truthfulnessPassed")]
    pub truthfulness_passed: bool,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct FilledFieldDto {
    #[serde(rename = "fieldId")]
    pub field_id: String,
    pub label: String,
    pub value: String,
    #[serde(rename = "displayValue")]
    pub display_value: String,
    pub confidence: f64,
    #[serde(rename = "isRequired")]
    pub is_required: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ReviewChecklistItemDto {
    pub id: String,
    pub label: String,
    pub value: String,
    pub status: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default)]
    pub required: Option<bool>,
    #[serde(default)]
    pub source: Option<String>,
    /// Field type on the form ("radio", "combobox", "text", ...), so the app can offer the same
    /// answers the form accepts.
    #[serde(default, rename = "fieldType")]
    pub field_type: Option<String>,
    #[serde(default)]
    pub options: Option<Vec<ChecklistOptionDto>>,
    #[serde(default, rename = "canonicalField")]
    pub canonical_field: Option<String>,
    /// Draft answer written by the local AI for the applicant to review (never filled by itself).
    #[serde(default)]
    pub suggestion: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ChecklistOptionDto {
    pub label: String,
    pub value: String,
}

/// One answer given in the app for a question on the open application form.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct AnswerFieldInputDto {
    #[serde(rename = "fieldId")]
    pub field_id: String,
    pub label: Option<String>,
    pub value: String,
    #[serde(rename = "canonicalField")]
    pub canonical_field: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct AnswerFieldOutcomeDto {
    #[serde(rename = "fieldId")]
    pub field_id: String,
    pub ok: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct AnswerFieldsResultDto {
    #[serde(rename = "reviewChecklist")]
    pub review_checklist: Vec<ReviewChecklistItemDto>,
    #[serde(rename = "missingRequiredFields")]
    pub missing_required_fields: Vec<String>,
    pub results: Vec<AnswerFieldOutcomeDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct TimelineEventDto {
    pub id: String,
    pub status: String,
    pub timestamp: String,
    pub title: String,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ApplicationRecordDto {
    pub id: String,
    #[serde(rename = "jobId")]
    pub job_id: String,
    #[serde(rename = "jobTitle")]
    pub job_title: String,
    pub company: String,
    pub location: Option<String>,
    #[serde(rename = "applyUrl")]
    pub apply_url: String,
    #[serde(rename = "atsType")]
    pub ats_type: String,
    pub mode: String,
    pub status: String,
    #[serde(rename = "matchScore")]
    pub match_score: Option<f64>,
    #[serde(rename = "profileId")]
    pub profile_id: String,
    #[serde(rename = "tailoredResumePath")]
    pub tailored_resume_path: Option<String>,
    #[serde(rename = "coverLetterText")]
    pub cover_letter_text: Option<String>,
    /// Cover letter as a PDF, for forms that ask for a file ("Additional Attachments").
    #[serde(rename = "coverLetterPath", default)]
    pub cover_letter_path: Option<String>,
    pub notes: Option<String>,
    #[serde(rename = "interviewDate")]
    pub interview_date: Option<String>,
    #[serde(rename = "submittedAt")]
    pub submitted_at: Option<String>,
    #[serde(rename = "screenshotBeforeSubmit")]
    pub screenshot_before_submit: Option<String>,
    #[serde(rename = "screenshotConfirmation")]
    pub screenshot_confirmation: Option<String>,
    #[serde(default, rename = "stopReason")]
    pub stop_reason: Option<String>,
    #[serde(default, rename = "stopMessage")]
    pub stop_message: Option<String>,
    #[serde(default, rename = "missingRequiredFields")]
    pub missing_required_fields: Vec<String>,
    #[serde(default, rename = "submitAttemptId")]
    pub submit_attempt_id: Option<String>,
    #[serde(default, rename = "filledFields")]
    pub filled_fields: Vec<FilledFieldDto>,
    #[serde(default, rename = "reviewChecklist")]
    pub review_checklist: Vec<ReviewChecklistItemDto>,
    #[serde(default)]
    pub timeline: Vec<TimelineEventDto>,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "updatedAt")]
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct TaskDto {
    pub id: String,
    #[serde(rename = "taskType")]
    pub task_type: String,
    pub status: String,
    #[serde(rename = "payloadJson")]
    pub payload_json: String,
    #[serde(rename = "resultJson")]
    pub result_json: Option<String>,
    #[serde(rename = "errorText")]
    pub error_text: Option<String>,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "updatedAt")]
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct CompanyBoardDto {
    pub id: String,
    pub name: String,
    pub domain: String,
    #[serde(rename = "atsType")]
    pub ats_type: String,
    #[serde(rename = "boardSlug")]
    pub board_slug: String,
    #[serde(rename = "boardUrl")]
    pub board_url: String,
    pub country: String,
    pub headquarters: Option<String>,
    pub industry: Option<String>,
    pub active: bool,
    #[serde(rename = "lastSyncedAt")]
    pub last_synced_at: Option<String>,
    #[serde(rename = "jobCount")]
    pub job_count: i64,
    #[serde(rename = "logoUrl")]
    pub logo_url: Option<String>,
    #[serde(rename = "sizeBucket")]
    pub size_bucket: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(rename = "remotePolicy")]
    pub remote_policy: Option<String>,
    #[serde(rename = "isFollowed")]
    pub is_followed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct DirectoryUpdateCheckDto {
    #[serde(rename = "hasUpdate")]
    pub has_update: bool,
    #[serde(rename = "currentVersion")]
    pub current_version: String,
    #[serde(rename = "latestVersion")]
    pub latest_version: Option<String>,
    pub sha256: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ModelStatusDto {
    pub id: String,
    pub name: String,
    pub role: String,
    pub tier: String,
    pub license: String,
    pub sha256: String,
    #[serde(rename = "fileName")]
    pub file_name: String,
    #[serde(rename = "modelsDir")]
    pub models_dir: String,
    #[serde(rename = "localPath")]
    pub local_path: String,
    pub installed: bool,
    #[serde(rename = "partialBytes")]
    pub partial_bytes: f64,
    #[serde(rename = "bundledInApp")]
    pub bundled_in_app: bool,
    #[serde(rename = "sizeBytes")]
    pub size_bytes: f64,
    #[serde(rename = "downloadUrl")]
    pub download_url: String,
    /// Memory the computer needs for this model, as the app measured it (engine plus system).
    #[serde(rename = "minRamGb", default)]
    pub min_ram_gb: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct AiHardwareReportDto {
    pub platform: String,
    pub arch: String,
    #[serde(rename = "totalRamGb")]
    pub total_ram_gb: f64,
    #[serde(rename = "cpuCores")]
    pub cpu_cores: i32,
    #[serde(rename = "gpuBackend")]
    pub gpu_backend: String,
    #[serde(rename = "vramTotalBytes")]
    pub vram_total_bytes: f64,
    #[serde(rename = "vramFreeBytes")]
    pub vram_free_bytes: f64,
    #[serde(rename = "recommendedTier")]
    pub recommended_tier: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LogsSnapshotDto {
    /// Full path of the log file the lines were read from (None when no log exists yet).
    pub file_path: Option<String>,
    /// Folder holding all daily log files.
    pub logs_dir: String,
    /// Most recent lines, oldest first.
    pub lines: Vec<String>,
    /// Problems recorded while setting up logging, if any.
    pub setup_warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ModelDownloadProgressDto {
    pub model_id: String,
    pub downloaded_bytes: f64,
    pub total_bytes: f64,
    pub percent: f64,
    pub bytes_per_sec: f64,
    pub eta_sec: Option<f64>,
    pub connections: Option<u32>,
    /// downloading | verifying | completed | error | paused
    pub status: String,
    pub error: Option<String>,
}
