import { academicJobFit, classifyAcademicRole, parseAcademicProfile, teachingYears, type AcademicJobFit, type AcademicProfile, type JobPosting, type UserProfile } from '@kaarjoo/shared';

/**
 * Academic jobs on the academic career track (ADR 0002): a faculty posting is judged on the
 * discipline's minimum qualifications and how close its subject is to the candidate's degrees,
 * not on the industry job titles of the profile ("Microbiology Instructor" is not in the role
 * family of "Research Scientist", yet it may be the best fit).
 */
export function academicFitFor(
  profile: UserProfile,
  job: JobPosting,
  academicTrack?: boolean,
  academic?: AcademicProfile | null,
  institutionOf?: (job: JobPosting) => string | undefined
): AcademicJobFit | null {
  if (!academicTrack) return null;
  let role = classifyAcademicRole(job.title, job.descriptionMarkdown ?? '', job.company ?? '');
  // An employer written short ("UCLA") is a university when the US college list knows it
  // (2026-12-05: "Chemistry Instructor - UCLA Extension" was ranked as an industry job).
  if (!role.isAcademic) {
    const known = institutionOf?.(job);
    if (known) role = classifyAcademicRole(job.title, job.descriptionMarkdown ?? '', known);
  }
  if (!role.isAcademic) return null;
  return academicJobFit(
    { title: job.title, description: job.descriptionMarkdown, company: job.company },
    {
      degrees: (profile.education ?? []).map((e) => ({ degree: e.degree, fieldOfStudy: e.fieldOfStudy, institution: e.institution })),
      teachingYears: academic ? teachingYears(academic.teaching) : undefined,
      coursesTaught: academic ? [...academic.coursesTaught, ...academic.canTeach] : undefined,
      // Years of work in a career-technical field, and the licenses held (2026-12-03).
      work: profile.experiences ?? [],
      licenses: profile.certifications ?? [],
    }
  );
}

/** The `academic.profile` setting as sent by the app (JSON text or an object), or null. */
export function academicProfileFrom(value: unknown): AcademicProfile | null {
  if (!value) return null;
  return parseAcademicProfile(typeof value === 'string' ? value : JSON.stringify(value));
}

/** The overall score of an academic job: subject and degree fit first, the usual signals after. */
export function academicOverallScore(fit: AcademicJobFit, weightedSemantic: number, hardFilterScore: number, rerankScore: number): number {
  return Math.round(fit.subjectFit * 0.7 + weightedSemantic * 0.1 + hardFilterScore * 0.1 + rerankScore * 0.1);
}

/** A short English reason for the match list ("Ph.D. in Microbiology meets Biological Sciences"). */
export function academicReason(fit: AcademicJobFit): string | null {
  const r = fit.reasons[0];
  if (!r) return null;
  switch (r.code) {
    case 'degree_in_discipline':
      return `${r.degree} in ${r.subject} meets the ${r.discipline} minimum qualifications`;
    case 'degree_combination':
      return `Your degrees (with ${r.subject}) meet the ${r.discipline} minimum qualifications`;
    case 'experience_needed':
      return `${r.subject} fits ${r.discipline}; the college also asks for years of work in the field`;
    case 'equivalency_possible':
      return `${r.subject} may qualify for ${r.discipline} through equivalency`;
    case 'degree_not_matching':
      return `Your degrees are not in ${r.discipline}`;
    default:
      return null;
  }
}
