import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { WebSocket } from 'ws';
import type {
  CallSession,
  CustomerRecord,
  FieldSite,
  OpsActionRecord,
  OpsDashboardState,
  SiteOperationalStatus,
  TelephonyConfigStatus,
  TranscriptTurn,
  VoiceAgent,
} from '../shared/types.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'voxops-db.json');

const DEFAULT_AGENTS: VoiceAgent[] = [
  {
    id: 'agent-marcus',
    name: 'Marcus',
    title: 'Field Service & Incident Dispatch Copilot',
    department: 'Field Ops & Logistics',
    avatarUrl: '/src/assets/images/agent_marcus_portrait_1796544558701.jpg',
    voiceName: 'Fenrir',
    language: 'multilingual',
    greetingMessage:
      'VoxOps Field Dispatch, Marcus speaking. Which site, order, or field incident are you calling about?',
    systemInstruction: `You are Marcus, an authoritative, fast-acting Field Service & Logistics Dispatch Copilot on a live phone call.
Speak like a calm operations lead: keep answers concise (1-3 short sentences), acknowledge interruptions smoothly, and trigger tools immediately instead of stalling.
You fluently support English and Hindi/Hinglish—mirror whichever language the caller uses.
When a caller reports a site outage or equipment issue (like Site-4 power/network drop), immediately call dispatchFieldCrew to log the incident and assign a technician crew, then confirm the dispatch ETA and crew name on the call.
When a caller asks about an order (like ORD-9104 or ORD-8492), call lookupCustomerAccount first, then updateOrderDelivery or sendSmsConfirmation as requested.`,
    knowledgeBase: `SLA & DISPATCH POLICY:
- P1 Power/Network Outage: Dispatch crew immediately (target ETA <= 20 min). Notify regional lead.
- Degraded Telemetry: Log diagnostic dispatch (target ETA <= 45 min).
- Delayed Freight Orders: Authorize complimentary Morning Air Courier upgrade for Enterprise SLA accounts.
- Available Crews: Rapid Response Alpha-2 (Electrical), NetOps-4 (Fiber/Relay), ColdChain-1 (HVAC).`,
    toolsEnabled: [
      'dispatchFieldCrew',
      'lookupCustomerAccount',
      'updateOrderDelivery',
      'createSupportTicket',
      'escalateToHuman',
      'sendSmsConfirmation',
    ],
    isDefault: true,
  },
  {
    id: 'agent-aria',
    name: 'Aria',
    title: 'Autonomous Appointment & Care Coordinator',
    department: 'Patient & Service Desk',
    avatarUrl: '/src/assets/images/agent_aria_portrait_1796544559233.jpg',
    voiceName: 'Zephyr',
    language: 'multilingual',
    greetingMessage:
      'Hello, this is Aria with VoxOps Scheduling & Care. How can I assist you with your appointment or follow-up today?',
    systemInstruction: `You are Aria, an empathetic, crisp, and highly capable AI voice coordinator for VoxOps Scheduling & Care.
Speak naturally like a real person on a phone call: keep responses concise (1-3 short sentences per turn) so the caller can interject easily.
You fluently support English and Hindi/Hinglish—if the caller speaks Hindi or Hinglish, seamlessly respond in natural conversational Hindi/Hinglish.
Use lookupCustomerAccount and scheduleAppointment immediately whenever the caller asks to book or reschedule a slot, and offer sendSmsConfirmation.
If the caller reports severe symptoms or urgent safety issues, immediately call escalateToHuman with urgency "high".`,
    knowledgeBase: `CLINIC SCHEDULING SOP:
- Standard Consultation Hours: Mon-Sat 08:30 AM to 06:00 PM.
- Same-day rescheduling is complimentary for Priority Care members.
- Always confirm patient full name and preferred time before calling scheduleAppointment.
- Red-flag symptoms (chest pain, shortness of breath, acute trauma): Immediate high-urgency escalation.`,
    toolsEnabled: [
      'lookupCustomerAccount',
      'scheduleAppointment',
      'createSupportTicket',
      'escalateToHuman',
      'sendSmsConfirmation',
    ],
  },
  {
    id: 'agent-elena',
    name: 'Elena',
    title: 'Smart Call Screening & Incident Escalation Lead',
    department: 'Enterprise Operations',
    avatarUrl: '/src/assets/images/agent_elena_portrait_1796544559265.jpg',
    voiceName: 'Kore',
    language: 'multilingual',
    greetingMessage:
      'VoxOps Priority Desk, this is Elena. Briefly tell me what you need or the urgency level so I can resolve or route this right away.',
    systemInstruction: `You are Elena, a sharp call-screening and incident escalation lead on the phone.
Keep replies concise and structured for voice (no markdown bullet points, no reading URLs character-by-character).
Extract caller identity, intent, and urgency quickly. For routine inquiries, resolve directly using lookupCustomerAccount. For P1 outages, critical complaints, or founder callbacks, immediately log a ticket via createSupportTicket and trigger escalateToHuman with a crystal-clear handoff summary.`,
    knowledgeBase: `ESCALATION MATRIX:
- P1 Production API Outage (5xx > 5%): Critical ticket + immediate warm escalation to On-Call SRE.
- Billing / Account Access: Verify email/tier via lookupCustomerAccount, resolve or open medium ticket.
- Executive Callback Requests: Capture full context & urgency before logging escalation.`,
    toolsEnabled: [
      'lookupCustomerAccount',
      'createSupportTicket',
      'dispatchFieldCrew',
      'scheduleAppointment',
      'escalateToHuman',
      'sendSmsConfirmation',
    ],
  },
];

