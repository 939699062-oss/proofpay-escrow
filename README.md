# ProofPay Escrow — AI-Reviewed Milestone Escrow

A complete GenLayer **Projects**-type application: an Intelligent Contract
that escrows real (test) GEN for freelance/agent work on Studionet, reviews
deliverables against written acceptance criteria with validator consensus,
and pays out partial releases automatically — plus a static frontend that
reads the live escrow record from chain.

## Why this exists

Freelance and agent work breaks on acceptance: *did the deliverable meet
the criteria, and how much should be released?* A plain smart contract
cannot read the deliverable or judge quality. ProofPay turns GenLayer
validators into the acceptance reviewer: the client locks GEN into
weighted milestones, the worker submits deliverable URLs, validators fetch
them and an LLM scores them against the criteria, and consensus fixes a
release percent. Partial work releases partial payment — no binary
all-or-nothing, no trusted middleman.

## Architecture

```
frontend/index.html          static UI, reads jobs via genlayer-js (esm.sh)
contracts/
  proofpay-studionet.py      the Intelligent Contract (pinned runner)
deploy-studionet.mjs         schema / deploy / live escrow case (genlayer-js)
tests/                       direct-mode tests (stub genlayer, mocked web+LLM)
submission/SUBMISSION.md     paste-ready Portal Project-form packet
```

### Lifecycle (role-guarded state machines)

```
Job:       funded ──first submission──▶ in_progress ──all settled──▶ completed
             └──cancel (client, zero settled)──▶ cancelled (full refund)

Milestone: pending ──submit (worker)──▶ submitted ──review──▶ reviewed
              │                                               │  │
              └──approve (client, 100%)──▶ settled            │  └──appeal (party, once)
                                          accept (party) ─────┘        │
                                                              settled ◀─ final_review
```

### Advanced features (vs. a single-question checker)

- **Real payable escrow**: `create_job` reads `gl.message.value` — a job
  can never exist unfunded; settlement emits native GEN transfers
  (`emit_transfer`) split between worker and client, dust swept.
- **Weighted milestones**: up to 5 per job, weights sum to exactly 100,
  each with its own acceptance criteria.
- **AI acceptance review**: up to 3 deliverable URLs fetched and judged
  only against the milestone criteria; structured `score` +
  `release_percent` (partial release), reasoning, key evidence.
- **Appeal round**: either party appeals once with new evidence; the
  final review sees the first review and settles immediately.
- **Fast paths**: client approve-at-100% without AI; cancel with full
  refund only while zero milestones have settled (a fast-approved
  milestone moves the job to in_progress, so cancellation can never
  refund escrow already paid out or draw on other jobs' deposits).
- **Reputation ledger**: milestones settled / total earned / average
  score (worker), jobs funded / total paid (client), credited once.
- **Consensus**: `gl.eq_principle.prompt_comparative` — score and
  release_percent must land in the same 25-point bands across validators;
  out-of-range numbers raise `UserError` and are never stored.

## Contract API

| Method | Type | Description |
|---|---|---|
| `create_job(title, worker, milestones)` | write, payable | Fund escrow; milestones = `weight\|title\|criteria` lines |
| `submit_deliverable(milestone_id, urls, note)` | write | Worker-only, ≤3 URLs |
| `review_milestone(milestone_id)` | write | AI review (web + LLM consensus) |
| `accept_review(milestone_id)` | write | Party accepts → settle + pay |
| `appeal_review(milestone_id, grounds, urls)` | write | Party-only, once |
| `final_review(milestone_id)` | write | Appeal review → settle + pay |
| `approve_milestone(milestone_id)` | write | Client fast-path, 100% |
| `cancel_job(job_id)` | write | Client refund, zero settled milestones only |
| `get_job` / `get_milestone` / `list_jobs` / `get_job_count` | view | Escrow records |
| `get_reputation(address)` / `get_stats()` | view | Trust ledger / totals |

## Run it

```bash
python3 tests/test_proofpay_direct.py   # 11 direct-mode tests
node deploy-studionet.mjs all           # schema + deploy + live escrow case
# frontend: serve frontend/ statically (contract address baked in)
```

Deployment evidence (address, tx hashes, live job) is recorded in
`deploy-result-studionet.json` and summarized in `submission/SUBMISSION.md`.
Only test GEN on Studionet (chain 61999); no real funds anywhere.
