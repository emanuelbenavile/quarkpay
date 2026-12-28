#!/usr/bin/env python3
"""Breaks the contract on purpose, one check at a time, in temporary copies.

Every broken version must make at least one test fail. If the tests still pass,
they were not really testing that check.
"""
import os
import re
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = Path("contracts/channel/src/lib.rs")

# (what is broken, exact text, replacement)
BREAKS = [
    ("open: buyer does not sign", "\n        terms.buyer.require_auth();", ""),
    ("open: accepts a zero price", "terms.price_per_block <= 0", "terms.price_per_block < 0"),
    ("open: accepts zero blocks", "terms.max_blocks == 0 || ", ""),
    ("open: no limit on blocks", " || terms.max_blocks > MAX_BLOCKS", ""),
    ("open: accepts a past deadline", "terms.deadline <= now || ", ""),
    ("open: no limit on the deadline", " || terms.deadline - now > MAX_DURATION", ""),
    ("open: id ignores the terms", "sha256(&terms.clone().to_xdr(&env))", "sha256(&Bytes::new(&env))"),
    ("open: accepts the same terms twice", "env.storage().persistent().has(&key)", "false"),
    ("open: storage is not extended", "env.storage().persistent().extend_ttl(&key, life, life);", "let _ = life;"),
    ("claim: provider does not sign", "channel.terms.provider.require_auth();", ""),
    ("claim: ignores the deadline", "env.ledger().timestamp() >= channel.terms.deadline", "false"),
    ("claim: accepts one second late", "timestamp() >= channel.terms.deadline", "timestamp() > channel.terms.deadline"),
    ("claim: pays the same block again", "blocks <= channel.claimed_blocks", "blocks < channel.claimed_blocks"),
    ("claim: ignores the cap", "blocks > channel.terms.max_blocks", "false"),
    ("claim: ignores the key", "hash != channel.last_key", "false"),
    ("claim: does not save the key", "channel.last_key = key.clone();", ""),
    ("claim: does not save the count", "channel.claimed_blocks = blocks;", ""),
    ("claim: pays one block only", "price_per_block * new_blocks as i128", "price_per_block"),
    ("voucher: not tied to the channel", "message.append(&id.into());", "let _ = id;"),
    ("voucher: not tied to the count", "message.extend_from_array(&blocks.to_be_bytes());", "let _ = blocks;"),
    ("voucher: not tied to the contract", "message.append(&env.current_contract_address().to_xdr(&env));", ""),
    ("voucher: not tied to the network", "message.append(&env.ledger().network_id().into());", ""),
    ("recover: buyer does not sign", "channel.terms.buyer.require_auth();", ""),
    ("recover: allowed before the deadline", "env.ledger().timestamp() < channel.terms.deadline", "false"),
    ("recover: channel is not deleted", "\n            .remove(&DataKey::Channel(id.clone()));", ";"),
    ("recover: returns the whole deposit", "channel.terms.max_blocks - channel.claimed_blocks", "channel.terms.max_blocks"),
]
# The signature check spans several lines.
SIGNATURE = re.compile(r"env\.crypto\(\)\.ed25519_verify\(.*?\);", re.S)
WORKERS = 4


def cargo_test(folder):
    env = {k: v for k, v in os.environ.items() if k not in ("CHANNEL_WASM", "CARGO_TARGET_DIR")}
    return subprocess.run(
        ["cargo", "test", "--quiet", "--offline"], cwd=folder, env=env, capture_output=True, text=True
    )


def try_break(folder, source, name, broken):
    if broken == source:
        return name, "NOT APPLIED", ""
    (folder / SOURCE).write_text(broken)
    run = cargo_test(folder)
    failed = sorted(set(re.findall(r"^    test::(\w+)$", run.stdout, re.M)))
    if run.returncode == 0:
        return name, "MISSED", "no test failed"
    if not failed:
        return name, "DID NOT RUN", run.stderr.strip()[-300:]
    return name, "caught", failed[0] + (f" (+{len(failed) - 1})" if len(failed) > 1 else "")


def main():
    if cargo_test(ROOT).returncode:
        sys.exit("The tests must pass on the real contract first. Run scripts/check.sh")
    source = (ROOT / SOURCE).read_text()
    jobs = [("claim: ignores the voucher signature", SIGNATURE.sub("let _ = &signature;", source, count=1))]
    for name, old, new in BREAKS:
        if source.count(old) != 1:
            sys.exit(f"'{name}' must match exactly one place in {SOURCE}, found {source.count(old)}")
        jobs.append((name, source.replace(old, new)))

    with tempfile.TemporaryDirectory() as tmp:
        folders = []
        for i in range(WORKERS):
            folder = Path(tmp) / str(i)
            shutil.copytree(ROOT / "contracts", folder / "contracts")
            for f in ("Cargo.toml", "Cargo.lock"):
                shutil.copy(ROOT / f, folder / f)
            # Reuse the compiled dependencies. On macOS -c makes an instant copy.
            (folder / "target").mkdir()
            clone = ["-cR"] if sys.platform == "darwin" else ["-R", "--reflink=auto"]
            subprocess.run(["cp", *clone, str(ROOT / "target/debug"), str(folder / "target/debug")], check=True)
            folders.append(folder)

        def lane(i):
            return [try_break(folders[i], source, *job) for job in jobs[i::WORKERS]]

        with ThreadPoolExecutor(WORKERS) as pool:
            results = [r for lane_results in pool.map(lane, range(WORKERS)) for r in lane_results]

    for name, status, detail in sorted(results):
        print(f"{status:<12} {name:<40} {detail}")
    bad = [r for r in results if r[1] != "caught"]
    print(f"\n{len(results) - len(bad)} of {len(results)} broken versions caught")
    sys.exit(bool(bad))


if __name__ == "__main__":
    main()