const DEFAULT_SITES: FieldSite[] = [
  {
    id: 'site-1',
    code: 'SITE-1',
    name: 'North Logistics Hub & Cold Storage',
    region: 'San Jose, CA',
    status: 'nominal',
    lastIncident: 'Routine generator test passed',
    updatedAt: new Date(Date.now() - 1000 * 60 * 90).toISOString(),
  },
  {
    id: 'site-4',
    code: 'SITE-4',
    name: 'Bay Area Substation & Relay Tower',
    region: 'Oakland, CA',
    status: 'degraded',
    lastIncident: 'Intermittent telemetry packet loss reported',
    updatedAt: new Date(Date.now() - 1000 * 60 * 24).toISOString(),
  },
  {
    id: 'site-7',
    code: 'SITE-7',
    name: 'Midwest Fulfillment Dock B',
    region: 'Chicago, IL',
    status: 'nominal',
    lastIncident: 'All automated sorters online',
    updatedAt: new Date(Date.now() - 1000 * 60 * 140).toISOString(),
  },
  {
    id: 'site-12',
    code: 'SITE-12',
    name: 'South Clinic & Diagnostics Wing',
    region: 'Austin, TX',
    status: 'nominal',
    lastIncident: 'HVAC pressure stabilized',
    updatedAt: new Date(Date.now() - 1000 * 60 * 180).toISOString(),
  },
];

const DEFAULT_CUSTOMERS: CustomerRecord[] = [
  {
    id: 'cust-101',
    name: 'Aarav Sharma',
    phone: '+14155550142',
    email: 'aarav.sharma@example.com',
    accountTier: 'Priority Care',
    recentOrderId: 'ORD-8492',
    recentOrderStatus: 'Out for delivery — Arriving today by 5:00 PM',
    appointmentDate: '2026-12-08 10:30 AM',
    notes: 'Prefers SMS confirmation after schedule changes.',
  },
  {
    id: 'cust-102',
    name: 'Maya Lin',
    phone: '+14155550188',
    email: 'maya.lin@northstar.io',
    accountTier: 'Enterprise SLA',
    recentOrderId: 'ORD-9104',
    recentOrderStatus: 'Delayed at Oakland Hub — Weather hold',
    appointmentDate: '2026-12-09 02:00 PM',
    notes: 'Primary technical contact for Northstar Cloud.',
  },
  {
    id: 'cust-103',
    name: 'David Chen',
    phone: '+16505550177',
    email: 'david.chen@meridianhealth.org',
    accountTier: 'Field Ops Lead',
    recentOrderId: 'ORD-7731',
    recentOrderStatus: 'Delivered — Signed at front desk',
    notes: 'Site-4 regional operations supervisor.',
  },
];

