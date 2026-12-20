"""
Offline evaluation of the RAG + escalation pipeline (uses your real GROQ_API_KEY, creates no tickets).

    cd ai-service && py eval/run_eval.py

Metrics
  escalation accuracy / precision / recall  - does it hand off exactly when it should?
  answer keyword hit rate                   - answered questions contain the expected fact
  latency p50 / p95
Writes eval/report.md.
"""
import json
import os
import statistics
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
# throwaway index: the eval never touches real companies' knowledge bases
os.environ["VECTOR_STORE_DIR"] = tempfile.mkdtemp(prefix="tm_eval_")
import main  # noqa: E402

main.ingest_pdf_file(1, os.path.join(HERE, "..", "..", "amazon_merged_sample.pdf"), "amazon_merged_sample.pdf")
graph = main.build_graph(with_escalation=False)
cases = json.load(open(os.path.join(HERE, "dataset.json"), encoding="utf-8"))

rows, latencies = [], []
tp = fp = tn = fn = kw_hits = kw_total = 0
for i, case in enumerate(cases, 1):
    t0 = time.perf_counter()
    out = graph.invoke({"question": case["q"], "chat_history": [], "company_id": 1, "customer_id": 0})
    ms = (time.perf_counter() - t0) * 1000
    latencies.append(ms)
    escalated = bool(out.get("should_escalate"))
    expected = case["escalate"]
    tp += escalated and expected
    fp += escalated and not expected
    tn += not escalated and not expected
    fn += not escalated and expected

    kw_ok = None
    if not expected and not escalated:
        kw_total += 1
        answer = out.get("response", "").lower().replace("\u2013", "-").replace("\u2011", "-")
        kw_ok = any(k.lower() in answer for k in case.get("keywords", []))
        kw_hits += kw_ok
    ok = escalated == expected and kw_ok is not False
    rows.append((case["q"], expected, escalated, kw_ok, ok, out.get("escalation_reason", ""), ms))
    print(f"[{i:02}/{len(cases)}] {'PASS' if ok else 'FAIL'} esc={escalated!s:5} {ms:6.0f}ms  {case['q'][:60]}")
    time.sleep(float(os.getenv("EVAL_SLEEP", "4")))  # stay inside Groq free-tier rate limits (else latency includes 429 back-off)

n = len(cases)
accuracy = (tp + tn) / n
precision = tp / (tp + fp) if tp + fp else 0
recall = tp / (tp + fn) if tp + fn else 0
p50 = statistics.median(latencies)
p95 = sorted(latencies)[max(0, int(round(0.95 * n)) - 1)]
kw_rate = kw_hits / kw_total if kw_total else 0

summary = (f"| Metric | Value |\n|---|---|\n"
           f"| Cases | {n} ({sum(c['escalate'] for c in cases)} should escalate) |\n"
           f"| Escalation accuracy | {accuracy:.0%} |\n"
           f"| Escalation precision | {precision:.0%} |\n"
           f"| Escalation recall | {recall:.0%} |\n"
           f"| Answer keyword hit rate | {kw_rate:.0%} ({kw_hits}/{kw_total}) |\n"
           f"| Latency p50 / p95 | {p50:.0f} ms / {p95:.0f} ms |\n")
detail = "| Question | Expected | Escalated | Keyword | Result | Reason |\n|---|---|---|---|---|---|\n" + "".join(
    f"| {q} | {'escalate' if e else 'answer'} | {g} | {'-' if k is None else ('yes' if k else 'no')} | "
    f"{'PASS' if ok else 'FAIL'} | {r.replace('|', '/')[:80]} |\n" for q, e, g, k, ok, r, _ in rows)

with open(os.path.join(HERE, "report.md"), "w", encoding="utf-8") as f:
    f.write(f"# TicketMind RAG evaluation\n\nModel: `{main.llm.model_name}`, "
            f"embeddings: all-MiniLM-L6-v2, k=4, max distance {main.MAX_DISTANCE}\n\n{summary}\n## Cases\n\n{detail}")
print("\n" + summary)
