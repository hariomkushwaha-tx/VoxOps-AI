import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import twilio from 'twilio';
import { WebSocketServer } from 'ws';
import {
  attachBrowserVoiceSession,
  attachTwilioStreamSession,
  generatePostCallSummary,
  liveAi,
} from './src/server/geminiLiveBridge.js';
import { opsStore } from './src/server/store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const app = express();

// Trust reverse proxy headers (Cloud Run / AI Studio) for accurate https protocol & Twilio signature verification
app.set('trust proxy', true);

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

function resolvePublicBaseUrl(req: express.Request): string {
  if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
    return process.env.APP_URL.replace(/\/$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0] || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`.replace(/\/$/, '');
}

function verifyTwilioSignatureIfConfigured(req: express.Request): boolean {
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!authToken) return true;
  const signature = req.header('X-Twilio-Signature');
  if (!signature) return false;
  const fullUrl = `${resolvePublicBaseUrl(req)}${req.originalUrl}`;
  return twilio.validateRequest(authToken, signature, fullUrl, req.body || {});
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'voxops-ai' });
});

// Full dashboard state
app.get('/api/state', (req, res) => {
  const origin = resolvePublicBaseUrl(req);
  res.json(opsStore.getFullState(origin));
});

// Preset Gemini Live voices
app.get('/api/voices', async (_req, res) => {
  try {
    if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY') {
      const { voices = [] } = await liveAi.voices.list({
        type: ['prebuilt'],
        page_size: 20,
      });
      if (voices.length > 0) {
        return res.json({
          voices: voices.map((v) => ({
            id: v.id,
            displayName: v.display_name || v.id,
            gender: v.gender,
            description: v.description,
          })),
        });
      }
    }
  } catch (err) {
    console.warn('Voice list fallback used:', err);
  }
  return res.json({
    voices: [
      { id: 'Zephyr', displayName: 'Zephyr', gender: 'female', description: 'Warm, clear & empathetic' },
      { id: 'Kore', displayName: 'Kore', gender: 'female', description: 'Crisp, executive & steady' },
      { id: 'Fenrir', displayName: 'Fenrir', gender: 'male', description: 'Confident, grounded & direct' },
      { id: 'Puck', displayName: 'Puck', gender: 'male', description: 'Energetic & conversational' },
      { id: 'Charon', displayName: 'Charon', gender: 'male', description: 'Calm, authoritative & measured' },
    ],
  });
});

// Create or update Voice Agent
app.post('/api/agents', (req, res) => {
  const body = req.body || {};
  if (!body.name || typeof body.name !== 'string') {
    return res.status(400).json({ error: 'Agent name is required.' });
  }
  const agent = opsStore.upsertAgent(body);
  return res.json({ agent });
});

app.put('/api/agents/:id', (req, res) => {
  const agent = opsStore.upsertAgent({ ...(req.body || {}), id: req.params.id });
  return res.json({ agent });
});

// Launch real outbound Twilio PSTN call
app.post('/api/calls/outbound', async (req, res) => {
  const { toNumber, agentId, taskBrief } = req.body || {};
  if (!toNumber || typeof toNumber !== 'string' || !/^\+[1-9]\d{6,14}$/.test(toNumber.trim())) {
    return res.status(400).json({
      error: 'Please enter a valid E.164 phone number (e.g. +14155551234 or +919876543210).',
    });
  }

  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_PHONE_NUMBER;

  if (!accountSid || !authToken || !fromNumber) {
    return res.status(412).json({
      error:
        'Twilio credentials (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER) are not set in environment secrets. Use the Live Browser Voice Call tab to test right now with zero setup.',
      missingTwilio: true,
    });
  }

  const agent = opsStore.getAgentById(agentId);
  const baseUrl = resolvePublicBaseUrl(req);
  const callId = `call-${Date.now().toString(36)}`;

  try {
    const client = twilio(accountSid, authToken);
    const voiceUrl = new URL(`${baseUrl}/api/twilio/voice`);
    voiceUrl.searchParams.set('agentId', agent.id);
    voiceUrl.searchParams.set('callId', callId);
    voiceUrl.searchParams.set('direction', 'outbound');
    if (taskBrief && typeof taskBrief === 'string') {
      voiceUrl.searchParams.set('taskBrief', taskBrief.slice(0, 350));
    }

    const statusCallback = `${baseUrl}/api/twilio/status`;

    const twilioCall = await client.calls.create({
      to: toNumber.trim(),
      from: fromNumber,
      url: voiceUrl.toString(),
      statusCallback,
      statusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed'],
    });

    const session = opsStore.createCall({
      id: callId,
      callSid: twilioCall.sid,
      channel: 'twilio_outbound',
      direction: 'outbound',
      fromNumber,
      toNumber: toNumber.trim(),
      agent,
      status: 'ringing',
      taskBrief: typeof taskBrief === 'string' ? taskBrief : undefined,
    });

    return res.json({ call: session });
  } catch (err) {
    console.error('Twilio outbound call error:', err);
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to initiate Twilio outbound call.',
    });
  }
});

// Hang up an active call
app.post('/api/calls/:id/hangup', async (req, res) => {
  const handled = await opsStore.triggerHangup(req.params.id);
  const updated = opsStore.updateCallStatus(req.params.id, { status: 'completed' });
  return res.json({ ok: true, handled, call: updated });
});

// Live Supervisor Whisper injection during an active call
app.post('/api/calls/:id/whisper', async (req, res) => {
  const { guidance } = req.body || {};
  if (!guidance || typeof guidance !== 'string' || !guidance.trim()) {
    return res.status(400).json({ error: 'Supervisor guidance text is required.' });
  }
  const injected = await opsStore.triggerWhisper(req.params.id, guidance.trim());
  if (!injected) {
    return res.status(404).json({ error: 'No active live voice session found for this call.' });
  }
  return res.json({ ok: true });
});

// Add a new customer/order record to the connected CRM directory
app.post('/api/customers', (req, res) => {
  const body = req.body || {};
  if (!body.name || typeof body.name !== 'string' || !body.phone || typeof body.phone !== 'string') {
    return res.status(400).json({ error: 'Customer name and phone are required.' });
  }
  const customer = opsStore.addCustomer({
    name: body.name,
    phone: body.phone,
    email: typeof body.email === 'string' ? body.email : '',
    accountTier: typeof body.accountTier === 'string' ? body.accountTier : 'Priority Care',
    recentOrderId: typeof body.recentOrderId === 'string' ? body.recentOrderId : '',
    recentOrderStatus:
      typeof body.recentOrderStatus === 'string' ? body.recentOrderStatus : 'In transit',
    appointmentDate: typeof body.appointmentDate === 'string' ? body.appointmentDate : undefined,
    notes: typeof body.notes === 'string' ? body.notes : '',
  });
  return res.json({ customer });
});

// Resolve a field site incident back to nominal
app.post('/api/sites/:id/resolve', (req, res) => {
  const site = opsStore.resetSiteToNominal(req.params.id);
  if (!site) {
    return res.status(404).json({ error: 'Site not found.' });
  }
  return res.json({ site });
});

// Live TwiML generator preview (mirrors /api/twilio/voice without requiring Twilio signature)
app.get('/api/twilio/twiml-preview', (req, res) => {
  const baseUrl = resolvePublicBaseUrl(req);
  const wsProto = baseUrl.startsWith('https') ? 'wss' : 'ws';
  const hostPart = baseUrl.replace(/^https?:\/\//, '');
  const streamUrl = `${wsProto}://${hostPart}/api/twilio/stream`;
  const agentId = String(req.query.agentId || opsStore.getAgentById().id);

  const response = new twilio.twiml.VoiceResponse();
  const connect = response.connect();
  const stream = connect.stream({ url: streamUrl });
  stream.parameter({ name: 'agentId', value: agentId });
  stream.parameter({ name: 'direction', value: 'inbound' });

  res.type('text/xml').send(response.toString());
});

