# Portal submission packet — ProofPay Escrow (Projects type, 20–4,000 pts)

Built 2026-12-14. Deployed and live-checked on Studionet. **Not submitted**
— the user submits himself in Portal (OKX wallet login). Field limits
follow the 7-section Project form verified for PriceCheck/VerdictVault.

## Section 01 — Identity
- **Logo:** upload `submission/proofpay-logo.png` (1024×1024 PNG)
- **Project name:** `ProofPay Escrow`

## Section 02 — One-liner (limit 1000)
`ProofPay Escrow is AI-reviewed milestone escrow on GenLayer: a client locks GEN into weighted milestones with acceptance criteria, the worker submits deliverable URLs, validators fetch and score them by consensus, and partial work releases partial payment automatically in native GEN, with one appeal round and an on-chain reputation ledger.`

## Section 03 — Expected result (limit 180)
`Job #0 live on Studionet: 0.05 GEN escrow, 2 milestones AI-reviewed at score 100/100, release 100%, worker paid 0.05 GEN, job completed, reputation credited.`

## Section 04 — Demo video URL (YouTube/X HTTPS only)
- File ready: `submission/proofpay-demo.mp4` (48 s, 1280×720, 6 slides).
- Upload to YouTube (unlisted OK) or post on X, paste the link.

## Section 05 — How it works (steps)
1. **Title:** `Fund weighted milestones`
   **Description:** `The client calls payable create_job(title, worker, milestones) sending GEN as escrow; milestones are weight|title|criteria lines (1-5, weights sum to exactly 100). The escrow amount is gl.message.value, never a caller-supplied number, so a job can never exist unfunded.`
2. **Title:** `Worker delivers, validators review`
   **Description:** `Only the named worker submits up to 3 deliverable URLs per milestone. review_milestone makes validators fetch every deliverable and an LLM score it only against the acceptance criteria; consensus (Equivalence Principle, comparative) requires score and release_percent in the same 25-point bands.`
3. **Title:** `Partial release, appeal, reputation`
   **Description:** `Accepting a review settles the milestone: its escrow share splits by release_percent into native GEN transfers to worker and client (partial work, partial pay). Either party may appeal once with new evidence for a final review. Client fast-approve and pre-submission cancel/refund cover happy/abortive paths. Settlements credit a reputation ledger (earned, avg score, paid).`

## Section 06 — Verification outcome (limit 500) + deployment
`Deployed on Studionet (61999): 0x20CdFAe86494d4EE0D62fEb7DA28B6A460d9736d. Job #0 escrowed 0.05 GEN over 2 milestones (60/40); both AI-reviewed score 100, release 100%; worker balance rose by the 0.05 GEN payout; job completed. Direct-mode tests 10/10 passed.`
- **Deployment URL (environment: studio):** `https://explorer-studio.genlayer.com/address/0x20CdFAe86494d4EE0D62fEb7DA28B6A460d9736d`
- **Contract link (Studio import):**
  `https://studio.genlayer.com/?import-contract=0x20CdFAe86494d4EE0D62fEb7DA28B6A460d9736d`

## Section 07 — Project links
- **Website (required):** https://github.com/939699062-oss/proofpay-escrow.
- **GitHub:** same repo URL. X/Discord/Telegram optional.

## Evidence URLs (Intelligent Contracts type, if used instead)
1. Studio: `https://studio.genlayer.com/?import-contract=0x20CdFAe86494d4EE0D62fEb7DA28B6A460d9736d`
2. Explorer: `https://explorer-studio.genlayer.com/address/0x20CdFAe86494d4EE0D62fEb7DA28B6A460d9736d`
3. https://github.com/939699062-oss/proofpay-escrow

## Live evidence (Studionet, chain 61999, only test GEN)
| Item | Value |
|---|---|
| Contract | `0x20CdFAe86494d4EE0D62fEb7DA28B6A460d9736d` |
| Deploy tx | `0x419ecb59c38384f273040aa6aa8968a13f2414d59d6df23bbe64ae8d0c9462f2` |
| create_job tx (0.05 GEN escrow) | `0x8f570ad32b4e5eb50282757b88fb3d1db96cab67032caff510128714aab3b5fb` |
| submit/review/accept ms0 | `0x4bec86b3…` / `0x4d6f4984…` / `0xb7e3ac22…` |
| submit/review/accept ms1 | `0x72b6e1b5…` / `0x3cad08dd…` / `0xf984b711…` |
| Client | `0x98D18249C80B2b928C8961C44d315E1470acbeE1` |
| Worker (ephemeral test wallet) | `0xcAb08937CD3b8fb5D538c45CAc300c15c8D2bE51` |

Job #0 — "ETH research brief", milestones 60/40, deliverables Wikipedia +
ethereum.org. Reviews: **score 100 / release 100%** and **score 100 /
release 100%**; paid_worker 0.05 GEN, refunded 0, status `completed`;
worker reputation milestones_settled 2, avg_score 100, total_earned
0.05 GEN; worker wallet balance 0.09984 → 0.14969 GEN (payout landed,
minus tx fees). Full record: `../deploy-result-studionet.json`.

Note: an earlier v1 deployment (`0x3CD768e4…`) proved the review flow
with a 60% partial release but its EOA payouts used the GenVM message
path and stranded 0.05 test GEN; v2 fixes payouts via the EVM contract
interface (external message) and is the submitted contract. Record:
`../deploy-result-v1-payout-bug.json`.

## Why this should score above FactCheck (50) / PriceCheck (240)
Complete money-handling application, not a template checker: payable
escrow with real GEN custody, weighted multi-milestone jobs, role-guarded
state machines, AI acceptance review against per-milestone criteria,
partial-release split payouts, appeal round, fast-approve/cancel paths,
reputation ledger, frontend reading live chain data, 10 direct-mode
tests, demo video and logo. Suggested tags: escrow / freelance /
agent payments (pick closest available in the form).

## Files
`contracts/proofpay-studionet.py` · `frontend/index.html` ·
`deploy-studionet.mjs` · `deploy-result-studionet.json` ·
`tests/test_proofpay_direct.py` (10/10) · `README.md` ·
`submission/proofpay-logo.png` · `submission/proofpay-demo.mp4`

## Remaining user steps
1. Upload demo mp4 to YouTube/X for field 04 link.
2. Portal → Developer → Projects form → paste sections above, upload
   logo, check reCAPTCHA, submit.
