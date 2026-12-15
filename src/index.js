// Private crypto checkout: create an order, show the payment link, poll until it is paid.
// Funds go straight to the merchant's own wallet. Nothing about the buyer is collected.
import { randomBytes } from 'node:crypto';
import { toUnits, fromUnits } from './amount.js';
import { SOLANA_ASSETS, newReference, solanaPayUrl, checkSolana } from './solana.js';
import { newComment, tonTransferUrl, checkTon } from './ton.js';
import { newMemo, zip321Url, checkZcash } from './zcash.js';

export { toUnits, fromUnits };

const TON_DECIMALS = 9;
const ZEC_DECIMALS = 8;

/**
 * @param {{chain:'solana'|'ton'|'zcash', asset:'SOL'|'USDC'|'TON'|'ZEC', amount:string, recipient:string,
 *          network?:'mainnet'|'devnet'|'testnet', label?:string, message?:string}} p
 * @returns a plain JSON-serialisable order; store it however you like.
 */
export function createOrder({ chain, asset, amount, recipient, network = 'mainnet', label, message }) {
  if (!recipient) throw new Error('recipient is required');
  const base = { id: randomBytes(8).toString('hex'), chain, asset, network, recipient, createdAt: Math.floor(Date.now() / 1000) };

  if (chain === 'solana') {
    const spec = SOLANA_ASSETS[network]?.[asset];
    if (!spec) throw new Error(`Unsupported Solana asset ${asset} on ${network}`);
    const units = toUnits(amount, spec.decimals);
    const reference = newReference();
    const normalized = fromUnits(units, spec.decimals);
    return { ...base, amount: normalized, units: units.toString(), mint: spec.mint, reference,
      paymentUrl: solanaPayUrl({ recipient, amount: normalized, reference, mint: spec.mint, label, message }) };
  }

  if (chain === 'ton') {
    if (asset !== 'TON') throw new Error('Only native TON is supported on chain "ton"');
    if (!['mainnet', 'testnet'].includes(network)) throw new Error(`Unknown TON network ${network}`);
    const units = toUnits(amount, TON_DECIMALS);
    const comment = newComment();
    return { ...base, amount: fromUnits(units, TON_DECIMALS), units: units.toString(), comment,
      paymentUrl: tonTransferUrl({ recipient, units, comment }) };
  }

  if (chain === 'zcash') {
    if (asset !== 'ZEC') throw new Error('Only ZEC is supported on chain "zcash"');
    if (!/^(u|utest|zs|ztestsapling)1/.test(recipient)) throw new Error('Zcash recipient must be a shielded (unified or Sapling) address');
    const units = toUnits(amount, ZEC_DECIMALS);
    const memo = newMemo();
    const normalized = fromUnits(units, ZEC_DECIMALS);
    return { ...base, amount: normalized, units: units.toString(), memo,
      paymentUrl: zip321Url({ recipient, amount: normalized, memo, label, message }) };
  }

  throw new Error(`Unsupported chain ${chain}`);
}

/** @returns {Promise<{status:'pending'|'confirming'|'underpaid'|'paid', tx?:string, received:bigint}>} */
export function checkPayment(order, opts = {}) {
  if (order.chain === 'solana') return checkSolana(order, opts);
  if (order.chain === 'ton') return checkTon(order, opts);
  if (order.chain === 'zcash') return checkZcash(order, opts);
  throw new Error(`Unsupported chain ${order.chain}`);
}
