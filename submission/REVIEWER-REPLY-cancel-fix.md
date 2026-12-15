# Portal 回复 — ProofPay 取消退款漏洞修复（用户自己粘贴提交）

## 英文版（粘贴到「你做了哪些更改？」框，1000 字以内）

Fixed and redeployed - thank you.

Root cause: fast-approving a pending milestone paid it, but the job stayed "funded", so cancel_job refunded the full escrow on top of the payout.

Fix: (1) any settlement moves the job "funded" -> "in_progress"; (2) cancel_job requires zero settled milestones (settled_count, paid_worker, refunded all zero) and refunds only the job's own unsettled remainder, so a refund can never exceed its own escrow or draw on other jobs' deposits.

New contract (Studionet): 0xDaCEAff280d52b4cF3e414BaBD83aDDb477F5a7D
https://explorer-studio.genlayer.com/address/0xDaCEAff280d52b4cF3e414BaBD83aDDb477F5a7D
GitHub: https://github.com/939699062-oss/proofpay-escrow

Verified: regression test added (12/12), and live: two funded jobs, fast-approved job A's 60% milestone pre-submission, cancel_job(A) rejected on-chain moving no money, job B untouched/still cancellable in full, job A completed with total out exactly its escrow (cancel-fix-check.json in repo).
## 中文版（自己看，不用粘贴）

感谢指出，已修复并重新部署。

根源：快速批准一个 pending 里程碑会结算付款，但 job 状态仍是 funded，于是 cancel_job 又退全额托管，等于在已付款之上再退一遍。

修复（双重防护）：(1) 任何里程碑结算都会把 job 从 funded 变为 in_progress；(2) cancel_job 明确要求零个已结算里程碑（settled_count、paid_worker、refunded 全为零），且只退该 job 自己的未结算余额。取消退款因此永远不会超过该 job 自己的托管，也不会动到其他 job 的存款。

新合约（Studionet 61999）：0xDaCEAff280d52b4cF3e414BaBD83aDDb477F5a7D
GitHub：https://github.com/939699062-oss/proofpay-escrow

验证：新增回归测试 test_cancel_after_fast_approve_cannot_drain_other_jobs（共 12/12 通过）。链上实测：建两个 funded job，提交前快速批准 job A 的 60% 里程碑（job 变 in_progress，settled_count=1），随后 cancel_job(A) 被链上拒绝（tx 0xcaa1d33c5e1967edac5d04fb8f39b18f356b05df0d83d77c9e2f332d6faddc8f），没动任何钱；job B 保持 funded 未受影响、仍可全额取消；job A 随后正常完成，总支出恰好等于自己的托管。证据在仓库 cancel-fix-check.json 和 verify-cancel-fix.mjs。提交里的部署/合约链接也请换成上面的新地址。

## 用户点击清单
1. Portal 编辑提交页：「你做了哪些更改？」框粘贴上面英文版。
2. 把提交里的合约/部署链接换成新地址 0xDaCEAff280d52b4cF3e414BaBD83aDDb477F5a7D（Explorer + Studio 链接同上）。
3. 保存/重新提交。

Note: this redeploy also normalizes all party addresses to lowercase (sender, worker, reputation keys and queries), so mixed-case/lowercase spellings share one reputation ledger. Regression test added.