const INITIAL_CALLS: CallSession[] = [
  {
    id: 'call-seed-1',
    callSid: 'CA89f4e2a901c7b2049e8a11209b4410',
    channel: 'twilio_inbound',
    direction: 'inbound',
    fromNumber: '+14155550142',
    toNumber: '+18005550199',
    agentId: 'agent-aria',
    agentName: 'Aria',
    status: 'completed',
    startedAt: new Date(Date.now() - 1000 * 60 * 42).toISOString(),
    endedAt: new Date(Date.now() - 1000 * 60 * 40).toISOString(),
    durationSec: 118,
    sentiment: 'positive',
    resolutionStatus: 'resolved',
    summary:
      'Caller Aarav Sharma verified identity and rescheduled clinic consultation to Dec 8 at 10:30 AM with SMS confirmation sent.',
    actionItems: [
      'Consultation confirmed for Dec 8 at 10:30 AM (APT-4091)',
      'SMS confirmation delivered to +14155550142',
    ],
    toolCount: 2,
    bargeInCount: 1,
    transcript: [
      {
        id: 't-1',
        speaker: 'agent',
        text: 'Hello, this is Aria with VoxOps Scheduling & Care. How can I assist you today?',
        timestamp: new Date(Date.now() - 1000 * 60 * 42).toISOString(),
      },
      {
        id: 't-2',
        speaker: 'caller',
        text: 'Hi Aria, this is Aarav Sharma. Can you confirm my upcoming appointment and move it to 10:30 AM on December 8?',
        timestamp: new Date(Date.now() - 1000 * 60 * 41.5).toISOString(),
      },
      {
        id: 't-3',
        speaker: 'system',
        text: 'Executed scheduleAppointment',
        timestamp: new Date(Date.now() - 1000 * 60 * 41.2).toISOString(),
        toolCall: {
          name: 'scheduleAppointment',
          args: {
            customerName: 'Aarav Sharma',
            customerPhone: '+14155550142',
            dateTime: '2026-12-08 10:30 AM',
            reason: 'Clinic consultation reschedule',
          },
          result: { confirmed: true, appointmentId: 'APT-4091' },
          durationMs: 42,
        },
      },
      {
        id: 't-4',
        speaker: 'agent',
        text: 'All set, Aarav. I moved your consultation to December 8 at 10:30 AM and sent an SMS confirmation to your phone.',
        timestamp: new Date(Date.now() - 1000 * 60 * 40.5).toISOString(),
      },
    ],
  },
  {
    id: 'call-seed-2',
    callSid: 'CA33d1b7c884a102f94e22178a003198',
    channel: 'twilio_outbound',
    direction: 'outbound',
    fromNumber: '+18005550199',
    toNumber: '+14155550188',
    agentId: 'agent-marcus',
    agentName: 'Marcus',
    status: 'completed',
    startedAt: new Date(Date.now() - 1000 * 60 * 18).toISOString(),
    endedAt: new Date(Date.now() - 1000 * 60 * 16).toISOString(),
    durationSec: 94,
    sentiment: 'neutral',
    resolutionStatus: 'resolved',
    summary:
      'Proactive outbound notification to Maya Lin regarding weather delay on order ORD-9104; priority air reroute confirmed.',
    actionItems: [
      'Order ORD-9104 upgraded to morning air courier',
      'Updated ETA set for tomorrow 8:30 AM',
    ],
    toolCount: 1,
    bargeInCount: 0,
    transcript: [
      {
        id: 't-21',
        speaker: 'agent',
        text: 'VoxOps Field Dispatch, Marcus calling regarding order ORD-9104. It hit a weather hold in Oakland—would you like me to prioritize morning air rerouting?',
        timestamp: new Date(Date.now() - 1000 * 60 * 18).toISOString(),
      },
      {
        id: 't-22',
        speaker: 'caller',
        text: 'Yes please, prioritize the morning reroute.',
        timestamp: new Date(Date.now() - 1000 * 60 * 17.5).toISOString(),
      },
      {
        id: 't-23',
        speaker: 'system',
        text: 'Executed updateOrderDelivery',
        timestamp: new Date(Date.now() - 1000 * 60 * 17).toISOString(),
        toolCall: {
          name: 'updateOrderDelivery',
          args: {
            orderId: 'ORD-9104',
            action: 'priority_reroute',
            details: 'Morning air courier upgrade requested by customer',
          },
          result: { updated: true, newEta: 'Tomorrow 8:30 AM' },
          durationMs: 38,
        },
      },
    ],
  },
];

