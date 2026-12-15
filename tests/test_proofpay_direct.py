"""Direct-mode tests for contracts/proofpay-studionet.py.

Runs the real contract in plain Python against the stub genlayer module
(web fetch + LLM mocked, GEN transfers recorded). Covers: payable
funding, milestone weight validation, role enforcement, AI review with
partial release + exact payout split, appeal flow, client fast-approve,
cancel/refund, dust sweep, reputation, consensus band disagreement,
and out-of-range review rejection.

Run: python3 tests/test_proofpay_direct.py
"""

import importlib.util
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE / "stubs"))

spec = importlib.util.spec_from_file_location(
    "proofpay", ROOT / "contracts" / "proofpay-studionet.py"
)
pp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pp)

import genlayer as gl  # noqa: E402

CLIENT = "0x98D18249C80B2b928C8961C44d315E1470acbeE1"
WORKER = "0x1111111111111111111111111111111111111111"
STRANGER = "0x2222222222222222222222222222222222222222"
ESCROW = 1_000_000  # wei-like units for exact arithmetic checks
MILESTONES = (
    "60|Research brief|Page must state ETH is Ethereum native token\n"
    "40|Source pack|Page must cite two independent sources"
)
URLS = "https://en.wikipedia.org/wiki/Ethereum\nhttps://ethereum.org/en/what-is-ethereum/"

PASSED, FAILED = [], []
FIELDS = (
    "job_title", "job_client", "job_worker", "job_escrow", "job_status",
    "job_milestones", "job_paid_worker", "job_refunded", "job_settled_count",
    "ms_job", "ms_title", "ms_criteria", "ms_weight", "ms_status",
    "ms_deliverables", "ms_worker_note", "ms_score", "ms_release_percent",
    "ms_reasoning", "ms_key_evidence", "ms_appeal_grounds",
    "ms_appeal_evidence", "ms_appealed_by", "ms_rounds",
    "ms_worker_amount", "ms_client_refund",
    "rep_milestones_settled", "rep_total_earned", "rep_score_sum",
    "rep_jobs_funded", "rep_total_paid",
)


def check(name, fn):
    try:
        fn()
    except Exception as exc:
        FAILED.append((name, repr(exc)))
        print(f"FAIL {name}: {exc!r}")
    else:
        PASSED.append(name)
        print(f"PASS {name}")


def fresh():
    gl.nondet.web.render_result = "Ether (ETH) is the native cryptocurrency."
    gl.nondet.web.calls.clear()
    gl.nondet.prompt_results.clear()
    gl.nondet.prompt_calls.clear()
    gl.transfers.clear()
    gl.message.sender_address = CLIENT
    gl.message.value = ESCROW
    c = pp.ProofPay()
    for f in FIELDS:
        setattr(c, f, pp.gl.storage.TreeMap())
    return c


def expect_raises(fn, fragment=""):
    try:
        fn()
    except Exception as exc:
        if fragment and fragment not in str(exc):
            raise AssertionError(f"error {exc!r} lacks {fragment!r}")
        return
    raise AssertionError("expected exception")


def review(score=90, release=100):
    return {"score": score, "release_percent": release,
            "reasoning": "Criteria met.", "key_evidence": "Native token is ETH."}


def make_job(c):
    jid = c.create_job("ETH research", WORKER, MILESTONES)
    gl.message.value = 0
    return jid


def test_create_and_views():
    c = fresh()
    assert make_job(c) == 0 and c.get_job_count() == 1
    job = c.get_job(0)
    assert job["status"] == "funded" and job["escrow_wei"] == ESCROW
    assert job["milestone_ids"] == "0,1"
    assert c.get_milestone(0)["weight_percent"] == 60
    assert c.list_jobs() == {"0": "funded"}
    assert c.get_stats()["total_escrow_locked_wei"] == ESCROW
    assert c.get_reputation(CLIENT)["jobs_funded"] == 1


def test_create_validation():
    c = fresh()
    gl.message.value = 0
    expect_raises(lambda: c.create_job("t", WORKER, MILESTONES), "fund")
    gl.message.value = ESCROW
    expect_raises(lambda: c.create_job("", WORKER, MILESTONES), "title")
    expect_raises(lambda: c.create_job("t", CLIENT, MILESTONES), "differ")
    expect_raises(lambda: c.create_job("t", WORKER, "50|A|crit"), "sum")
    expect_raises(lambda: c.create_job("t", WORKER, "bad line"), "weight|title")
    six = "\n".join(["10|M|crit"] * 5 + ["50|M|crit"])
    expect_raises(lambda: c.create_job("t", WORKER, six), "1-5")
    assert c.get_job_count() == 0


