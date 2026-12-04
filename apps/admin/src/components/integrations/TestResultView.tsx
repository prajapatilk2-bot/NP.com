import type { TestResult } from "@/lib/api/integrations";

/** Inline outcome of "Send test event": status line + the raw platform response. */
export function TestResultView({ result }: { result: TestResult }) {
  return (
    <div role="status" className={`mt-3 rounded-lg border p-3 text-sm ${result.success ? "border-success/40 bg-success/5" : "border-error/40 bg-error/5"}`}>
      <p className={`font-semibold ${result.success ? "text-green-700" : "text-red-700"}`}>{result.success ? "Test event accepted" : `Test failed${result.error ? `: ${result.error}` : ""}`}</p>
      {result.response !== undefined && <pre className="mt-2 max-h-56 overflow-auto rounded bg-white p-2 text-xs text-zinc-700">{JSON.stringify(result.response, null, 2)}</pre>}
    </div>
  );
}
