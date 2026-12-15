# cypher-checkout

Private, non-custodial crypto checkout for Node.js. Zero dependencies.

- **No buyer data.** No accounts, emails or wallet addresses are collected. A payment is matched by a one-time key, not by who paid.
- **Non-custodial.** Funds go straight from the buyer's wallet to the merchant's wallet. No intermediary, no API keys, no sign-up.
- **Chains:** Solana (SOL, USDC via [Solana Pay](https://docs.solanapay.com/spec)), TON (native TON with a one-time comment) and **shielded Zcash** (ZEC via [ZIP-321](https://zips.z.cash/zip-0321) with a one-time memo).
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

### Shielded Zcash

```js
const order = createOrder({ chain: 'zcash', asset: 'ZEC', amount: '0.25', recipient: '<your unified address>' });
// order.paymentUrl -> zcash:u1...?amount=0.25&memo=<base64url one-time memo>

const result = await checkPayment(order, {
  rpcUrl: 'http://127.0.0.1:28232',  // your own Zallet wallet
  rpcAuth: 'user:password',
  minConfirmations: 1,               // 0 accepts mempool payments
});
// status: 'pending' | 'confirming' | 'underpaid' | 'paid'
```

Shielded transactions can't be read from a public explorer, so verification runs against the merchant's own [Zallet](https://github.com/zcash/wallet) wallet over JSON-RPC (`z_listtransactions`, `getwalletstatus`). The wallet can be **watch-only**: import the account's viewing key with `z_importviewingkey` and no spending key is ever stored on the checkout server.

Only shielded outputs (Sapling, Orchard) carry memos, so only shielded payments can match an order. Transparent payments are never counted. The recipient must be a unified or Sapling address.

### How matching works

| Chain  | One-time key | Verified by |
|--------|--------------|-------------|
| Solana | random 32-byte `reference` public key added to the transfer (Solana Pay spec) | `getSignaturesForAddress(reference)` + balance change of the recipient in that transaction |
| TON    | random 16-hex-char text comment | recipient's incoming messages via toncenter, comment + amount + time; bounced transfers are ignored |
| Zcash  | random memo `cypher:<16 hex chars>` | merchant's Zallet wallet: received shielded, non-change outputs with that memo + confirmations |

For Solana and TON only the merchant's public address and public RPC endpoints are used. Pass your own `rpcUrl` (Solana) or `apiUrl`/`apiKey` (TON) for production traffic.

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

Tests run offline. Solana and TON fixtures are real mainnet transactions. The Zcash fixture follows the Zallet `z_listtransactions` response format with illustrative values: shielded payment detection has not yet been tested end to end against a live Zallet wallet.

## Roadmap

- End-to-end Zcash test on testnet with a watch-only Zallet wallet
- USDT on TON (jettons)
- Hosted payment page component and QR rendering

## How we use AI

This module was written with an AI coding assistant (Anthropic's Claude) under the direction of the Cypher eSIM team. The assistant drafted the code, tests and documentation; the team chose the design, reviews every change and is responsible for the code that ships.

What that means in practice:

- We say so here rather than hide it. If you contribute, tell us in the pull request whether and how you used AI.
- Payment logic is covered by tests that run on real chain data where it is public (Solana, TON). Anything not yet verified on a live network is marked as such in this README.
- Security-relevant changes (amount handling, payment matching) need a human review before they are merged.

## License

MIT