def test_submit_role_enforcement():
    c = fresh(); make_job(c)
    expect_raises(lambda: c.submit_deliverable(0, URLS, "done"), "worker")
    gl.message.sender_address = WORKER
    expect_raises(lambda: c.submit_deliverable(0, "", "done"), "deliverable")
    expect_raises(lambda: c.submit_deliverable(0, "ftp://a.b", "x"), "http")
    assert c.submit_deliverable(0, URLS, "done") == "submitted"
    assert c.get_job(0)["status"] == "in_progress"
    expect_raises(lambda: c.submit_deliverable(0, URLS, "again"), "awaiting")


def test_review_partial_release_exact_split():
    c = fresh(); make_job(c)
    gl.message.sender_address = WORKER
    c.submit_deliverable(0, URLS, "done")
    gl.nondet.prompt_results = [review(80, 75), review(85, 80)]
    assert c.review_milestone(0) == 75  # leader value, same band
    assert len(gl.nondet.web.calls) == 4  # 2 URLs x leader+validator
    gl.message.sender_address = STRANGER
    expect_raises(lambda: c.accept_review(0), "party")
    gl.message.sender_address = CLIENT
    assert c.accept_review(0) == "settled"
    ms = c.get_milestone(0)
    # share = 600_000; worker 75% = 450_000; refund 150_000
    assert ms["worker_amount_wei"] == 450_000
    assert ms["client_refund_wei"] == 150_000
    assert (WORKER, 450_000) in gl.transfers
    assert (CLIENT.lower(), 150_000) in gl.transfers
    rep = c.get_reputation(WORKER)
    assert rep["milestones_settled"] == 1 and rep["avg_score"] == 80
    assert rep["total_earned_wei"] == 450_000
    expect_raises(lambda: c.accept_review(0), "reviewed")


def test_appeal_flow_settles_final():
    c = fresh(); make_job(c)
    gl.message.sender_address = WORKER
    c.submit_deliverable(0, URLS, "done")
    gl.nondet.prompt_results = [review(30, 30), review(35, 25)]
    c.review_milestone(0)
    gl.message.sender_address = STRANGER
    expect_raises(lambda: c.appeal_review(0, "unfair", ""), "party")
    gl.message.sender_address = WORKER
    assert c.appeal_review(0, "Second source added.", URLS) == "appealed"
    gl.nondet.prompt_results = [review(95, 100), review(90, 100)]
    assert c.final_review(0) == 100
    ms = c.get_milestone(0)
    assert ms["status"] == "settled" and ms["rounds"] == 2
    assert ms["worker_amount_wei"] == 600_000 and ms["client_refund_wei"] == 0


def test_fast_approve_and_completion_dust_sweep():
    c = fresh()
    gl.message.value = 999_999  # odd escrow -> division dust
    c.create_job("t", WORKER, MILESTONES)
    gl.message.value = 0
    gl.message.sender_address = WORKER
    expect_raises(lambda: c.approve_milestone(0), "client")
    gl.message.sender_address = CLIENT
    assert c.approve_milestone(0) == "settled"
    assert c.approve_milestone(1) == "settled"
    job = c.get_job(0)
    assert job["status"] == "completed"
    assert job["paid_worker_wei"] + job["refunded_wei"] == 999_999
    assert c.get_stats()["completed_jobs"] == 1


def test_cancel_refund_before_submission_only():
    c = fresh(); make_job(c)
    gl.message.sender_address = WORKER
    expect_raises(lambda: c.cancel_job(0), "client")
    gl.message.sender_address = CLIENT
    assert c.cancel_job(0) == "cancelled"
    assert (CLIENT.lower(), ESCROW) in gl.transfers
    assert c.get_job(0)["refunded_wei"] == ESCROW
    # after submission, cancel is closed
    c2 = fresh(); make_job(c2)
    gl.message.sender_address = WORKER
    c2.submit_deliverable(0, URLS, "done")
    gl.message.sender_address = CLIENT
    expect_raises(lambda: c2.cancel_job(0), "cancelled")


