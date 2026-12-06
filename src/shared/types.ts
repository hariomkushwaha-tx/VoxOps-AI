export type AgentVoice = 'Zephyr' | 'Kore' | 'Puck' | 'Fenrir' | 'Charon';

export type AgentLanguage = 'en-US' | 'hi-IN' | 'es-ES' | 'multilingual';

export type ToolKey =
  | 'lookupCustomerAccount'
  | 'scheduleAppointment'
  | 'createSupportTicket'
  | 'updateOrderDelivery'
  | 'dispatchFieldCrew'
  | 'escalateToHuman'
  | 'sendSmsConfirmation';

export interface VoiceAgent {
  id: string;
  name: string;
  title: string;
  department: string;
  avatarUrl: string;
  voiceName: AgentVoice;
  language: AgentLanguage;
  greetingMessage: string;
  systemInstruction: string;
  knowledgeBase?: string;
  toolsEnabled: ToolKey[];
  isDefault?: boolean;
}

export interface ToolExecutionTrace {
  name: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
  durationMs?: number;
}

export interface TranscriptTurn {
  id: string;
  speaker: 'caller' | 'agent' | 'system' | 'supervisor';
  text: string;
  timestamp: string;
  toolCall?: ToolExecutionTrace;
}

export type CallChannel = 'twilio_inbound' | 'twilio_outbound' | 'browser_voice';
export type CallStatus = 'ringing' | 'in-progress' | 'completed' | 'escalated' | 'failed';
export type CallSentiment = 'positive' | 'neutral' | 'urgent';

export interface CallSession {
  id: string;
  callSid: string;
  channel: CallChannel;
  direction: 'inbound' | 'outbound';
  fromNumber: string;
  toNumber: string;
  agentId: string;
  agentName: string;
  status: CallStatus;
  startedAt: string;
  endedAt?: string;
  durationSec: number;
  summary?: string;
  actionItems?: string[];
  resolutionStatus?: 'resolved' | 'follow_up_needed' | 'escalated';
  sentiment: CallSentiment;
  transcript: TranscriptTurn[];
  toolCount: number;
  bargeInCount: number;
  taskBrief?: string;
}

export type ActionType =
  | 'appointment'
  | 'ticket'
  | 'order_update'
  | 'dispatch'
  | 'escalation'
  | 'sms_followup';

export interface OpsActionRecord {
  id: string;
  callId: string;
  callSid: string;
  agentName: string;
  type: ActionType;
  title: string;
  customerName: string;
  customerPhone: string;
  details: string;
  status: 'confirmed' | 'open' | 'dispatched' | 'escalated' | 'sent';
  createdAt: string;
}

export type SiteOperationalStatus = 'nominal' | 'degraded' | 'critical' | 'crew_dispatched';

export interface FieldSite {
  id: string;
  code: string;
  name: string;
  region: string;
  status: SiteOperationalStatus;
  assignedCrew?: string;
  etaMinutes?: number;
  lastIncident?: string;
  updatedAt: string;
}

export interface CustomerRecord {
  id: string;
  name: string;
  phone: string;
  email: string;
  accountTier: string;
  recentOrderId: string;
  recentOrderStatus: string;
  appointmentDate?: string;
  notes: string;
}

export interface TelephonyConfigStatus {
  twilioConfigured: boolean;
  twilioPhoneNumberMasked: string | null;
  escalationNumberMasked: string | null;
  geminiConfigured: boolean;
  appUrl: string;
  voiceWebhookUrl: string;
  statusCallbackUrl: string;
  mediaStreamWssUrl: string;
}

export interface OpsDashboardState {
  agents: VoiceAgent[];
  calls: CallSession[];
  actions: OpsActionRecord[];
  customers: CustomerRecord[];
  sites: FieldSite[];
  telephony: TelephonyConfigStatus;
}
