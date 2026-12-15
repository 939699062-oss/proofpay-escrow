/* Live regression check for the cancel-after-fast-approve fix.
 * Creates two funded jobs on the deployed contract, fast-approves one
 * milestone of job A before any submission, then attempts cancel_job:
 * it must fail and move no money. Job B must stay untouched (and
 * cancellable in full); job A then completes via its second milestone.
 * Client key read from ~/.arguedotfun/.privkey, never printed.
 * Only test GEN on Studionet. Results -> cancel-fix-check.json.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { createClient, createAccount, generatePrivateKey } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import { ExecutionResult } from "genlayer-js/types";

const CLIENT_ADDRESS = "0x98D18249C80B2b928C8961C44d315E1470acbeE1";
const RESULT_PATH = new URL("./deploy-result-studionet.json", import.meta.url);
const CHECK_PATH = new URL("./cancel-fix-check.json", import.meta.url);
const WORKER_KEY_PATH = "/tmp/proofpay-worker.privkey";
const ESCROW_WEI = 10_000_000_000_000_000n; // 0.01 test GEN per job
const MILESTONES =
  "60|First milestone|Deliverable must exist\n" +
  "40|Second milestone|Deliverable must exist";

const raw = readFileSync(`${homedir()}/.arguedotfun/.privkey`, "utf8").trim();
const account = createAccount(raw.startsWith("0x") ? raw : `0x${raw}`);
if (account.address.toLowerCase() !== CLIENT_ADDRESS.toLowerCase())
  throw new Error("private key does not match expected wallet");
if (!existsSync(WORKER_KEY_PATH))
  writeFileSync(WORKER_KEY_PATH, generatePrivateKey(), { mode: 0o600 });
const worker = createAccount(readFileSync(WORKER_KEY_PATH, "utf8").trim());

const client = createClient({ chain: studionet, account });
const deployed = JSON.parse(readFileSync(RESULT_PATH, "utf8"));
const address = deployed.contract_address;
if (!address) throw new Error("no contract_address in deploy result");
console.log("contract:", address);
console.log("worker (ephemeral test wallet):", worker.address);

const feesFor = (e) => ({
  distribution: e.distribution,
  ...(e.messageAllocations ? { messageAllocations: e.messageAllocations } : {}),
  feeValue: e.feeValue,
});
const jsonSafe = (o) =>
  JSON.parse(JSON.stringify(o, (k, v) => (typeof v === "bigint" ? v.toString() : v)));

async function write(functionName, args, opts = {}) {
  // Fee estimation simulates the call, so an expected-revert call
  // (cancel after settlement) throws there; fall back to a generic
  // estimate so the real transaction is still sent and rejected on-chain.
  let estimate;
  try {
    estimate = opts.value
      ? await client.estimateTransactionFees({
          leaderTimeunitsAllocation: 300n,
          validatorTimeunitsAllocation: 500n,
        })
      : await client.estimateTransactionFeesForWrite({
          account, address, functionName, args,
        });
  } catch (e) {
    if (!opts.expectFail) throw e;
    console.log(`[${functionName}] fee-estimate simulation reverted as expected`);
    estimate = await client.estimateTransactionFees({
      leaderTimeunitsAllocation: 100n,
      validatorTimeunitsAllocation: 200n,
    });
  }
  const hash = await client.writeContract({
    account, address, functionName, args, fees: feesFor(estimate),
    ...(opts.value ? { value: opts.value } : {}),
  });
  const receipt = await client.waitForFinalization({
    hash, interval: 10000, retries: 180,
  });
  const ok = receipt.txExecutionResultName === ExecutionResult.FINISHED_WITH_RETURN;
  console.log(`[${functionName}] tx ${hash} execution=${receipt.txExecutionResultName}`);
  return { hash, ok };
}
const read = (functionName, args) =>
  client.readContract({ address, functionName, args });

const check = { contract_address: address, escrow_per_job_wei: ESCROW_WEI.toString() };

const jobA = Number(await read("get_job_count", []));
let r = await write("create_job", ["Cancel-fix regression A", worker.address, MILESTONES],
  { value: ESCROW_WEI });
if (!r.ok) throw new Error("create_job A failed");
check.create_job_a_tx = r.hash;
r = await write("create_job", ["Cancel-fix regression B", worker.address, MILESTONES],
  { value: ESCROW_WEI });
if (!r.ok) throw new Error("create_job B failed");
check.create_job_b_tx = r.hash;
const jobB = jobA + 1;
const msA = String((await read("get_job", [jobA])).milestone_ids).split(",").map(Number);
check.job_a = jobA; check.job_b = jobB; check.milestones_a = msA;

// Fast-approve milestone 0 of job A before any submission (60% payout).
r = await write("approve_milestone", [BigInt(msA[0])]);
if (!r.ok) throw new Error("approve_milestone failed");
check.approve_tx = r.hash;
check.job_a_after_approve = jsonSafe(await read("get_job", [jobA]));
console.log("job A after fast-approve:", JSON.stringify(check.job_a_after_approve));

// The reviewer exploit: cancel must now be rejected, moving no money.
r = await write("cancel_job", [BigInt(jobA)], { expectFail: true });
check.cancel_attempt_tx = r.hash;
check.cancel_rejected = !r.ok;
check.job_a_after_cancel_attempt = jsonSafe(await read("get_job", [jobA]));
check.job_b_after_cancel_attempt = jsonSafe(await read("get_job", [jobB]));
console.log("cancel rejected:", check.cancel_rejected);
console.log("job A after cancel attempt:", JSON.stringify(check.job_a_after_cancel_attempt));
console.log("job B after cancel attempt:", JSON.stringify(check.job_b_after_cancel_attempt));

// Job B is untouched and still cancellable for its full escrow.
r = await write("cancel_job", [BigInt(jobB)]);
if (!r.ok) throw new Error("cancel_job B should succeed");
check.cancel_job_b_tx = r.hash;
check.job_b_final = jsonSafe(await read("get_job", [jobB]));

// Job A completes normally; total out == its own escrow exactly.
r = await write("approve_milestone", [BigInt(msA[1])]);
if (!r.ok) throw new Error("approve second milestone failed");
check.approve_second_tx = r.hash;
check.job_a_final = jsonSafe(await read("get_job", [jobA]));
console.log("job A final:", JSON.stringify(check.job_a_final));

const a = check.job_a_final;
const paid = BigInt(a.paid_worker_wei), refunded = BigInt(a.refunded_wei ?? 0);
check.assertions = {
  cancel_after_fast_approve_rejected: check.cancel_rejected === true,
  job_a_in_progress_after_approve: check.job_a_after_approve.status === "in_progress",
  job_a_settled_once_after_approve: Number(check.job_a_after_approve.settled_count) === 1,
  job_b_untouched_by_cancel_attempt:
    check.job_b_after_cancel_attempt.status === "funded" &&
    BigInt(check.job_b_after_cancel_attempt.refunded_wei ?? 0) === 0n,
  job_a_total_out_equals_escrow: paid + refunded === ESCROW_WEI,
  job_a_completed: a.status === "completed",
};
console.log("assertions:", JSON.stringify(check.assertions, null, 2));
writeFileSync(CHECK_PATH, JSON.stringify(check, null, 2) + "\n");
if (!Object.values(check.assertions).every(Boolean))
  throw new Error("cancel-fix live check assertions failed");
console.log("DONE. Cancel-fix live check passed; saved cancel-fix-check.json");
