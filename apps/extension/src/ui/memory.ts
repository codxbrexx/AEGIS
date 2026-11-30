// UI_DESIGN.md §7.12 — the footer's "Mem" figure. Two honest sources, in order:
//   1. `performance.measureUserAgentSpecificMemory()` — a real whole-page measurement, but it only
//      exists on cross-origin-isolated pages (Chrome), so it is often unavailable here;
//   2. `navigator.deviceMemory` — the machine's RAM bucket, NOT usage, and labelled as such.
// Otherwise `null`, which the footer renders as "—". The perception worker's own `stats` message is
// deliberately NOT used: its `memoryEstimateMB` is the sum of the model files' byte sizes (see
// `perception/runtime/sessions.ts`), i.e. the same number the "Models" field already shows.
// Presenting it as memory use would be a guess dressed as a measurement (UX-6, NFR-15).

export type MemoryReading = { kind: 'measured'; mb: number } | { kind: 'device'; gb: number };

type MeasuringPerformance = Performance & { measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }> };

export async function readMemory(): Promise<MemoryReading | null> {
  const perf = performance as MeasuringPerformance;
  if (typeof perf.measureUserAgentSpecificMemory === 'function' && globalThis.crossOriginIsolated) {
    try {
      const { bytes } = await perf.measureUserAgentSpecificMemory();
      return { kind: 'measured', mb: bytes / (1024 * 1024) };
    } catch {
      // Throws SecurityError when not isolated, NotAllowedError when throttled — fall through.
    }
  }
  const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return deviceMemory !== undefined ? { kind: 'device', gb: deviceMemory } : null;
}
