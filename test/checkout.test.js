import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOrder, checkPayment, toUnits, fromUnits } from '../src/index.js';
import { base58, base58decode } from '../src/base58.js';
import { receivedInTx } from '../src/solana.js';
import { receivedInTonTx } from '../src/ton.js';
import { receivedInZcashTx } from '../src/zcash.js';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const solTx = fixture('solana-usdc-transfer.json'); // real mainnet tx: 99.977178 USDC to uSNft4...
const tonTxs = fixture('ton-transactions.json');
const zallet = fixture('zallet-transactions.json'); // Zallet z_listtransactions shape, illustrative values // real mainnet txs: 100 TON with comment 21b1845ff5d5f18e

test('amounts are exact', () => {
  assert.equal(toUnits('0.1', 9), 100000000n);
  assert.equal(toUnits('12', 6), 12000000n);
  assert.equal(fromUnits(99977178n, 6), '99.977178');
  assert.equal(fromUnits(5n, 9), '0.000000005');
  assert.equal(fromUnits(toUnits('1.50', 6), 6), '1.5');
  for (const bad of ['', '-1', '1e3', '0', '1.2345678', 'abc']) assert.throws(() => toUnits(bad, 6), bad);
});

test('base58 matches known vectors', () => {
  assert.equal(base58(new Uint8Array(32)), '1'.repeat(32));
  assert.equal(base58(Uint8Array.from([0, 0, 1])), '112');
  assert.equal(base58(Buffer.from('hello world')), 'StV1DL6CwTryKyV');
  assert.deepEqual(base58decode('112'), Uint8Array.from([0, 0, 1]));
  assert.equal(Buffer.from(base58decode('StV1DL6CwTryKyV')).toString(), 'hello world');
});

