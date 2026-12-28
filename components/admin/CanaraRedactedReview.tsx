"use client";
import { useRef, useState } from "react";
import { readCanaraRedactedReport } from "@/lib/admin/canara-redacted-review-report.mjs";

type Report = { rowsExamined: number; ambiguousRows: number; excludedRows: number; candidates: { referenceSuffix: string; method: string; amountPaise: number; observedAtMs: number }[] };

export default function CanaraRedactedReview() {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [limit, setLimit] = useState(50);
  const generation = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  function clear() {
    generation.current++;
    setReport(null); setError(""); setLimit(50);
    if (input.current) input.current.value = "";
  }
  async function load(file: File | undefined) {
    clear();
    const current = generation.current;
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".json") || file.size > 2097152) { setError("Select a redacted review JSON report, not a PDF or raw statement."); return; }
    try {
      const result = readCanaraRedactedReport(await file.text());
      if (current !== generation.current) return;
      if (!result.ok) { setError("Invalid redacted review report."); return; }
      setReport(result.report as Report);
    } catch { if (current === generation.current) setError("Unable to read the redacted report."); }
  }
  return <section aria-labelledby="canara-redacted-heading" className="panel-card mt-5 space-y-4 p-5">
    <h2 id="canara-redacted-heading" className="text-base font-bold">Canara Bank — local redacted report review</h2>
    <p className="text-xs">Development only. This viewer reads a pre-redacted JSON report in browser memory. Do not select a bank PDF or raw statement. The report is unverified, may be forged, and cannot authorize payment. No upload or settlement action is provided.</p>
    <label className="block text-xs">Select redacted review JSON<input ref={input} className="mt-2 block" type="file" accept=".json,application/json" onChange={e=>void load(e.target.files?.[0])}/></label>
    <button type="button" onClick={clear} className="rounded-lg border px-3 py-2 text-xs">Clear review</button>
    {error && <p role="alert" className="text-xs text-red-500">{error}</p>}
    {report && <div aria-live="polite" className="space-y-3">
      <p className="text-xs font-semibold text-amber-700">Unverified statement claims — not approved payments</p>
      <p className="text-xs">{report.rowsExamined} examined · {report.ambiguousRows} ambiguous · {report.excludedRows} excluded · {report.candidates.length} review candidates</p>
      <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr><th>Masked reference</th><th>Method</th><th>Claimed amount</th><th>Observed time (IST)</th></tr></thead><tbody>
      {report.candidates.slice(0,limit).map((r,i)=><tr key={i}><td className="py-2">••••••••{r.referenceSuffix}</td><td>{r.method==="manual_upi"?"UPI":"IMPS"}</td><td>₹{(r.amountPaise/100).toFixed(2)}</td><td>{new Date(r.observedAtMs).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})}</td></tr>)}
      </tbody></table></div>
      {report.candidates.length>limit && <button type="button" onClick={()=>setLimit(n=>n+50)} className="rounded-lg border px-3 py-2 text-xs">Show next 50</button>}
      <p className="text-xs">Settlement unavailable. Independent bank evidence and an authorized atomic settlement workflow are required.</p>
    </div>}
  </section>;
}
