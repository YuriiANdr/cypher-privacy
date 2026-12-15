// Shielded Zcash payments, matched by a one-time memo and verified through the merchant's own
// Zallet wallet (JSON-RPC). The wallet can be watch-only: import the account's viewing key with
// `z_importviewingkey`, and no spending key ever has to sit on the checkout server.
//
// Memos only exist on shielded outputs, so a payment can only match if it was sent shielded
// (Sapling or Orchard). Transparent payments are never counted.
import { randomBytes } from 'node:crypto';

const SHIELDED_POOLS = new Set(['sapling', 'orchard', 'ironwood']);

export function newMemo() {
  return `cypher:${randomBytes(8).toString('hex')}`;
}

// ZIP-321 payment request, understood by Zashi, Ywallet, Zingo and other wallets.
export function zip321Url({ recipient, amount, memo, label, message }) {
  const params = [`amount=${amount}`, `memo=${Buffer.from(memo).toString('base64url')}`];
  if (label) params.push(`label=${encodeURIComponent(label)}`);
  if (message) params.push(`message=${encodeURIComponent(message)}`);
  return `zcash:${recipient}?${params.join('&')}`;
}

// How much this wallet transaction paid for the order, in zatoshis.
export function receivedInZcashTx(tx, order) {
  if (tx.expired_unmined) return 0n;
  return tx.outputs
    .filter((o) => SHIELDED_POOLS.has(o.pool) && !o.is_change && o.to_account && o.memo === order.memo)
    .reduce((sum, o) => sum + BigInt(o.value), 0n);
}

export async function checkZcash(order, { rpcUrl, rpcAuth, account, startHeight, minConfirmations = 1, fetch: fetchFn = globalThis.fetch } = {}) {
  if (!rpcUrl) throw new Error('Zcash needs rpcUrl pointing at your Zallet wallet');
  const headers = { 'content-type': 'application/json' };
  if (rpcAuth) headers.authorization = `Basic ${Buffer.from(rpcAuth).toString('base64')}`;
  const call = async (method, params) => {
    const res = await fetchFn(rpcUrl, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    if (!res.ok) throw new Error(`Zallet ${method}: HTTP ${res.status}`);
    const body = await res.json();
    if (body.error) throw new Error(`Zallet ${method}: ${body.error.message}`);
    return body.result;
  };

  // Limitation: scans from startHeight (or the account birthday) on every check. Store the height
  // at order creation and pass it as startHeight once the wallet has a long history.
  const txs = await call('z_listtransactions', [account ?? null, startHeight ?? null, null, null, null]);
  // Confirmations are counted against the wallet's own view of the chain tip.
  const tip = minConfirmations > 0 ? (await call('getwalletstatus', [])).wallet_tip?.height : undefined;

  let underpaid = null;
  let confirming = null;
  for (const tx of txs) {
    const received = receivedInZcashTx(tx, order);
    if (received === 0n) continue;
    const confirmations = tx.mined_height == null || tip == null ? 0 : tip - tx.mined_height + 1;
    if (confirmations < minConfirmations) {
      confirming ??= { status: 'confirming', tx: tx.txid, received };
    } else if (received >= BigInt(order.units)) {
      return { status: 'paid', tx: tx.txid, received };
    } else if (!underpaid || received > underpaid.received) {
      underpaid = { status: 'underpaid', tx: tx.txid, received };
    }
  }
  return confirming ?? underpaid ?? { status: 'pending', received: 0n };
}
