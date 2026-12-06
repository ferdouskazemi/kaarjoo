/**
 * Whether the local model should write text (a cover letter) now. On the CPU one letter takes
 * minutes: 2026-12-01 tailoring timed out at 60 s, so neither the tailored résumé nor a cover
 * letter was attached. The deterministic template is used there instead.
 */
export async function canWriteWithModel(runtime: {
  isInstructModelAvailable(): boolean;
  usesCpuOnly?(): Promise<boolean>;
}): Promise<boolean> {
  if (!runtime.isInstructModelAvailable()) return false;
  return !((await runtime.usesCpuOnly?.().catch(() => true)) ?? false);
}
