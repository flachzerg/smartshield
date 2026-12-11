const maxLedgerCents = 9223372036854775807n;

/** Read a decimal or scientific-notation amount as whole cents within the ledger's storage range. */
function exactCents(text: string): bigint | null {
  const parts = /^\+?(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(text);
  if (!parts) return null;
  const [, whole, fraction = "", exponent = "0"] = parts;
  if (!whole && !fraction) return null;
  const digits = (whole + fraction).replace(/^0+/, "");
  if (!digits) return 0n;
  const significant = digits.replace(/0+$/, "");
  const trailingZeros = digits.length - significant.length;
  const places = Number(exponent) + 2 - fraction.length + trailingZeros;
  if (!Number.isSafeInteger(places) || places < 0 || significant.length + places > 19) return null;
  const cents = BigInt(significant + "0".repeat(places));
  return cents <= maxLedgerCents ? cents : null;
}

/** Return the numeric JSON value only when its serialized cents exactly match the entered text. */
export function parseTransactionAmount(input: string): number | null {
  const text = input.trim();
  const cents = exactCents(text);
  if (cents === null || cents === 0n) return null;
  const amount = Number(text);
  return exactCents(JSON.stringify(amount)) === cents ? amount : null;
}