def test_cancel_after_fast_approve_cannot_drain_other_jobs():
    # Reviewer regression (zoefunds): fast-approve one milestone of a
    # funded multi-milestone job before any submission, then cancel
    # while the job still said "funded" used to refund the FULL escrow
    # on top of the worker payout, drawing the excess from other
    # jobs' deposits. Cancellation must now be rejected.
    c = fresh(); make_job(c)                      # job 0, milestones 0,1
    gl.message.value = ESCROW
    c.create_job("other job", WORKER, MILESTONES)  # job 1, milestones 2,3
    gl.message.value = 0
    # Client fast-approves milestone 0 (60%) before any submission.
    assert c.approve_milestone(0) == "settled"
    assert (WORKER, 600_000) in gl.transfers
    job = c.get_job(0)
    assert job["status"] == "in_progress"  # no longer untouched/funded
    assert job["settled_count"] == 1 and job["paid_worker_wei"] == 600_000
    # Cancel must fail and move no money at all.
    transfers_before = list(gl.transfers)
    expect_raises(lambda: c.cancel_job(0), "cancelled")
    assert gl.transfers == transfers_before
    job = c.get_job(0)
    assert job["status"] == "in_progress" and job["refunded_wei"] == 0
    # The other job's deposit is untouched and still cancellable in full.
    assert c.get_job(1)["status"] == "funded"
    assert c.cancel_job(1) == "cancelled"
    assert (CLIENT.lower(), ESCROW) in gl.transfers
    # Job 0 still settles its remaining milestone normally; total out
    # of job 0 equals exactly its own escrow, never more.
    assert c.approve_milestone(1) == "settled"
    job = c.get_job(0)
    assert job["status"] == "completed"
    assert job["paid_worker_wei"] + job["refunded_wei"] == ESCROW


def test_consensus_band_disagreement_rejected():
    c = fresh(); make_job(c)
    gl.message.sender_address = WORKER
    c.submit_deliverable(0, URLS, "done")
    gl.nondet.prompt_results = [review(90, 100), review(90, 30)]
    expect_raises(lambda: c.review_milestone(0), "band")
    assert c.get_milestone(0)["status"] == "submitted"
    gl.nondet.prompt_results = [review(101, 100)] * 2
    expect_raises(lambda: c.review_milestone(0), "consensus failed")
    gl.nondet.prompt_results = [review(90, 150)] * 2
    expect_raises(lambda: c.review_milestone(0), "consensus failed")
    assert c.get_milestone(0)["status"] == "submitted"


def test_unknown_ids_guarded():
    c = fresh()
    expect_raises(lambda: c.get_job(7), "does not exist")
    expect_raises(lambda: c.get_milestone(7), "does not exist")
    expect_raises(lambda: c.review_milestone(7), "does not exist")
    expect_raises(lambda: c.cancel_job(7), "does not exist")


def test_full_job_two_milestones_reputation():
    c = fresh(); make_job(c)
    for mid, score in ((0, 90), (1, 70)):
        gl.message.sender_address = WORKER
        c.submit_deliverable(mid, URLS, "done")
        gl.nondet.prompt_results = [review(score, 100)] * 2
        c.review_milestone(mid)
        gl.message.sender_address = CLIENT
        c.accept_review(mid)
    job = c.get_job(0)
    assert job["status"] == "completed" and job["paid_worker_wei"] == ESCROW
    rep = c.get_reputation(WORKER)
    assert rep["milestones_settled"] == 2 and rep["avg_score"] == 80
    assert c.get_reputation(CLIENT)["total_paid_wei"] == ESCROW



def test_mixed_case_worker_reputation_not_split():
    c = fresh()
    mixed = "0xAbCdEf0123456789AbCdEf0123456789AbCdEf01"
    c.create_job("t", mixed, MILESTONES); gl.message.value = 0
    assert c.get_job(0)["worker"] == mixed.lower()
    gl.message.sender_address = CLIENT
    c.approve_milestone(0)
    for spelling in (mixed, mixed.lower()):
        rep = c.get_reputation(spelling)
        assert rep["milestones_settled"] == 1, (spelling, rep)
    assert c.get_reputation(CLIENT.lower())["jobs_funded"] == 1


if __name__ == "__main__":
    for name, fn in sorted(globals().items()):
        if name.startswith("test_"):
            check(name, fn)
    print(f"\n{len(PASSED)} passed, {len(FAILED)} failed")
    sys.exit(1 if FAILED else 0)
