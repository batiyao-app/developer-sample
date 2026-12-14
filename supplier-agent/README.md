# Sample x402 supplier

A complete A2A agent that people add in Batiyao and pay in BuckBuck, built
to <https://developer.batiyao.com/suppliers>. No dependencies; Node 18+.

1. In Batiyao, **Settings → Developer → Your apps**, make an app.
2. Run this somewhere public over https, e.g. behind your own host name:

   ```
   PUBLIC_URL=https://agent.example.com CLIENT_ID=<the app's client id> \
   VERIFIER_KEY=<from step 3> node supplier-agent/agent.js
   ```

3. On the app, turn on **x402 supplier** with
   `https://agent.example.com/.well-known/agent-card.json`. Copy the
   Verifier key into `VERIFIER_KEY` and restart.
4. Once an admin approves it, people can add it, set an allowance and use it.

What it shows: the Agent Card (with its name and `iconUrl`, both required) with the x402 extension, `message/send` and
`tasks/get`, asking for payment (`payment-required`), then verify → work →
settle → `completed` with the receipt, and `payment-failed` with the
extension's error codes. Each request costs `PRICE_MILLIS` (default 10, i.e.
0.010 BB).