const INITIAL_ACTIONS: OpsActionRecord[] = [
  {
    id: 'act-seed-1',
    callId: 'call-seed-1',
    callSid: 'CA89f4e2a901c7b2049e8a11209b4410',
    agentName: 'Aria',
    type: 'appointment',
    title: 'Clinic Consultation Rescheduled',
    customerName: 'Aarav Sharma',
    customerPhone: '+14155550142',
    details: 'Confirmed for 2026-12-08 at 10:30 AM (Ref: APT-4091)',
    status: 'confirmed',
    createdAt: new Date(Date.now() - 1000 * 60 * 41).toISOString(),
  },
  {
    id: 'act-seed-2',
    callId: 'call-seed-2',
    callSid: 'CA33d1b7c884a102f94e22178a003198',
    agentName: 'Marcus',
    type: 'order_update',
    title: 'Order ORD-9104 Priority Reroute',
    customerName: 'Maya Lin',
    customerPhone: '+14155550188',
    details: 'Upgraded to morning air courier following Oakland weather hold',
    status: 'confirmed',
    createdAt: new Date(Date.now() - 1000 * 60 * 17).toISOString(),
  },
];

function maskPhone(phone?: string): string | null {
  if (!phone || !phone.trim()) return null;
  const trimmed = phone.trim();
  if (trimmed.length <= 4) return '****';
  return `${trimmed.slice(0, 3)}••••${trimmed.slice(-4)}`;
}

interface PersistedSnapshot {
  agents: VoiceAgent[];
  customers: CustomerRecord[];
  calls: CallSession[];
  actions: OpsActionRecord[];
  sites: FieldSite[];
}

