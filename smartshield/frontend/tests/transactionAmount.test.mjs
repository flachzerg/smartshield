import assert from "node:assert/strict";
import test from "node:test";
import { parseTransactionAmount } from "../src/lib/transactionAmount.ts";

test("representable amounts retain their exact decimal value in a JSON transaction", () => {
  for (const [input, wire] of [
    ["5000", "5000"],
    ["0.01", "0.01"],
    ["10.10", "10.1"],
    [".10", "0.1"],
    ["30e-3", "0.03"],
    ["00010.1000", "10.1"],
    ["9007199254740992", "9007199254740992"],
  ]) {
    assert.equal(JSON.stringify(parseTransactionAmount(input)), wire, input);
  }
});

test("ambiguous JSON numbers, fractional cents and unrepresentable ledger amounts are rejected", () => {
  for (const input of [
    "9007199254740993",
    "0.010000000000000000001",
    "100000000000000.01",
    "92233720368547758.08",
    "1e99999999",
    "1e-99999999",
    "0.001",
    "0",
    "-1",
    "NaN",
    "0x10",
    ".",
    "",
  ]) {
    assert.equal(parseTransactionAmount(input), null, input);
  }
});
