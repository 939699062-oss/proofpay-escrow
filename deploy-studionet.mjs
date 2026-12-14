/* Deploy + live-check ProofPay Escrow on GenLayer Studionet (61999).
 * Usage: node deploy-studionet.mjs [schema|deploy|check|all]
 * Client key read from ~/.arguedotfun/.privkey, never printed.
 * Worker is an ephemeral test wallet generated per run (key kept in
 * /tmp only, never printed/committed). Only test GEN.
 * Results -> deploy-result-studionet.json (no secrets).
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { createClient, createAccount, generatePrivateKey } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import { ExecutionResult } from "genlayer-js/types";

const CLIENT_ADDRESS = "0x98D18249C80B2b928C8961C44d315E1470acbeE1";
const CONTRACT_PATH = new URL("./contracts/proofpay-studionet.py", import.meta.url);
const RESULT_PATH = new URL("./deploy-result-studionet.json", import.meta.url);
const WORKER_KEY_PATH = "/tmp/proofpay-worker.privkey";
const ESCROW_WEI = 50_000_000_000_000_000n; // 0.05 test GEN

const JOB = {
  title: "ETH research brief",
  milestones:
    "60|Native-token brief|The deliverable page must clearly state that " +
    "ETH (ether) is the native cryptocurrency/token of the Ethereum " +
    "blockchain, used to pay transaction fees.\n" +
    "40|Source pack|The deliverable must come from an authoritative " +
    "source about Ethereum (official site or encyclopedia) and " +
    "describe what Ethereum is.",
  deliverables:
    "https://en.wikipedia.org/wiki/Ethereum\n" +
    "https://ethereum.org/en/what-is-ethereum/",
  note: "Brief and sources delivered; both pages cover ETH as native token.",
};

function loadClientAccount() {
  const raw = readFileSync(`${homedir()}/.arguedotfun/.privkey`, "utf8").trim();
  const account = createAccount(raw.startsWith("0x") ? raw : `0x${raw}`);
  if (account.address.toLowerCase() !== CLIENT_ADDRESS.toLowerCase())
    throw new Error("private key does not match expected wallet");
  return account;
}
function loadWorkerAccount() {
  if (!existsSync(WORKER_KEY_PATH)) {
    writeFileSync(WORKER_KEY_PATH, generatePrivateKey(), { mode: 0o600 });
  }
  return createAccount(readFileSync(WORKER_KEY_PATH, "utf8").trim());
}
const loadResult = () =>
  existsSync(RESULT_PATH)
    ? JSON.parse(readFileSync(RESULT_PATH, "utf8"))
    : { network: "studionet", chain_id: 61999, client: CLIENT_ADDRESS };
const saveResult = (r) =>
  writeFileSync(RESULT_PATH,
    JSON.stringify(r, (k, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n");
const feesFor = (e) => ({
  distribution: e.distribution,
  ...(e.messageAllocations ? { messageAllocations: e.messageAllocations } : {}),
  feeValue: e.feeValue,
});
const jsonSafe = (o) =>
  JSON.parse(JSON.stringify(o, (k, v) => (typeof v === "bigint" ? v.toString() : v)));

async function waitFinal(client, hash, label) {
  console.log(`[${label}] waiting for finalization of ${hash} ...`);
  const receipt = await client.waitForFinalization({ hash, interval: 10000, retries: 180 });
  const ok = receipt.txExecutionResultName === ExecutionResult.FINISHED_WITH_RETURN;
  console.log(`[${label}] execution: ${receipt.txExecutionResultName} (success=${ok})`);
  return { receipt, ok };
}

async function write(client, account, address, functionName, args, opts = {}) {
  const estimate = opts.nondet || opts.value
    ? await client.estimateTransactionFees({
        leaderTimeunitsAllocation: 300n,
        validatorTimeunitsAllocation: 500n,
      })
    : await client.estimateTransactionFeesForWrite({
        account, address, functionName, args,
      });
  const hash = await client.writeContract({
    account, address, functionName, args, fees: feesFor(estimate),
    ...(opts.value ? { value: opts.value } : {}),
  });
  console.log(`[${functionName}] tx:`, hash);
  const { receipt, ok } = await waitFinal(client, hash, functionName);
  if (!ok) {
    console.log(JSON.stringify(receipt, null, 2).slice(0, 4000));
    throw new Error(`${functionName} did not execute successfully`);
  }
  return hash;
}

async function main() {
  const step = process.argv[2] || "all";
  const clientAccount = loadClientAccount();
  const workerAccount = loadWorkerAccount();
  console.log("client:", clientAccount.address);
  console.log("worker (ephemeral test wallet):", workerAccount.address);
  const client = createClient({ chain: studionet, account: clientAccount });
  const workerClient = createClient({ chain: studionet, account: workerAccount });
  const result = loadResult();
  result.worker = workerAccount.address;
  const code = readFileSync(CONTRACT_PATH);

  if (step === "schema" || step === "all") {
    const schema = await client.getContractSchemaForCode(code);
    console.log("[schema] OK:", JSON.stringify(schema).slice(0, 2000));
    result.schema_checked_at = new Date().toISOString();
    saveResult(result);
  }

  if (step === "deploy" || step === "all") {
    const estimate = await client.estimateTransactionFees({
      leaderTimeunitsAllocation: 100n,
      validatorTimeunitsAllocation: 200n,
    });
    const hash = await client.deployContract({
      account: clientAccount, code, args: [], fees: feesFor(estimate),
    });
    console.log("[deploy] tx:", hash);
    result.deploy_tx_hash = hash;
    saveResult(result);
    const { receipt, ok } = await waitFinal(client, hash, "deploy");
    const address = receipt?.data?.contract_address || receipt?.contract_address || null;
    console.log("[deploy] contract:", address);
    result.contract_address = address;
    result.deploy_success = ok;
    saveResult(result);
    if (!ok || !address) throw new Error("deployment failed");
  }

  if (step === "check" || step === "all") {
    const address = result.contract_address;
    if (!address) throw new Error("deploy first");

    // Fund ephemeral worker for tx fees (studio faucet, else client transfer).
    const workerBalBefore = await client.getBalance({ address: workerAccount.address });
    console.log("[check] worker balance before (wei):", workerBalBefore.toString());
    if (workerBalBefore < 10_000_000_000_000_000n) {
      try {
        await workerClient.fundAccount({ account: workerAccount, amount: 100000000000000000n });
        console.log("[check] worker funded via fundAccount");
      } catch (e) {
        console.log("[check] fundAccount failed, client transfers:", e?.message);
        const h = await client.sendTransaction({
          account: clientAccount, to: workerAccount.address,
          value: 100_000_000_000_000_000n,
        });
        await client.waitForTransactionReceipt({ hash: h });
        console.log("[check] worker funded via transfer", h);
      }
    }
    result.worker_balance_before_wei = (await client.getBalance({ address: workerAccount.address })).toString();

    const jobCount = Number(await client.readContract({
      address, functionName: "get_job_count", args: [],
    }));
    console.log("[check] new job id:", jobCount);
    result.create_job_tx_hash = await write(client, clientAccount, address,
      "create_job", [JOB.title, workerAccount.address, JOB.milestones],
      { value: ESCROW_WEI });
    saveResult(result);
    const job = await client.readContract({
      address, functionName: "get_job", args: [jobCount],
    });
    console.log("[check] job:", JSON.stringify(jsonSafe(job), null, 2));
    const msIds = String(job.milestone_ids).split(",").map(Number);

    result.tx_hashes = {};
    for (const mid of msIds) {
      result.tx_hashes[`submit_${mid}`] = await write(
        workerClient, workerAccount, address,
        "submit_deliverable", [BigInt(mid), JOB.deliverables, JOB.note]);
      saveResult(result);
      result.tx_hashes[`review_${mid}`] = await write(
        client, clientAccount, address,
        "review_milestone", [BigInt(mid)], { nondet: true });
      saveResult(result);
      const ms = await client.readContract({
        address, functionName: "get_milestone", args: [mid],
      });
      console.log(`[check] milestone ${mid} review:`, JSON.stringify(jsonSafe(ms), null, 2));
      result.tx_hashes[`accept_${mid}`] = await write(
        client, clientAccount, address, "accept_review", [BigInt(mid)]);
      saveResult(result);
    }

    const finalJob = await client.readContract({
      address, functionName: "get_job", args: [jobCount],
    });
    const milestones = [];
    for (const mid of msIds) {
      milestones.push(jsonSafe(await client.readContract({
        address, functionName: "get_milestone", args: [mid],
      })));
    }
    const workerRep = await client.readContract({
      address, functionName: "get_reputation", args: [workerAccount.address],
    });
    const clientRep = await client.readContract({
      address, functionName: "get_reputation", args: [CLIENT_ADDRESS],
    });
    const stats = await client.readContract({
      address, functionName: "get_stats", args: [],
    });
    result.worker_balance_after_wei = (await client.getBalance({ address: workerAccount.address })).toString();
    console.log("[check] final:", JSON.stringify(jsonSafe(
      { finalJob, milestones, workerRep, clientRep, stats }), null, 2));
    console.log("[check] worker balance after (wei):", result.worker_balance_after_wei);
    result.live_check = {
      job_id: jobCount, escrow_wei: ESCROW_WEI.toString(), ...JOB,
      job: jsonSafe(finalJob), milestones,
      worker_reputation: jsonSafe(workerRep),
      client_reputation: jsonSafe(clientRep),
      stats: jsonSafe(stats),
    };
    saveResult(result);
  }
  console.log("DONE. Result saved to deploy-result-studionet.json");
}

main().catch((err) => {
  console.error("ERROR:", err?.message || err);
  process.exit(1);
});
