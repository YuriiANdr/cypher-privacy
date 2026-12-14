// Decimal string <-> integer base units, exact (no floats anywhere near money).

export function toUnits(amount, decimals) {
  const s = String(amount).trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(`Invalid amount: ${amount}`);
  const [int, frac = ''] = s.split('.');
  if (frac.length > decimals) throw new Error(`Amount ${s} has more than ${decimals} decimals`);
  const units = BigInt(int + frac.padEnd(decimals, '0'));
  if (units <= 0n) throw new Error('Amount must be greater than zero');
  return units;
}

export function fromUnits(units, decimals) {
  const s = BigInt(units).toString().padStart(decimals + 1, '0');
  const int = s.slice(0, s.length - decimals);
  const frac = s.slice(s.length - decimals).replace(/0+$/, '');
  return frac ? `${int}.${frac}` : int;
}
