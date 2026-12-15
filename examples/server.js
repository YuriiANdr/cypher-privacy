// Minimal demo shop: pick a coin, get a payment link, the page polls until the chain confirms it.
// Runs on Solana devnet and TON testnet by default. Usage:
//   MERCHANT_SOLANA=<devnet address> MERCHANT_TON=<testnet address> node examples/server.js
// Zcash also needs your Zallet wallet: MERCHANT_ZCASH=<unified address> ZALLET_RPC_URL=http://127.0.0.1:28232 ZALLET_RPC_AUTH=user:pass
import { createServer } from 'node:http';
import { createOrder, checkPayment } from '../src/index.js';

const PORT = Number(process.env.PORT || 8030);
const WALLETS = {
  solana: { recipient: process.env.MERCHANT_SOLANA, network: process.env.SOLANA_NETWORK || 'devnet' },
  ton: { recipient: process.env.MERCHANT_TON, network: process.env.TON_NETWORK || 'testnet' },
  zcash: { recipient: process.env.MERCHANT_ZCASH, network: process.env.ZCASH_NETWORK || 'testnet' },
};
const CHECK_OPTIONS = { zcash: { rpcUrl: process.env.ZALLET_RPC_URL, rpcAuth: process.env.ZALLET_RPC_AUTH } };
const orders = new Map(); // Limitation: in-memory demo store, a real shop keeps orders in its own database

const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>cypher-checkout demo</title>
<style>body{font:16px system-ui;max-width:560px;margin:40px auto;padding:0 16px;background:#0f0f0f;color:#fafaf7}
select,input,button{font:inherit;padding:8px;margin:4px 0;border-radius:6px;border:1px solid #444;background:#1b1b1b;color:inherit}
button{background:#d9f779;color:#0f0f0f;border:0;cursor:pointer}code{word-break:break-all;color:#d9f779}a{color:#d9f779}</style>
<h1>Private checkout demo</h1>
<p>No account, no email. Pay from any wallet; this page only watches the chain.</p>
<form id="f"><select name="pair"><option value="solana:SOL">SOL (Solana devnet)</option><option value="solana:USDC">USDC (Solana devnet)</option><option value="ton:TON">TON (testnet)</option><option value="zcash:ZEC">ZEC shielded (testnet)</option></select>
<input name="amount" value="0.01" size="8"> <button>Create order</button></form>
<div id="out"></div>
<script>
const out = document.getElementById('out');
document.getElementById('f').onsubmit = async (e) => {
  e.preventDefault();
  const [chain, asset] = e.target.pair.value.split(':');
  const r = await fetch('/order', { method: 'POST', body: JSON.stringify({ chain, asset, amount: e.target.amount.value }) });
  const o = await r.json();
  if (!r.ok) { out.textContent = o.error; return; }
  out.innerHTML = '<p>Order <b>' + o.id + '</b>: pay <b>' + o.amount + ' ' + o.asset + '</b></p>' +
    '<p><a href="' + o.paymentUrl + '">Open in wallet</a></p><p><code>' + o.paymentUrl + '</code></p><p id="st">Waiting for payment...</p>';
  const timer = setInterval(async () => {
    const s = await (await fetch('/status/' + o.id)).json();
    document.getElementById('st').textContent = 'Status: ' + s.status + (s.tx ? ' (tx ' + s.tx + ')' : '');
    if (s.status === 'paid') clearInterval(timer);
  }, 5000);
};
</script></html>`;

const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };

createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (req.method === 'POST' && req.url === '/order') {
      let raw = ''; for await (const c of req) { raw += c; if (raw.length > 1e4) throw new Error('Body too large'); }
      const { chain, asset, amount } = JSON.parse(raw);
      const w = WALLETS[chain];
      if (!w?.recipient) return json(res, 400, { error: `Set MERCHANT_${String(chain).toUpperCase()} to accept ${asset}` });
      const order = createOrder({ chain, asset, amount, ...w, label: 'Demo shop' });
      orders.set(order.id, order);
      return json(res, 200, order);
    }
    const m = req.url.match(/^\/status\/([0-9a-f]{16})$/);
    if (req.method === 'GET' && m) {
      const order = orders.get(m[1]);
      if (!order) return json(res, 404, { error: 'Unknown order' });
      const r = await checkPayment(order, CHECK_OPTIONS[order.chain]);
      return json(res, 200, { status: r.status, tx: r.tx, received: r.received.toString() });
    }
    json(res, 404, { error: 'Not found' });
  } catch (e) {
    json(res, 400, { error: e.message });
  }
}).listen(PORT, () => console.log(`Demo on http://localhost:${PORT}`));
