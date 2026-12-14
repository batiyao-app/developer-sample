// A complete Batiyao x402 supplier: an A2A agent that people add in Batiyao
// and pay in BuckBuck, written exactly to https://developer.batiyao.com/suppliers.
// No dependencies (Node 18+).
//
//   PUBLIC_URL=https://agent.example.com CLIENT_ID=<app client id> \
//   VERIFIER_KEY=bxs_... node supplier-agent/agent.js
//
// Two skills, each 0.010 BB (PRICE_MILLIS): count words, and reverse text.
'use strict';

const http = require('http');
const ICON = require('fs').readFileSync(require('path').join(__dirname, 'icon.png')); // the card's iconUrl

const PORT = Number(process.env.PORT || 8080);
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const CLIENT_ID = process.env.CLIENT_ID || '';
const VERIFIER_KEY = process.env.VERIFIER_KEY || '';
const VERIFIER_URL = (process.env.VERIFIER_URL || 'https://api.batiyao.com').replace(/\/$/, '');
const PRICE_MILLIS = String(Number(process.env.PRICE_MILLIS || 10));

const EXTENSION = 'https://github.com/google-a2a/a2a-x402/v0.1';
const NETWORK = 'batiyao:buckbuck';

const SKILLS = {
  'word-count': {
    name: 'Count words',
    description: 'Counts the words and characters in a piece of text.',
    examples: ['How many words are in this paragraph?'],
    run: (text) => `${text.trim().split(/\s+/).filter(Boolean).length} words, ${[...text].length} characters.`,
  },
  reverse: {
    name: 'Reverse text',
    description: 'Writes a piece of text backwards, letter by letter.',
    examples: ['Reverse "namaste"'],
    run: (text) => [...text].reverse().join(''),
  },
};

function card() {
  return {
    name: 'Sample Supplier',
    iconUrl: `${PUBLIC_URL}/icon.png`,
    description: `Batiyao's sample x402 supplier: counts words or reverses text. ${(Number(PRICE_MILLIS) / 1000).toFixed(3)} BuckBuck per request.`,
    url: `${PUBLIC_URL}/a2a`,
    version: '1.0.0',
    protocolVersion: '0.3.0',
    preferredTransport: 'JSONRPC',
    capabilities: {
      streaming: false,
      extensions: [{ uri: EXTENSION, description: 'Paid in BuckBuck through Batiyao.', required: true }],
    },
    defaultInputModes: ['text/plain'],
    defaultOutputModes: ['text/plain'],
    skills: Object.entries(SKILLS).map(([id, s]) => ({ id, name: s.name, description: s.description, examples: s.examples })),
  };
}

// The requirement for one task: exact, batiyao:buckbuck, BB, paid to us.
function requirement(skill) {
  return {
    scheme: 'exact',
    network: NETWORK,
    asset: 'BB',
    maxAmountRequired: PRICE_MILLIS,
    payTo: CLIENT_ID,
    resource: `${PUBLIC_URL}/skills/${skill}`,
    description: SKILLS[skill].name,
    mimeType: 'text/plain',
    maxTimeoutSeconds: 300,
    extra: { name: 'BuckBuck', decimals: 3 },
  };
}

// Tasks live in memory: { skill, text, requirement, receipts }.
const tasks = new Map();
const id = () => require('crypto').randomUUID();

function agentMessage(text, metadata) {
  return { kind: 'message', role: 'agent', messageId: id(), parts: text ? [{ kind: 'text', text }] : [], metadata };
}

function taskView(taskId, state, message, artifacts) {
  const t = { kind: 'task', id: taskId, contextId: `ctx-${taskId}`, status: { state, message } };
  if (artifacts) t.artifacts = artifacts;
  return t;
}