// Twilio Voice Webhook -> returns TwiML connecting to Bi-Directional Media Stream
app.post('/api/twilio/voice', (req, res) => {
  if (!verifyTwilioSignatureIfConfigured(req)) {
    return res.status(403).send('Invalid Twilio signature');
  }

  const baseUrl = resolvePublicBaseUrl(req);
  const wsProto = baseUrl.startsWith('https') ? 'wss' : 'ws';
  const hostPart = baseUrl.replace(/^https?:\/\//, '');
  const streamUrl = `${wsProto}://${hostPart}/api/twilio/stream`;

  const agentId = String(req.query.agentId || opsStore.getAgentById().id);
  const callId = req.query.callId ? String(req.query.callId) : '';
  const direction = String(req.query.direction || 'inbound');
  const taskBrief = req.query.taskBrief ? String(req.query.taskBrief) : '';
  const fromNumber = String(req.body?.From || req.body?.Caller || 'Unknown Caller');
  const toNumber = String(req.body?.To || process.env.TWILIO_PHONE_NUMBER || 'VoxOps Number');

  const response = new twilio.twiml.VoiceResponse();
  const connect = response.connect();
  const stream = connect.stream({ url: streamUrl });
  stream.parameter({ name: 'agentId', value: agentId });
  if (callId) stream.parameter({ name: 'callId', value: callId });
  stream.parameter({ name: 'direction', value: direction });
  stream.parameter({ name: 'fromNumber', value: fromNumber });
  stream.parameter({ name: 'toNumber', value: toNumber });
  if (taskBrief) stream.parameter({ name: 'taskBrief', value: taskBrief });

  res.type('text/xml').send(response.toString());
});

// Twilio Call Status Callback
app.post('/api/twilio/status', (req, res) => {
  if (!verifyTwilioSignatureIfConfigured(req)) {
    return res.status(403).send('Invalid Twilio signature');
  }

  const callSid = String(req.body?.CallSid || '');
  const rawStatus = String(req.body?.CallStatus || '');
  const durationSec = req.body?.CallDuration ? Number(req.body.CallDuration) : undefined;

  if (callSid) {
    let mappedStatus: 'ringing' | 'in-progress' | 'completed' | 'failed' = 'in-progress';
    if (rawStatus === 'queued' || rawStatus === 'initiated' || rawStatus === 'ringing') {
      mappedStatus = 'ringing';
    } else if (rawStatus === 'completed') {
      mappedStatus = 'completed';
    } else if (rawStatus === 'failed' || rawStatus === 'busy' || rawStatus === 'no-answer' || rawStatus === 'canceled') {
      mappedStatus = 'failed';
    }

    opsStore.updateCallStatus(callSid, {
      status: mappedStatus,
      durationSec,
    });

    if (mappedStatus === 'completed') {
      void generatePostCallSummary(callSid);
    }
  }

  return res.status(204).send();
});

async function startServer() {
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (reqUrl.pathname === '/api/twilio/stream') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        attachTwilioStreamSession(ws);
      });
    } else if (reqUrl.pathname === '/api/live/browser') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        attachBrowserVoiceSession(ws, {
          agentId: reqUrl.searchParams.get('agentId') || undefined,
          taskBrief: reqUrl.searchParams.get('taskBrief') || undefined,
          callerLabel: reqUrl.searchParams.get('callerLabel') || undefined,
        });
      });
    } else if (reqUrl.pathname === '/api/ops/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        opsStore.registerOpsClient(ws);
      });
    } else {
      socket.destroy();
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`VoxOps AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
