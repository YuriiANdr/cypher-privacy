// Native TON payments matched by a one-time text comment, verified via the public toncenter API.
import { randomBytes } from 'node:crypto';

export const TON_API = { mainnet: 'https://toncenter.com/api/v2', testnet: 'https://testnet.toncenter.com/api/v2' };

export function newComment() {
  return randomBytes(8).toString('hex');
}

// ton:// deep link understood by Tonkeeper, Telegram Wallet, MyTonWallet and others.
export function tonTransferUrl({ recipient, units, comment }) {
  return `ton://transfer/${recipient}?amount=${units}&text=${encodeURIComponent(comment)}`;
}

// How much this transaction paid for the order, in nanotons (0n if it is not our payment).
export function receivedInTonTx(tx, order) {
  const m = tx?.in_msg;
  if (!m?.source || m.message !== order.comment) return 0n;
  if (tx.utime < order.createdAt - 300) return 0n; // older than the order: not ours
  // A bounce or refund back to the sender means the funds did not stay with the recipient.
  if ((tx.out_msgs || []).some((o) => o.destination === m.source)) return 0n;
  return BigInt(m.value);
}

export async function checkTon(order, { apiUrl, apiKey, fetch: fetchFn = globalThis.fetch } = {}) {
  const base = apiUrl || TON_API[order.network];
  const q = new URLSearchParams({ address: order.recipient, limit: '50', archival: 'true' });
  const res = await fetchFn(`${base}/getTransactions?${q}`, { headers: apiKey ? { 'X-API-Key': apiKey } : {} });
  if (!res.ok) throw new Error(`toncenter: HTTP ${res.status}`);
  const body = await res.json();
  if (!body.ok) throw new Error(`toncenter: ${body.error}`);
  // Limitation: scans the latest 50 transactions only; page with lt/hash if the wallet is busier than that between checks.
  let best = { status: 'pending', received: 0n };
  for (const tx of body.result) {
    const received = receivedInTonTx(tx, order);
    const hash = tx.transaction_id.hash;
    if (received >= BigInt(order.units)) return { status: 'paid', tx: hash, received };
    if (received > best.received) best = { status: 'underpaid', tx: hash, received };
  }
  return best;
}