test('solana order builds a Solana Pay URL with a fresh reference', () => {
  const a = createOrder({ chain: 'solana', asset: 'USDC', amount: '10.5', recipient: 'uSNft4NT7cFmft4Dh1gpGejkzL6VtCopuJXxT1T8mVv' });
  const b = createOrder({ chain: 'solana', asset: 'USDC', amount: '10.5', recipient: 'uSNft4NT7cFmft4Dh1gpGejkzL6VtCopuJXxT1T8mVv' });
  assert.notEqual(a.reference, b.reference);
  assert.equal(a.units, '10500000');
  const u = new URL(a.paymentUrl);
  assert.equal(u.protocol, 'solana:');
  assert.equal(u.searchParams.get('amount'), '10.5');
  assert.equal(u.searchParams.get('spl-token'), 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
  assert.equal(u.searchParams.get('reference'), a.reference);
  const c = createOrder({ chain: 'solana', asset: 'SOL', amount: '1', recipient: 'r', label: 'My Shop' });
  assert.match(c.paymentUrl, /label=My%20Shop/);
});

test('solana: counts only what the recipient received', () => {
  const usdc = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  assert.equal(receivedInTx(solTx, { recipient: 'uSNft4NT7cFmft4Dh1gpGejkzL6VtCopuJXxT1T8mVv', mint: usdc }), 99977178n);
  assert.equal(receivedInTx(solTx, { recipient: 'DwdrYTtTWHfnfJBiN2RH6EgPbquDQLjZTfTwpykPEq1g', mint: usdc }) < 0n, true); // the sender
  assert.equal(receivedInTx(solTx, { recipient: 'uSNft4NT7cFmft4Dh1gpGejkzL6VtCopuJXxT1T8mVv', mint: 'So11111111111111111111111111111111111111112' }), 0n);
  assert.equal(receivedInTx({ ...solTx, meta: { ...solTx.meta, err: { InstructionError: [0, 'x'] } } }, { recipient: 'uSNft4NT7cFmft4Dh1gpGejkzL6VtCopuJXxT1T8mVv', mint: usdc }), 0n);
});

function fakeSolanaRpc(tx) {
  return async (_url, init) => {
    const { method } = JSON.parse(init.body);
    const result = method === 'getSignaturesForAddress'
      ? [{ signature: tx.transaction.signatures[0], err: null }]
      : tx;
    return { ok: true, json: async () => ({ result }) };
  };
}

test('solana: checkPayment reports paid, underpaid and pending', async () => {
  const order = { chain: 'solana', network: 'mainnet', recipient: 'uSNft4NT7cFmft4Dh1gpGejkzL6VtCopuJXxT1T8mVv', mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', reference: 'x' };
  assert.equal((await checkPayment({ ...order, units: '99977178' }, { fetch: fakeSolanaRpc(solTx) })).status, 'paid');
  assert.equal((await checkPayment({ ...order, units: '100000000' }, { fetch: fakeSolanaRpc(solTx) })).status, 'underpaid');
  const empty = async () => ({ ok: true, json: async () => ({ result: [] }) });
  assert.equal((await checkPayment({ ...order, units: '1' }, { fetch: empty })).status, 'pending');
});

test('ton order builds a ton:// link with a fresh comment', () => {
  const o = createOrder({ chain: 'ton', asset: 'TON', amount: '2.5', recipient: 'EQDVvQcgidOYLyPOsh4FDba0Rj-D6VZAhYw1eSlIp7BbO7mj' });
  assert.equal(o.units, '2500000000');
  assert.match(o.comment, /^[0-9a-f]{16}$/);
  assert.equal(o.paymentUrl, `ton://transfer/EQDVvQcgidOYLyPOsh4FDba0Rj-D6VZAhYw1eSlIp7BbO7mj?amount=2500000000&text=${o.comment}`);
});

test('ton: matches by comment, amount, time and ignores bounces', async () => {
  const tx = tonTxs.result[0];
  const order = { chain: 'ton', network: 'mainnet', recipient: 'EQDVvQcgidOYLyPOsh4FDba0Rj-D6VZAhYw1eSlIp7BbO7mj', comment: '21b1845ff5d5f18e', createdAt: tx.utime - 60 };
  assert.equal(receivedInTonTx(tx, order), 100000000000n);
  assert.equal(receivedInTonTx(tx, { ...order, comment: 'other' }), 0n);
  assert.equal(receivedInTonTx(tx, { ...order, createdAt: tx.utime + 3600 }), 0n);
  assert.equal(receivedInTonTx({ ...tx, out_msgs: [{ destination: tx.in_msg.source }] }, order), 0n);

  const fetchOk = async () => ({ ok: true, json: async () => tonTxs });
  assert.equal((await checkPayment({ ...order, units: '100000000000' }, { fetch: fetchOk })).status, 'paid');
  assert.equal((await checkPayment({ ...order, units: '100000000001' }, { fetch: fetchOk })).status, 'underpaid');
  assert.equal((await checkPayment({ ...order, comment: 'nope', units: '1' }, { fetch: fetchOk })).status, 'pending');
});

const UA = 'u1qwertyexampleunifiedaddress';

test('zcash order builds a ZIP-321 URL with a base64url memo', () => {
  const o = createOrder({ chain: 'zcash', asset: 'ZEC', amount: '1.5', recipient: UA, label: 'My Shop' });
  assert.equal(o.units, '150000000');
  assert.match(o.memo, /^cypher:[0-9a-f]{16}$/);
  const u = new URL(o.paymentUrl);
  assert.equal(u.protocol, 'zcash:');
  assert.equal(u.pathname, UA);
  assert.equal(u.searchParams.get('amount'), '1.5');
  assert.equal(Buffer.from(u.searchParams.get('memo'), 'base64url').toString(), o.memo);
  assert.match(o.paymentUrl, /label=My%20Shop/);
  assert.throws(() => createOrder({ chain: 'zcash', asset: 'ZEC', amount: '1', recipient: 't1transparentaddress' }));
});

test('zcash: counts only shielded, non-change outputs with our memo', () => {
  const tx = zallet.result[0];
  const order = { memo: 'cypher:0011223344556677' };
  assert.equal(receivedInZcashTx(tx, order), 150000000n);
  assert.equal(receivedInZcashTx(tx, { memo: 'cypher:ffffffffffffffff' }), 0n);
  assert.equal(receivedInZcashTx({ ...tx, expired_unmined: true }, order), 0n);
  const asTransparent = { ...tx, outputs: tx.outputs.map((o) => ({ ...o, pool: 'transparent' })) };
  assert.equal(receivedInZcashTx(asTransparent, order), 0n);
  const asChange = { ...tx, outputs: tx.outputs.map((o) => ({ ...o, is_change: true })) };
  assert.equal(receivedInZcashTx(asChange, order), 0n);
});

function fakeZallet(txs, tipHeight) {
  const calls = [];
  const fetch = async (_url, init) => {
    const { method, params } = JSON.parse(init.body);
    calls.push({ method, params, auth: init.headers.authorization });
    const result = method === 'z_listtransactions' ? txs : { wallet_tip: { height: tipHeight, blockhash: '00' }, locked: false };
    return { ok: true, json: async () => ({ result }) };
  };
  return { fetch, calls };
}

test('zcash: checkPayment walks pending, confirming, paid and underpaid', async () => {
  const tx = zallet.result[0];
  const order = { chain: 'zcash', memo: 'cypher:0011223344556677', units: '150000000' };
  const opts = (txs, tip) => ({ rpcUrl: 'http://127.0.0.1:28232', rpcAuth: 'user:pass', ...fakeZallet(txs, tip) });

  assert.equal((await checkPayment(order, opts([], 3500100))).status, 'pending');
  assert.equal((await checkPayment(order, opts([{ ...tx, mined_height: null }], 3500100))).status, 'confirming');
  assert.equal((await checkPayment(order, opts([tx], 3500100))).status, 'paid');
  assert.equal((await checkPayment(order, { ...opts([tx], 3500101), minConfirmations: 3 })).status, 'confirming');
  assert.equal((await checkPayment({ ...order, units: '150000001' }, opts([tx], 3500100))).status, 'underpaid');

  const z = fakeZallet([tx], 3500100);
  await checkPayment(order, { rpcUrl: 'http://x', rpcAuth: 'user:pass', fetch: z.fetch });
  assert.equal(z.calls[0].auth, `Basic ${Buffer.from('user:pass').toString('base64')}`);
  await assert.rejects(checkPayment(order, {}), /rpcUrl/);
});

test('rejects unsupported input', () => {
  assert.throws(() => createOrder({ chain: 'btc', asset: 'BTC', amount: '1', recipient: 'x' }));
  assert.throws(() => createOrder({ chain: 'ton', asset: 'USDT', amount: '1', recipient: 'x' }));
  assert.throws(() => createOrder({ chain: 'solana', asset: 'SOL', amount: '1' }));
});
