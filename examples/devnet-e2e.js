// End-to-end proof on Solana devnet with zero dependencies:
// fresh buyer wallet -> faucet airdrop -> pay a checkout order (with its reference) -> checkPayment() says "paid".
// Usage: node examples/devnet-e2e.js
import { generateKeyPairSync, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createOrder, checkPayment } from '../src/index.js';
import { base58, base58decode } from '../src/base58.js';

const RPC = process.env.SOLANA_RPC || 'https://api.devnet.solana.com';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function rpc(method, params) {
  const res = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const body = await res.json();
  if (body.error) throw new Error(`${method}: ${body.error.message}`);
  return body.result;
}

function keypair() {
  const { privateKey } = generateKeyPairSync('ed25519');
  return fromPrivate(privateKey);
}
function fromPrivate(privateKey) {
  return { privateKey, pubkey: Buffer.from(createPublicKey(privateKey).export({ format: 'jwk' }).x, 'base64url') };
}
// The test buyer wallet is kept in a local, git-ignored file so it can be funded once and reused.
function buyerWallet(file = new URL('../.devnet-buyer.key', import.meta.url)) {
  if (existsSync(file)) return fromPrivate(createPrivateKey({ key: readFileSync(file), format: 'der', type: 'pkcs8' }));
  const kp = keypair();
  writeFileSync(file, kp.privateKey.export({ format: 'der', type: 'pkcs8' }), { mode: 0o600 });
  return kp;
}

// Legacy transaction: one System Program transfer, with the order reference as a read-only account.
function transferTx(payer, to, reference, lamports, blockhash) {
  const data = Buffer.alloc(12);
  data.writeUInt32LE(2, 0); // SystemInstruction::Transfer
  data.writeBigUInt64LE(lamports, 4);
  const message = Buffer.concat([
    Buffer.from([1, 0, 2]), // 1 signer, 0 read-only signers, 2 read-only non-signers (reference, system program)
    Buffer.from([4]), payer.pubkey, to, reference, Buffer.alloc(32), // system program = 32 zero bytes
    base58decode(blockhash),
    Buffer.from([1, 3, 3, 0, 1, 2, 12]), data, // 1 ix: program #3, accounts [0,1,2], 12 bytes of data
  ]);
  return Buffer.concat([Buffer.from([1]), sign(null, message, payer.privateKey), message]).toString('base64');
}

const buyer = buyerWallet();
const merchant = keypair(); // the shop's receiving wallet; only its public address is used
const order = createOrder({ chain: 'solana', network: 'devnet', asset: 'SOL', amount: '0.01',
  recipient: base58(merchant.pubkey), label: 'Demo shop' });
console.log('Order:', order.id, order.paymentUrl);

const needed = BigInt(order.units) + 10_000n; // payment + fee
let balance = BigInt((await rpc('getBalance', [base58(buyer.pubkey), { commitment: 'confirmed' }])).value);
if (balance < needed) {
  try {
    console.log('Requesting a devnet airdrop for the buyer wallet...');
    await rpc('requestAirdrop', [base58(buyer.pubkey), 50_000_000]);
    for (let i = 0; i < 30 && balance < needed; i++) {
      await sleep(1000);
      balance = BigInt((await rpc('getBalance', [base58(buyer.pubkey), { commitment: 'confirmed' }])).value);
    }
  } catch (e) {
    console.error(`${e.message}\nFund the test buyer wallet with free devnet SOL at https://faucet.solana.com\n  address: ${base58(buyer.pubkey)}\nthen run this script again.`);
    process.exit(2);
  }
}
console.log('Before payment:', (await checkPayment(order, { rpcUrl: RPC })).status);
const { value: { blockhash } } = await rpc('getLatestBlockhash', [{ commitment: 'confirmed' }]);
const sig = await rpc('sendTransaction', [transferTx(buyer, merchant.pubkey, base58decode(order.reference), BigInt(order.units), blockhash), { encoding: 'base64' }]);
console.log('Buyer paid, tx:', sig);

for (let i = 0; i < 30; i++) {
  const r = await checkPayment(order, { rpcUrl: RPC });
  if (r.status === 'paid') { console.log('After payment:', r.status, 'received', r.received, 'lamports in', r.tx); process.exit(0); }
  await sleep(2000);
}
console.error('Payment not detected in time'); process.exit(1);
