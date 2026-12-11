"""Benchmark real local API responses and check the published SmartShield demonstration scenario."""

import argparse
import json
from math import ceil
from statistics import median
from time import perf_counter
from urllib.parse import quote, urlsplit
from urllib.request import ProxyHandler, Request, build_opener


TEMPLATE = [
    {"direction": direction, "amount": 5000, "time": moment, "counterpartyId": f"SIM-{i}"}
    for i, (direction, moment) in enumerate((("IN", "03:10:00"), ("OUT", "03:10:57"),
                                            ("IN", "03:11:00"), ("OUT", "03:12:00")))
]


def summary(values: list[float]) -> dict[str, float]:
    """Report median, nearest-rank p95 and maximum elapsed milliseconds."""
    return {"medianMs": round(median(values), 2), "p95Ms": round(sorted(values)[ceil(.95 * len(values))-1], 2),
            "maxMs": round(max(values), 2)}


def measure(base: str, samples: int) -> dict:
    """Issue repeated warmed HTTP requests, check cohort scope, and verify read-only scenario execution."""
    if urlsplit(base).hostname not in {"127.0.0.1", "localhost", "::1"} or samples < 1:
        raise ValueError("Use a loopback URL with at least one measured sample")
    client = build_opener(ProxyHandler({}))

    def fetch(route: str, payload: dict | None = None) -> tuple[dict, float]:
        """Time the full HTTP body transfer, then decode the response for verification."""
        content = json.dumps(payload).encode() if payload is not None else None
        req = Request(base.rstrip("/") + "/api/v1" + route, data=content, headers={"Content-Type": "application/json"})
        started = perf_counter()
        with client.open(req, timeout=20) as response:
            raw = response.read()
        elapsed = (perf_counter() - started) * 1000
        return json.loads(raw), elapsed

    cases, _ = fetch("/cases")
    account = quote(cases["caseSandbox"])
    before, _ = fetch("/accounts/" + account)
    scenario = {"zhdh": cases["caseSandbox"], "transactions": TEMPLATE}
    routes = {"roi": ("/dashboard/roi", None), "queue": ("/accounts?page=1&page_size=20", None),
              "caseA": ("/accounts/" + cases["caseA"], None), "caseB": ("/accounts/" + cases["caseB"], None),
              "sandbox": ("/sandbox/simulate", scenario)}
    timings: dict[str, dict[str, float]] = {}
    results: dict[str, dict] = {}
    for name, (path, payload) in routes.items():
        fetch(path, payload)
        durations, core = [], []
        for _ in range(samples):
            record, ms = fetch(path, payload)
            durations.append(ms)
            if name == "sandbox":
                core.append(record["computeMs"])
        timings[name] = summary(durations)
        results[name] = record
        if core:
            timings["core"] = summary(core)
    after, _ = fetch("/accounts/" + account)
    if before != after or results["roi"]["sampleSize"] != 360 or results["queue"]["total"] != 5160:
        raise ValueError("Holdout, review universe or scenario isolation mismatch")
    simulated = results["sandbox"]
    if len(simulated["detail"]["transactions"]) != len(before["transactions"]) + len(TEMPLATE):
        raise ValueError("The scenario changed the number of historical rows")
    return {"samplesEach": samples, "cases": cases, "timings": timings, "baseScore": simulated["oldScore"],
            "simulatedScore": simulated["newScore"], "baseRows": len(before["transactions"]),
            "simulatedRows": len(simulated["detail"]["transactions"])}


def main() -> None:
    """Run the acceptance benchmark on a previously started local service."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8017")
    parser.add_argument("--samples", type=int, default=20)
    args = parser.parse_args()
    print(json.dumps(measure(args.base_url, args.samples), indent=2))


if __name__ == "__main__":
    main()