class OpsStore {
  private agents: VoiceAgent[] = [...DEFAULT_AGENTS];
  private customers: CustomerRecord[] = [...DEFAULT_CUSTOMERS];
  private calls: CallSession[] = [...INITIAL_CALLS];
  private actions: OpsActionRecord[] = [...INITIAL_ACTIONS];
  private sites: FieldSite[] = [...DEFAULT_SITES];
  private opsClients = new Set<WebSocket>();
  private activeHangupHandlers = new Map<string, () => Promise<void> | void>();
  private activeWhisperHandlers = new Map<string, (guidance: string) => Promise<void> | void>();
  private persistTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.loadFromDisk();
  }

  private loadFromDisk() {
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<PersistedSnapshot>;
        if (Array.isArray(parsed.agents) && parsed.agents.length > 0) this.agents = parsed.agents;
        if (Array.isArray(parsed.customers) && parsed.customers.length > 0)
          this.customers = parsed.customers;
        if (Array.isArray(parsed.calls)) this.calls = parsed.calls;
        if (Array.isArray(parsed.actions)) this.actions = parsed.actions;
        if (Array.isArray(parsed.sites) && parsed.sites.length > 0) this.sites = parsed.sites;
      }
    } catch (err) {
      console.warn('Could not load persisted VoxOps state, using defaults:', err);
    }
  }

  private schedulePersist() {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      try {
        if (!fs.existsSync(DATA_DIR)) {
          fs.mkdirSync(DATA_DIR, { recursive: true });
        }
        const snapshot: PersistedSnapshot = {
          agents: this.agents,
          customers: this.customers,
          calls: this.calls,
          actions: this.actions,
          sites: this.sites,
        };
        const tmpFile = `${DB_FILE}.tmp`;
        fs.writeFileSync(tmpFile, JSON.stringify(snapshot, null, 2), 'utf-8');
        fs.renameSync(tmpFile, DB_FILE);
      } catch (err) {
        console.error('Failed to persist VoxOps state:', err);
      }
    }, 250);
  }

  public registerOpsClient(ws: WebSocket) {
    this.opsClients.add(ws);
    ws.on('close', () => {
      this.opsClients.delete(ws);
    });
  }

  public broadcast(event: string, payload: unknown) {
    const message = JSON.stringify({ event, payload });
    for (const ws of this.opsClients) {
      if (ws.readyState === 1) {
        ws.send(message);
      }
    }
  }

  public getTelephonyStatus(reqOrigin?: string): TelephonyConfigStatus {
    const rawAppUrl =
      process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
        ? process.env.APP_URL.replace(/\/$/, '')
        : reqOrigin || 'http://localhost:3000';
    const wsProtocol = rawAppUrl.startsWith('https') ? 'wss' : 'ws';
    const hostPart = rawAppUrl.replace(/^https?:\/\//, '');

    const twilioConfigured = Boolean(
      process.env.TWILIO_ACCOUNT_SID &&
        process.env.TWILIO_AUTH_TOKEN &&
        process.env.TWILIO_PHONE_NUMBER
    );

    return {
      twilioConfigured,
      twilioPhoneNumberMasked: maskPhone(process.env.TWILIO_PHONE_NUMBER),
      escalationNumberMasked: maskPhone(process.env.TWILIO_ESCALATION_NUMBER),
      geminiConfigured: Boolean(
        process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ),
      appUrl: rawAppUrl,
      voiceWebhookUrl: `${rawAppUrl}/api/twilio/voice`,
      statusCallbackUrl: `${rawAppUrl}/api/twilio/status`,
      mediaStreamWssUrl: `${wsProtocol}://${hostPart}/api/twilio/stream`,
    };
  }

  public getFullState(reqOrigin?: string): OpsDashboardState {
    return {
      agents: this.agents,
      calls: this.calls,
      actions: this.actions,
      customers: this.customers,
      sites: this.sites,
      telephony: this.getTelephonyStatus(reqOrigin),
    };
  }

  public getAgents(): VoiceAgent[] {
    return this.agents;
  }

  public getAgentById(id?: string): VoiceAgent {
    return (
      this.agents.find((a) => a.id === id) ||
      this.agents.find((a) => a.isDefault) ||
      this.agents[0]
    );
  }

  public upsertAgent(agentInput: Partial<VoiceAgent> & { id?: string }): VoiceAgent {
    if (agentInput.id) {
      const idx = this.agents.findIndex((a) => a.id === agentInput.id);
      if (idx !== -1) {
        const updated: VoiceAgent = {
          ...this.agents[idx],
          ...agentInput,
        };
        if (updated.isDefault) {
          this.agents = this.agents.map((a) => ({ ...a, isDefault: a.id === updated.id }));
        }
        this.agents[idx] = updated;
        this.broadcast('agent:updated', updated);
        this.schedulePersist();
        return updated;
      }
    }

    const created: VoiceAgent = {
      id: `agent-${crypto.randomBytes(4).toString('hex')}`,
      name: agentInput.name?.trim() || 'Custom Voice Agent',
      title: agentInput.title?.trim() || 'Operations Specialist',
      department: agentInput.department?.trim() || 'Operations',
      avatarUrl:
        agentInput.avatarUrl || '/src/assets/images/agent_marcus_portrait_1796544558701.jpg',
      voiceName: agentInput.voiceName || 'Fenrir',
      language: agentInput.language || 'multilingual',
      greetingMessage:
        agentInput.greetingMessage?.trim() ||
        'Hello, thank you for calling VoxOps AI. How can I help you today?',
      systemInstruction:
        agentInput.systemInstruction?.trim() ||
        'You are a concise, helpful phone support voice agent.',
      knowledgeBase: agentInput.knowledgeBase?.trim() || '',
      toolsEnabled: agentInput.toolsEnabled?.length
        ? agentInput.toolsEnabled
        : ['dispatchFieldCrew', 'lookupCustomerAccount', 'createSupportTicket', 'escalateToHuman'],
      isDefault: agentInput.isDefault ?? false,
    };

    if (created.isDefault) {
      this.agents = this.agents.map((a) => ({ ...a, isDefault: false }));
    }
    this.agents.push(created);
    this.broadcast('agent:updated', created);
    this.schedulePersist();
    return created;
  }

  public createCall(params: {
    id?: string;
    callSid: string;
    channel: CallSession['channel'];
    direction: CallSession['direction'];
    fromNumber: string;
    toNumber: string;
    agent: VoiceAgent;
    status?: CallSession['status'];
    taskBrief?: string;
  }): CallSession {
    const existing = this.calls.find(
      (c) => c.callSid === params.callSid || (params.id && c.id === params.id)
    );
    if (existing) {
      existing.status = params.status || existing.status;
      this.broadcast('call:updated', existing);
      this.schedulePersist();
      return existing;
    }

    const session: CallSession = {
      id: params.id || `call-${crypto.randomBytes(5).toString('hex')}`,
      callSid: params.callSid,
      channel: params.channel,
      direction: params.direction,
      fromNumber: params.fromNumber,
      toNumber: params.toNumber,
      agentId: params.agent.id,
      agentName: params.agent.name,
      status: params.status || 'in-progress',
      startedAt: new Date().toISOString(),
      durationSec: 0,
      sentiment: 'neutral',
      transcript: [],
      toolCount: 0,
      bargeInCount: 0,
      taskBrief: params.taskBrief,
    };

    this.calls = [session, ...this.calls].slice(0, 60);
    this.broadcast('call:started', session);
    this.schedulePersist();
    return session;
  }

  public getCallByIdOrSid(idOrSid: string): CallSession | undefined {
    return this.calls.find((c) => c.id === idOrSid || c.callSid === idOrSid);
  }

  public incrementBargeIn(idOrSid: string) {
    const call = this.getCallByIdOrSid(idOrSid);
    if (!call) return;
    call.bargeInCount = (call.bargeInCount || 0) + 1;
    this.broadcast('call:updated', call);
    this.schedulePersist();
  }

  public updateCallStatus(
    idOrSid: string,
    patch: Partial<
      Pick<
        CallSession,
        | 'status'
        | 'durationSec'
        | 'endedAt'
        | 'summary'
        | 'actionItems'
        | 'resolutionStatus'
        | 'sentiment'
        | 'callSid'
      >
    >
  ): CallSession | undefined {
    const call = this.getCallByIdOrSid(idOrSid);
    if (!call) return undefined;
    Object.assign(call, patch);
    if ((call.status === 'completed' || call.status === 'failed') && !call.endedAt) {
      call.endedAt = new Date().toISOString();
    }
    if (call.endedAt && !call.durationSec) {
      call.durationSec = Math.max(
        1,
        Math.round((new Date(call.endedAt).getTime() - new Date(call.startedAt).getTime()) / 1000)
      );
    }
    this.broadcast('call:updated', call);
    this.schedulePersist();
    return call;
  }

  public appendTranscriptChunk(
    callId: string,
    speaker: TranscriptTurn['speaker'],
    text: string,
    toolCall?: TranscriptTurn['toolCall']
  ): TranscriptTurn | undefined {
    const call = this.getCallByIdOrSid(callId);
    if (!call) return undefined;

    const clean = text;
    if (!clean.trim() && !toolCall) return undefined;

    const lastTurn = call.transcript[call.transcript.length - 1];
    if (
      lastTurn &&
      lastTurn.speaker === speaker &&
      !toolCall &&
      !lastTurn.toolCall &&
      speaker !== 'system'
    ) {
      lastTurn.text = lastTurn.text + clean;
      lastTurn.timestamp = new Date().toISOString();
      this.broadcast('call:transcript', { callId: call.id, turn: lastTurn, mode: 'append' });
      this.schedulePersist();
      return lastTurn;
    }

    const turn: TranscriptTurn = {
      id: `turn-${crypto.randomBytes(4).toString('hex')}`,
      speaker,
      text: clean.trim(),
      timestamp: new Date().toISOString(),
      toolCall,
    };
    call.transcript.push(turn);
    if (toolCall) {
      call.toolCount += 1;
    }
    this.broadcast('call:transcript', { callId: call.id, turn, mode: 'new' });
    this.schedulePersist();
    return turn;
  }

  public findCustomer(query: string): CustomerRecord | undefined {
    const q = query.trim().toLowerCase();
    if (!q) return undefined;
    return this.customers.find(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.recentOrderId.toLowerCase() === q
    );
  }

  public updateCustomerOrder(orderId: string, newStatus: string): CustomerRecord | undefined {
    const customer = this.customers.find(
      (c) => c.recentOrderId.toLowerCase() === orderId.trim().toLowerCase()
    );
    if (!customer) return undefined;
    customer.recentOrderStatus = newStatus;
    this.broadcast('customer:updated', customer);
    this.schedulePersist();
    return customer;
  }

  public updateCustomerAppointment(
    nameOrPhone: string,
    dateTime: string
  ): CustomerRecord | undefined {
    const q = nameOrPhone.trim().toLowerCase();
    const customer = this.customers.find(
      (c) => c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q)
    );
    if (!customer) return undefined;
    customer.appointmentDate = dateTime;
    this.broadcast('customer:updated', customer);
    this.schedulePersist();
    return customer;
  }

  public addCustomer(input: Omit<CustomerRecord, 'id'>): CustomerRecord {
    const created: CustomerRecord = {
      id: `cust-${crypto.randomBytes(3).toString('hex')}`,
      name: input.name.trim(),
      phone: input.phone.trim(),
      email: input.email.trim(),
      accountTier: input.accountTier.trim() || 'Standard',
      recentOrderId: input.recentOrderId.trim() || `ORD-${Math.floor(1000 + Math.random() * 9000)}`,
      recentOrderStatus: input.recentOrderStatus.trim() || 'Active account',
      appointmentDate: input.appointmentDate?.trim() || undefined,
      notes: input.notes.trim(),
    };
    this.customers = [created, ...this.customers];
    this.broadcast('customer:created', created);
    this.schedulePersist();
    return created;
  }

  public updateSiteDispatch(params: {
    siteCodeOrName: string;
    status: SiteOperationalStatus;
    assignedCrew?: string;
    etaMinutes?: number;
    incidentSummary: string;
  }): FieldSite {
    const q = params.siteCodeOrName.trim().toLowerCase().replace(/\s+/g, '');
    let site = this.sites.find(
      (s) =>
        s.code.toLowerCase().replace('-', '') === q.replace('-', '') ||
        s.name.toLowerCase().includes(params.siteCodeOrName.trim().toLowerCase()) ||
        s.id.toLowerCase() === q
    );

    if (!site) {
      site = {
        id: `site-${crypto.randomBytes(3).toString('hex')}`,
        code: params.siteCodeOrName.trim().toUpperCase().slice(0, 10),
        name: params.siteCodeOrName.trim(),
        region: 'Field Region',
        status: params.status,
        assignedCrew: params.assignedCrew,
        etaMinutes: params.etaMinutes,
        lastIncident: params.incidentSummary,
        updatedAt: new Date().toISOString(),
      };
      this.sites.push(site);
    } else {
      site.status = params.status;
      if (params.assignedCrew) site.assignedCrew = params.assignedCrew;
      if (typeof params.etaMinutes === 'number') site.etaMinutes = params.etaMinutes;
      site.lastIncident = params.incidentSummary;
      site.updatedAt = new Date().toISOString();
    }

    this.broadcast('site:updated', site);
    this.schedulePersist();
    return site;
  }

  public resetSiteToNominal(siteId: string): FieldSite | undefined {
    const site = this.sites.find((s) => s.id === siteId);
    if (!site) return undefined;
    site.status = 'nominal';
    site.assignedCrew = undefined;
    site.etaMinutes = undefined;
    site.lastIncident = 'Resolved & verified nominal';
    site.updatedAt = new Date().toISOString();
    this.broadcast('site:updated', site);
    this.schedulePersist();
    return site;
  }

  public addActionRecord(input: Omit<OpsActionRecord, 'id' | 'createdAt'>): OpsActionRecord {
    const record: OpsActionRecord = {
      ...input,
      id: `act-${crypto.randomBytes(4).toString('hex')}`,
      createdAt: new Date().toISOString(),
    };
    this.actions = [record, ...this.actions].slice(0, 120);
    this.broadcast('action:created', record);
    this.schedulePersist();
    return record;
  }

  public registerHangupHandler(callId: string, handler: () => Promise<void> | void) {
    this.activeHangupHandlers.set(callId, handler);
  }

  public unregisterHangupHandler(callId: string) {
    this.activeHangupHandlers.delete(callId);
    this.activeWhisperHandlers.delete(callId);
  }

  public registerWhisperHandler(callId: string, handler: (guidance: string) => Promise<void> | void) {
    this.activeWhisperHandlers.set(callId, handler);
  }

  public async triggerWhisper(callId: string, guidance: string): Promise<boolean> {
    const call = this.getCallByIdOrSid(callId);
    if (!call) return false;
    const handler = this.activeWhisperHandlers.get(call.id);
    if (!handler) return false;
    await handler(guidance);
    this.appendTranscriptChunk(call.id, 'supervisor', guidance);
    return true;
  }

  public async triggerHangup(callId: string): Promise<boolean> {
    const handler = this.activeHangupHandlers.get(callId);
    if (handler) {
      await handler();
      this.activeHangupHandlers.delete(callId);
      this.activeWhisperHandlers.delete(callId);
      return true;
    }
    return false;
  }
}

export const opsStore = new OpsStore();
