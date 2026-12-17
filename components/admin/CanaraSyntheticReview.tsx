"use client";
import { useEffect, useState } from "react";

type Review = { rowsExamined: number; ambiguousRows: number; excludedRows: number; candidates: { reference: string; amountPaise: number; method: string }[] };

export default function CanaraSyntheticReview() {
  const [ready, setReady] = useState(false);
  useEffect(() => { setReady(true); }, []);
  const [file, setFile] = useState<File | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (!ready || !file || busy) return;
    setBusy(true); setError(""); setReview(null);
    try {
      const r = await fetch("/api/admin/bank-receipt-review", { method: "POST", headers: { "Content-Type": "application/pdf", "X-SocialRUSH-Canara-Fixture": "1" }, body: file, cache: "no-store", mode: "same-origin", credentials: "same-origin", referrerPolicy: "same-origin", redirect: "error" });
      const data = await r.json();
      if (!r.ok) { setError(typeof data.error === "string" ? data.error : "Synthetic review unavailable"); return; }
      setReview(data.review);
    } catch { setError("Synthetic review unavailable"); }
    finally { setBusy(false); }
  }
  return <section aria-labelledby="canara-synthetic-review-heading" className="panel-card mt-5 p-5 space-y-3">
    <h2 id="canara-synthetic-review-heading" className="text-base font-bold">Canara Bank — local synthetic PDF review</h2>
    <p className="text-xs">QA only. Download the dummy PDF below and select that exact file. Do not upload a real bank statement. No payment approval, storage or wallet credit.</p>
    <a className="inline-block text-sm underline" href="/api/admin/bank-receipt-review" download>Download synthetic sample PDF</a>
    <label className="block text-xs">Select synthetic sample PDF
      <input className="block mt-2" type="file" accept="application/pdf,.pdf" disabled={!ready || busy} onChange={e=>{setFile(e.target.files?.[0] ?? null);setReview(null);setError("");}} />
    </label>
    <button type="button" disabled={!ready || !file || busy} onClick={submit} className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Reviewing…" : "Review synthetic PDF"}</button>
    {!ready && <p role="status" className="text-xs">Preparing local review…</p>}
    {error && <p role="alert" className="text-xs text-red-500">{error}</p>}
    {review && <div aria-live="polite" className="text-xs space-y-2">
      <p>{review.rowsExamined} rows examined · {review.excludedRows} excluded · {review.ambiguousRows} ambiguous</p>
      <p className="font-semibold">Review candidates (not approved payments)</p>
      {review.candidates.map(r=><p key={r.reference}>{r.reference} — INR {(r.amountPaise/100).toFixed(2)} — {r.method}</p>)}
    </div>}
  </section>;
}
