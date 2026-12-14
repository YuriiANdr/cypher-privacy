# cypher-checkout

Private, non-custodial crypto checkout for Node.js. Zero dependencies.

- **No buyer data.** No accounts, emails or wallet addresses are collected. A payment is matched by a one-time key, not by who paid.
- **Non-custodial.** Funds go straight from the buyer's wallet to the merchant's wallet. No intermediary, no API keys, no sign-up.
- **Chains:** Solana (SOL, USDC via [Solana Pay](https://docs.solanapay.com/spec)) and TON (native TON with a one-time comment). Zcash shielded payments are next on the roadmap.
- **Exact amounts.** Money is handled as integer base units (`BigInt`), never floats.

Built and used by the team behind [Cypher eSIM](https://cypheresim.com), a no-KYC eSIM store paid only in crypto.

## Install

```bash
npm install cypher-checkout   # or copy src/ — it has no dependencies
```

## Usage

```js
import { createOrder, checkPayment } from 'cypher-checkout';

// 1. Create an order. It is plain JSON: store it in your own database.
const order = createOrder({
  chain: 'solana', asset: 'USDC', amount: '19.99',
  recipient: '<your Solana wallet address>',
  label: 'My shop',
});

// 2. Show order.paymentUrl to the buyer (as a link or a QR code).
//    Solana: solana:<recipient>?amount=19.99&spl-token=...&reference=...
//    TON:    ton://transfer/<recipient>?amount=<nanotons>&text=<comment>

// 3. Poll until it is paid.
const result = await checkPayment(order);
// { status: 'pending' | 'underpaid' | 'paid', tx?: string, received: bigint }
```

TON works the same way with `{ chain: 'ton', asset: 'TON', ... }`. Use `network: 'devnet'` (Solana) or `network: 'testnet'` (TON) for testing.

### How matching works

| Chain  | One-time key | Verified by |
|--------|--------------|-------------|
| Solana | random 32-byte `reference` public key added to the transfer (Solana Pay spec) | `getSignaturesForAddress(reference)` + balance change of the recipient in that transaction |
| TON    | random 16-hex-char text comment | recipient's incoming messages via toncenter, comment + amount + time; bounced transfers are ignored |

Only the merchant's public address and public RPC endpoints are used. Pass your own `rpcUrl` (Solana) or `apiUrl`/`apiKey` (TON) for production traffic.

## Demo

```bash
MERCHANT_SOLANA=<devnet address> MERCHANT_TON=<testnet address> npm run demo
# open http://localhost:8030
```

`node examples/devnet-e2e.js` runs a full payment on Solana devnet: it creates an order, pays it from a local test wallet with the reference attached, and waits for `checkPayment()` to return `paid`. Fund the test wallet once at https://faucet.solana.com (the script prints its address).

## Tests

```bash
npm test
```

Tests run offline against real mainnet transactions saved in `test/fixtures/`.

## Roadmap

- Zcash shielded (z-address) payments with viewing-key verification
- USDT on TON (jettons)
- Hosted payment page component and QR rendering

## License

MIT
