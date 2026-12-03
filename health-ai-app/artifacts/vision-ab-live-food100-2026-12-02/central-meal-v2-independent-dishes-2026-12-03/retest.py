"""Reuse the isolated three-call runner with the new prompt and prior live evidence."""

import argparse
from hashlib import sha256
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parent
RUN = "direct-central-meal-20261203-v2-independent-dishes"
EXPECTED_PROMPT = "065f7f3537604fbd7efa04560ab655e4597397c4c28576d4ee53bbe25fd36ed4"
PRIOR_RUNNER = "c51e30b4b17a45cc202f8ead02942862c3c8a3cd954c9a7f1d49f8dbfdee69d3"
PRIOR_PLAN = "6843fa2184cdbaef0d7d94ce343301ea8457b5cb40fc82e837d9cc7938fc398a"
PRIOR_JOURNAL = "6206cbf8b8fa69828c27e9fc0a371ca7c782a78ff44dc4ccbb0df9957626c886"


def checked(path, expected):
    raw = path.read_bytes()
    if sha256(raw).hexdigest() != expected:
        raise ValueError(f"prior evidence changed: {path.name}")
    return raw


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("plan", "live"))
    parser.add_argument("--reference", type=Path, required=True)
    parser.add_argument("--prior", type=Path, required=True)
    parser.add_argument("--prior-journal", type=Path)
    parser.add_argument("--secret-file", type=Path)
    parser.add_argument("--state-dir", type=Path)
    args = parser.parse_args()

    prior_runner = args.prior / "retest.py"
    checked(prior_runner, PRIOR_RUNNER)
    spec = spec_from_file_location("prior_focused_retest", prior_runner)
    runner = module_from_spec(spec)
    spec.loader.exec_module(runner)
    runner.ROOT = ROOT
    runner.RUN = RUN
    runner.PROMPT = EXPECTED_PROMPT
    plan, entries, archived = runner.prepare(args.reference)
    require = archived["require"]

    previous = json.loads(checked(args.prior / "plan.json", PRIOR_PLAN))
    prior_journal = args.prior_journal or args.prior / "evidence/journal.jsonl"
    events = [
        json.loads(line) for line in checked(prior_journal, PRIOR_JOURNAL).splitlines()
    ]
    require(events[0]["planSha256"] == PRIOR_PLAN, "prior journal is for another plan")
    actual = [event for event in events if event["event"] == "attempt"]
    require(
        len(actual) == len(entries) == previous["maxCalls"] == 3,
        "prior call count mismatch",
    )
    for key in (
        "endpoint",
        "model",
        "maxTokens",
        "thinking",
        "stream",
        "responseFormat",
        "deadlineSeconds",
    ):
        require(plan[key] == previous[key], f"changed request setting: {key}")
    for (meta, _), locked, sent in zip(
        entries, previous["requests"], actual, strict=True
    ):
        for key in (
            "caseId",
            "jpegSha256",
            "width",
            "height",
            "wireWithoutSystemSha256",
        ):
            require(
                meta[key] == locked[key] == sent[key],
                f"{meta['caseId']} prior {key} mismatch",
            )
        require(
            sent["promptSha256"] == locked["promptSha256"] != meta["promptSha256"],
            "prior prompt mismatch",
        )
        meta["priorOperation"] = sent["operation"]
        meta["priorPromptSha256"] = sent["promptSha256"]

    plan.update(
        runnerSha256=sha256(Path(__file__).read_bytes()).hexdigest(),
        priorFocusedRunnerSha256=PRIOR_RUNNER,
        priorFocusedPlanSha256=PRIOR_PLAN,
        priorFocusedJournalSha256=PRIOR_JOURNAL,
    )
    if args.action == "plan":
        print(json.dumps(plan, indent=2))
        return
    if not (args.secret_file and args.state_dir):
        parser.error("live requires the isolated key and state directory")
    runner.live(plan, entries, archived, args)


if __name__ == "__main__":
    main()