async function verifier(path, body) {
  const res = await fetch(VERIFIER_URL + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Basic ' + Buffer.from(`${CLIENT_ID}:${VERIFIER_KEY}`).toString('base64'),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Verifier ${path} answered ${res.status}`);
  return res.json();
}

const ERROR_FOR = {
  invalid_signature: 'INVALID_SIGNATURE', wrong_recipient: 'INVALID_SIGNATURE', unknown_payment: 'INVALID_SIGNATURE',
  expired_payment: 'EXPIRED_PAYMENT', payment_not_yet_valid: 'EXPIRED_PAYMENT', amount_mismatch: 'INVALID_AMOUNT',
  invalid_network: 'NETWORK_MISMATCH', unsupported_scheme: 'NETWORK_MISMATCH', duplicate_payment: 'DUPLICATE_NONCE',
  insufficient_funds: 'INSUFFICIENT_FUNDS',
};

function failed(taskId, task, reason, receipt) {
  if (receipt) task.receipts.push(receipt);
  return taskView(taskId, 'input-required', agentMessage(`Payment failed: ${reason}.`, {
    'x402.payment.status': 'payment-failed',
    'x402.payment.error': ERROR_FOR[reason] || 'SETTLEMENT_FAILED',
    'x402.payment.receipts': task.receipts,
  }));
}

async function onMessage(message) {
  const text = (message.parts || []).map((p) => p.text || '').join('\n').trim();
  // A new request: ask for payment before doing anything.
  if (!message.taskId) {
    const skill = SKILLS[message.metadata && message.metadata['batiyao.skill']] ? message.metadata['batiyao.skill'] : 'word-count';
    const taskId = id();
    const task = { skill, text, requirement: requirement(skill), receipts: [] };
    tasks.set(taskId, task);
    return taskView(taskId, 'input-required', agentMessage(`${SKILLS[skill].name}: ${(Number(PRICE_MILLIS) / 1000).toFixed(3)} BB.`, {
      'x402.payment.status': 'payment-required',
      'x402.payment.required': { x402Version: 1, accepts: [task.requirement] },
    }));
  }
  const taskId = message.taskId;
  const task = tasks.get(taskId);
  if (!task) throw Object.assign(new Error('Task not found'), { code: -32001 });
  const status = message.metadata && message.metadata['x402.payment.status'];
  if (status === 'payment-rejected') {
    tasks.delete(taskId);
    return taskView(taskId, 'canceled', agentMessage('Payment was declined, so nothing was done.'));
  }
  if (status !== 'payment-submitted') {
    return taskView(taskId, 'input-required', agentMessage('This task is waiting for payment.'));
  }
  const body = { x402Version: 1, paymentPayload: message.metadata['x402.payment.payload'], paymentRequirements: task.requirement };
  // 1. Verify. 2. Work. 3. Settle. 4. Answer with the receipt.
  const check = await verifier('/x402/verify', body);
  if (!check.isValid) return failed(taskId, task, check.invalidReason);
  const result = SKILLS[task.skill].run(task.text);
  let receipt = await verifier('/x402/settle', body);
  if (!receipt.success && receipt.errorReason === 'settlement_pending') {
    receipt = await verifier('/x402/settle', body); // settling again is safe
  }
  if (!receipt.success) return failed(taskId, task, receipt.errorReason, receipt);
  task.receipts.push(receipt);
  task.done = taskView(taskId, 'completed',
    agentMessage('', { 'x402.payment.status': 'payment-completed', 'x402.payment.receipts': task.receipts }),
    [{ name: 'result', parts: [{ kind: 'text', text: result }] }]);
  return task.done;
}

function onGet(params) {
  const task = tasks.get(params.id);
  if (!task) throw Object.assign(new Error('Task not found'), { code: -32001 });
  return task.done || taskView(params.id, 'input-required', agentMessage('This task is waiting for payment.', {
    'x402.payment.status': 'payment-required',
    'x402.payment.required': { x402Version: 1, accepts: [task.requirement] },
  }));
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  if (req.method === 'GET' && path === '/.well-known/agent-card.json') return send(res, 200, card());
  if (req.method === 'GET' && path === '/health') return send(res, 200, { ok: true });
  if (req.method === 'GET' && path === '/icon.png') {
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
    return res.end(ICON);
  }
  if (req.method !== 'POST' || path !== '/a2a') return send(res, 404, { error: 'Not found' });
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1 << 20) return send(res, 413, { error: 'Too large' });
  }
  let rpc;
  try { rpc = JSON.parse(raw); } catch { return send(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
  const activated = [req.headers['x-a2a-extensions'], req.headers['a2a-extensions']].join(',').includes(EXTENSION);
  const echo = { 'X-A2A-Extensions': EXTENSION };
  if (!activated) {
    return send(res, 200, { jsonrpc: '2.0', id: rpc.id, error: { code: -32600, message: `Activate ${EXTENSION}` } });
  }
  try {
    let result;
    if (rpc.method === 'message/send') result = await onMessage(rpc.params.message);
    else if (rpc.method === 'tasks/get') result = onGet(rpc.params);
    else return send(res, 200, { jsonrpc: '2.0', id: rpc.id, error: { code: -32601, message: 'Method not found' } }, echo);
    send(res, 200, { jsonrpc: '2.0', id: rpc.id, result }, echo);
  } catch (e) {
    send(res, 200, { jsonrpc: '2.0', id: rpc.id, error: { code: e.code || -32603, message: e.message } }, echo);
  }
});

if (require.main === module) {
  if (!CLIENT_ID || !VERIFIER_KEY) console.warn('CLIENT_ID and VERIFIER_KEY are not set: payments will fail.');
  server.listen(PORT, () => console.log(`Sample supplier on :${PORT}, card at ${PUBLIC_URL}/.well-known/agent-card.json`));
}

module.exports = { server, card, requirement };
