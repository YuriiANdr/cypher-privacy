// Solana Pay transfer requests (https://docs.solanapay.com/spec) verified over plain JSON-RPC.
// The buyer's wallet adds a one-time `reference` key to the transaction; we find the payment by
// that key alone, so no account, email or wallet address of the buyer is ever needed.
import { randomBytes } from 'node:crypto';
import { base58 } from './base58.js';

export const SOLANA_ASSETS = {
  mainnet: { SOL: { decimals: 9 }, USDC: { decimals: 6, mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' } },
  devnet: { SOL: { decimals: 9 }, USDC: { decimals: 6, mint: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU' } },
};
export const SOLANA_RPC = { mainnet: 'https://api.mainnet-beta.solana.com', devnet: 'https://api.devnet.solana.com' };

export function newReference() {
  return base58(randomBytes(32));
}

export function solanaPayUrl({ recipient, amount, reference, mint, label, message }) {
  // Spec wants percent-encoding (%20), not the form-style '+' URLSearchParams would emit.
  const q = Object.entries({ amount, 'spl-token': mint, reference, label, message })
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  return `solana:${recipient}?${q}`;
}

async function rpc(url, method, params, fetchFn) {
  const res = await fetchFn(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`Solana RPC ${method}: HTTP ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`Solana RPC ${method}: ${body.error.message}`);
  return body.result;
}

// How much `recipient` received in this transaction, in base units.
export function receivedInTx(tx, { recipient, mint }) {
  if (!tx?.meta || tx.meta.err) return 0n;
  if (!mint) {
    const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === 'string' ? k : k.pubkey));
    const i = keys.indexOf(recipient);
    return i < 0 ? 0n : BigInt(tx.meta.postBalances[i]) - BigInt(tx.meta.preBalances[i]);
  }
  // SPL: sum over every token account of `recipient` for this mint (post - pre).
  const sum = (list) => (list || [])
    .filter((b) => b.owner === recipient && b.mint === mint)
    .reduce((acc, b) => acc + BigInt(b.uiTokenAmount.amount), 0n);
  return sum(tx.meta.postTokenBalances) - sum(tx.meta.preTokenBalances);
}

export async function checkSolana(order, { rpcUrl, fetch: fetchFn = globalThis.fetch } = {}) {
  const url = rpcUrl || SOLANA_RPC[order.network];
  const sigs = await rpc(url, 'getSignaturesForAddress', [order.reference, { limit: 10, commitment: 'confirmed' }], fetchFn);
  let best = { status: 'pending', received: 0n };
  for (const s of sigs.filter((x) => x.err === null)) {
    const tx = await rpc(url, 'getTransaction', [s.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }], fetchFn);
    const received = receivedInTx(tx, order);
    if (received >= BigInt(order.units)) return { status: 'paid', tx: s.signature, received };
    if (received > best.received) best = { status: 'underpaid', tx: s.signature, received };
  }
  return best;
}
