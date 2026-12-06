import {
  Behavior,
  FunctionDeclaration,
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  ThinkingLevel,
  Type,
} from '@google/genai';
import twilio from 'twilio';
import type { WebSocket } from 'ws';
import type { CallSession, ToolKey, VoiceAgent } from '../shared/types.js';
import {
  mulaw8kBase64ToPcm16kBase64,
  pcm24kBase64ToMulaw8kBase64,
} from './audioCodec.js';
import { opsStore } from './store.js';

// Shared Gemini client for post-call summarization & structured analysis
export const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated v1beta client for Gemini Live API (BidiGenerateContent) & /voices
export const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const TOOL_DEFINITIONS: Record<ToolKey, FunctionDeclaration> = {
  dispatchFieldCrew: {
    name: 'dispatchFieldCrew',
    description:
      'Log a field site incident (such as power outage, network drop, or equipment failure) and immediately dispatch a technician crew to the site.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        siteCode: {
          type: Type.STRING,
          description: 'Site code or name, e.g., SITE-4, SITE-1, SITE-7, or SITE-12.',
        },
        issueSummary: {
          type: Type.STRING,
          description: 'Concise description of the field issue.',
        },
        severity: {
          type: Type.STRING,
          description: 'critical, degraded, or normal.',
        },
        crewName: {
          type: Type.STRING,
          description: 'Technician crew assigned, e.g., Alpha-3 Electrical or NetOps-2.',
        },
        etaMinutes: {
          type: Type.NUMBER,
          description: 'Estimated arrival time in minutes (e.g., 18).',
        },
      },
      required: ['siteCode', 'issueSummary', 'severity'],
    },
  },
  lookupCustomerAccount: {
    name: 'lookupCustomerAccount',
    description:
      'Look up a customer profile, account tier, appointment, or recent order status by customer name, phone number, email, or order ID.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Customer name, phone number, email, or order ID (e.g. ORD-8492).',
        },
      },
      required: ['query'],
    },
  },
  scheduleAppointment: {
    name: 'scheduleAppointment',
    description: 'Book or reschedule a customer appointment or consultation.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        customerName: { type: Type.STRING },
        customerPhone: { type: Type.STRING },
        dateTime: {
          type: Type.STRING,
          description: 'Requested date and time, e.g., 2026-12-08 10:30 AM.',
        },
        reason: { type: Type.STRING },
      },
      required: ['customerName', 'dateTime', 'reason'],
    },
  },
  createSupportTicket: {
    name: 'createSupportTicket',
    description: 'Create an operational support or incident ticket in the VoxOps ledger.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        customerName: { type: Type.STRING },
        customerPhone: { type: Type.STRING },
        issueSummary: { type: Type.STRING },
        priority: {
          type: Type.STRING,
          description: 'Ticket priority: low, medium, high, or critical.',
        },
      },
      required: ['customerName', 'issueSummary', 'priority'],
    },
  },
  updateOrderDelivery: {
    name: 'updateOrderDelivery',
    description: 'Update delivery instructions, priority reroute, or hold status for an order.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderId: { type: Type.STRING, description: 'Order ID like ORD-9104' },
        action: {
          type: Type.STRING,
          description: 'e.g., priority_reroute, reschedule_delivery, hold_at_hub',
        },
        details: { type: Type.STRING },
      },
      required: ['orderId', 'action', 'details'],
    },
  },
  escalateToHuman: {
    name: 'escalateToHuman',
    description:
      'Escalate the call to a human specialist or supervisor with a warm handoff summary.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: { type: Type.STRING },
        urgency: { type: Type.STRING, description: 'normal or high' },
        handoffSummary: { type: Type.STRING },
      },
      required: ['reason', 'urgency', 'handoffSummary'],
    },
  },
  sendSmsConfirmation: {
    name: 'sendSmsConfirmation',
    description: 'Send a concise SMS confirmation message to the caller phone number.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        toPhone: { type: Type.STRING, description: 'E.164 phone number if known' },
        message: { type: Type.STRING, description: 'Short SMS confirmation body' },
      },
      required: ['message'],
    },
  },
};

async function executeAgentTool(
  call: CallSession,
  toolName: string,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const startedAt = Date.now();
  let result: Record<string, unknown> = { ok: false, error: 'Unknown tool' };

  if (toolName === 'dispatchFieldCrew') {
    const siteCode = String(args.siteCode || 'SITE-4');
    const issueSummary = String(args.issueSummary || 'Field outage reported');
    const severity = String(args.severity || 'critical').toLowerCase();
    const crewName = String(args.crewName || 'Rapid Response Crew Alpha-2');
    const etaMinutes = typeof args.etaMinutes === 'number' ? args.etaMinutes : 18;
    const dispatchId = `DSP-${Math.floor(1000 + Math.random() * 9000)}`;

    const site = opsStore.updateSiteDispatch({
      siteCodeOrName: siteCode,
      status: severity === 'degraded' ? 'degraded' : 'crew_dispatched',
      assignedCrew: crewName,
      etaMinutes,
      incidentSummary: issueSummary,
    });

    if (severity === 'critical') {
      opsStore.updateCallStatus(call.id, { sentiment: 'urgent' });
    }

    opsStore.addActionRecord({
      callId: call.id,
      callSid: call.callSid,
      agentName: call.agentName,
      type: 'dispatch',
      title: `${dispatchId} · ${site.code} Crew Dispatched`,
      customerName: site.name,
      customerPhone: call.fromNumber,
      details: `${crewName} (ETA ${etaMinutes}m) — ${issueSummary}`,
      status: 'dispatched',
    });

    result = {
      dispatched: true,
      dispatchId,
      siteCode: site.code,
      siteName: site.name,
      crewName,
      etaMinutes,
    };
  } else if (toolName === 'lookupCustomerAccount') {
    const query = String(args.query || '');
    const customer = opsStore.findCustomer(query);
    if (customer) {
      result = { found: true, customer };
    } else {
      result = {
        found: false,
        message: `No existing profile matched "${query}". You may still assist the caller and create a new ticket or booking.`,
      };
    }
  } else if (toolName === 'scheduleAppointment') {
    const customerName = String(args.customerName || 'Caller');
    const customerPhone = String(args.customerPhone || call.fromNumber || 'Browser Caller');
    const dateTime = String(args.dateTime || 'Next available slot');
    const reason = String(args.reason || 'Consultation');
    const ref = `APT-${Math.floor(1000 + Math.random() * 9000)}`;

    opsStore.updateCustomerAppointment(customerName, dateTime);
    opsStore.addActionRecord({
      callId: call.id,
      callSid: call.callSid,
      agentName: call.agentName,
      type: 'appointment',
      title: `Appointment Booked (${ref})`,
      customerName,
      customerPhone,
      details: `${dateTime} — ${reason}`,
      status: 'confirmed',
    });
    result = { confirmed: true, appointmentId: ref, dateTime, customerName };
  } else if (toolName === 'createSupportTicket') {
    const customerName = String(args.customerName || 'Caller');
    const customerPhone = String(args.customerPhone || call.fromNumber || 'Browser Caller');
    const issueSummary = String(args.issueSummary || 'Support request');
    const priority = String(args.priority || 'medium');
    const ticketId = `TKT-${Math.floor(1000 + Math.random() * 9000)}`;

    opsStore.addActionRecord({
      callId: call.id,
      callSid: call.callSid,
      agentName: call.agentName,
      type: 'ticket',
      title: `${ticketId} (${priority.toUpperCase()})`,
      customerName,
      customerPhone,
      details: issueSummary,
      status: 'open',
    });
    result = { created: true, ticketId, priority };
  } else if (toolName === 'updateOrderDelivery') {
    const orderId = String(args.orderId || 'ORD-UNKNOWN');
    const action = String(args.action || 'update');
    const details = String(args.details || 'Updated via voice call');
    const statusLabel = `${action.replace(/_/g, ' ')} — ${details}`;
    const updatedCustomer = opsStore.updateCustomerOrder(orderId, statusLabel);

    opsStore.addActionRecord({
      callId: call.id,
      callSid: call.callSid,
      agentName: call.agentName,
      type: 'order_update',
      title: `Order ${orderId} Updated`,
      customerName: updatedCustomer?.name || 'Verified Caller',
      customerPhone: updatedCustomer?.phone || call.fromNumber,
      details: statusLabel,
      status: 'confirmed',
    });
    result = {
      updated: true,
      orderId,
      customerFound: Boolean(updatedCustomer),
      newStatus: statusLabel,
    };
  } else if (toolName === 'escalateToHuman') {
    const reason = String(args.reason || 'Caller requested human specialist');
    const urgency = String(args.urgency || 'normal');
    const handoffSummary = String(args.handoffSummary || reason);

    opsStore.updateCallStatus(call.id, {
      status: 'escalated',
      sentiment: urgency === 'high' ? 'urgent' : call.sentiment,
    });
    opsStore.addActionRecord({
      callId: call.id,
      callSid: call.callSid,
      agentName: call.agentName,
      type: 'escalation',
      title: `Human Handoff (${urgency.toUpperCase()})`,
      customerName: call.fromNumber,
      customerPhone: call.fromNumber,
      details: handoffSummary,
      status: 'escalated',
    });

    let transferredOnPstn = false;
    if (
      call.channel !== 'browser_voice' &&
      process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_ESCALATION_NUMBER &&
      !call.callSid.startsWith('browser-')
    ) {
      try {
        const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
        const vr = new twilio.twiml.VoiceResponse();
        vr.say('Connecting you to a VoxOps specialist now.');
        vr.dial(process.env.TWILIO_ESCALATION_NUMBER);
        await client.calls(call.callSid).update({ twiml: vr.toString() });
        transferredOnPstn = true;
      } catch (err) {
        console.error('Twilio live transfer skipped/failed:', err);
      }
    }

    result = {
      escalated: true,
      urgency,
      transferredOnPstn,
      message: transferredOnPstn
        ? 'Transferring live phone call to human specialist.'
        : 'Handoff brief logged for operations supervisor.',
    };
  } else if (toolName === 'sendSmsConfirmation') {
    const toPhone = String(args.toPhone || call.fromNumber || '');
    const message = String(args.message || '');
    let smsSentViaTwilio = false;

    if (
      toPhone.startsWith('+') &&
      process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_PHONE_NUMBER
    ) {
      try {
        const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
        await client.messages.create({
          to: toPhone,
          from: process.env.TWILIO_PHONE_NUMBER,
          body: message,
        });
        smsSentViaTwilio = true;
      } catch (err) {
        console.error('Twilio SMS dispatch error:', err);
      }
    }

    opsStore.addActionRecord({
      callId: call.id,
      callSid: call.callSid,
      agentName: call.agentName,
      type: 'sms_followup',
      title: smsSentViaTwilio ? 'Twilio SMS Sent' : 'SMS Confirmation Logged',
      customerName: toPhone || 'Caller',
      customerPhone: toPhone || 'Browser Session',
      details: message,
      status: 'sent',
    });

    result = {
      sent: true,
      carrierDelivered: smsSentViaTwilio,
      toPhone,
    };
  }

  const durationMs = Math.max(1, Date.now() - startedAt);
  opsStore.appendTranscriptChunk(call.id, 'system', `Executed ${toolName} (${durationMs}ms)`, {
    name: toolName,
    args,
    result,
    durationMs,
  });

  return result;
}

export async function generatePostCallSummary(callId: string): Promise<void> {
  const call = opsStore.getCallByIdOrSid(callId);
  if (!call || call.transcript.length === 0 || call.summary) return;
  if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') return;

  try {
    const transcriptText = call.transcript
      .map((t) => `${t.speaker.toUpperCase()}: ${t.text}`)
      .join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Summarize this phone call transcript in 1-2 crisp sentences, extract 1-3 concrete follow-up or completed action items, classify overall caller sentiment as "positive", "neutral", or "urgent", and classify resolutionStatus as "resolved", "follow_up_needed", or "escalated".\n\nTranscript:\n${transcriptText}`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            sentiment: { type: Type.STRING },
            resolutionStatus: { type: Type.STRING },
            actionItems: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['summary', 'sentiment', 'resolutionStatus', 'actionItems'],
        },
      },
    });

    const parsed = JSON.parse((response.text || '{}').trim());
    const sentiment =
      parsed.sentiment === 'positive' || parsed.sentiment === 'urgent'
        ? parsed.sentiment
        : 'neutral';
    const resolutionStatus =
      parsed.resolutionStatus === 'escalated' || parsed.resolutionStatus === 'follow_up_needed'
        ? parsed.resolutionStatus
        : 'resolved';

    opsStore.updateCallStatus(call.id, {
      summary: parsed.summary || 'Call completed.',
      sentiment,
      resolutionStatus,
      actionItems: Array.isArray(parsed.actionItems) ? parsed.actionItems : [],
    });
  } catch (err) {
    console.error('Post-call summary error:', err);
  }
}

function buildSystemInstruction(agent: VoiceAgent, taskBrief?: string): string {
  const langLine =
    agent.language === 'hi-IN'
      ? 'Primary Language: Hindi / Hinglish (natural conversational tone).'
      : agent.language === 'es-ES'
      ? 'Primary Language: Spanish.'
      : agent.language === 'multilingual'
      ? 'Language: English by default, seamlessly switching to Hindi/Hinglish, Spanish, or the caller’s language whenever detected.'
      : 'Primary Language: English.';

  const sopLine = agent.knowledgeBase?.trim()
    ? `\n\nOperational Knowledge Base & SOP Policy:\n${agent.knowledgeBase.trim()}`
    : '';

  const briefLine = taskBrief?.trim()
    ? `\n\nOutbound Call Objective / Brief:\n${taskBrief.trim()}`
    : '';

  return `${agent.systemInstruction}${sopLine}\n\n${langLine}\nVoice Persona: ${agent.name} (${agent.title}).\nGreeting to open with: "${agent.greetingMessage}"${briefLine}`;
}

export async function attachBrowserVoiceSession(
  clientWs: WebSocket,
  params: { agentId?: string; taskBrief?: string; callerLabel?: string }
) {
  const agent = opsStore.getAgentById(params.agentId);
  const callSid = `browser-${Date.now().toString(36)}`;
  const call = opsStore.createCall({
    callSid,
    channel: 'browser_voice',
    direction: params.taskBrief ? 'outbound' : 'inbound',
    fromNumber: params.callerLabel || 'Web Mic Caller',
    toNumber: `VoxOps · ${agent.name}`,
    agent,
    status: 'in-progress',
    taskBrief: params.taskBrief,
  });

  if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') {
    clientWs.send(
      JSON.stringify({
        type: 'error',
        message:
          'GEMINI_API_KEY is not configured. Please check Settings > Secrets in AI Studio.',
      })
    );
    opsStore.updateCallStatus(call.id, { status: 'failed' });
    clientWs.close();
    return;
  }

  const tools = agent.toolsEnabled.map((k) => TOOL_DEFINITIONS[k]).filter(Boolean);
  let closed = false;

  try {
    const session = await liveAi.live.connect({
      model: 'gemini-4-live',
      config: {
        responseModalities: [Modality.AUDIO],
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: agent.voiceName },
          },
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        tools: tools.length ? [{ functionDeclarations: tools }] : undefined,
        systemInstruction: buildSystemInstruction(agent, params.taskBrief),
      },
      callbacks: {
        onopen: () => {
          if (clientWs.readyState === 1) {
            clientWs.send(
              JSON.stringify({
                type: 'session_ready',
                callId: call.id,
                callSid: call.callSid,
                agentName: agent.name,
              })
            );
          }
        },
        onmessage: async (message: LiveServerMessage) => {
          if (closed) return;
          const content = message.serverContent;

          if (content?.inputTranscription?.text) {
            const txt = content.inputTranscription.text;
            opsStore.appendTranscriptChunk(call.id, 'caller', txt);
            if (clientWs.readyState === 1) {
              clientWs.send(JSON.stringify({ type: 'transcript', speaker: 'caller', text: txt }));
            }
          }

          if (content?.outputTranscription?.text) {
            const txt = content.outputTranscription.text;
            opsStore.appendTranscriptChunk(call.id, 'agent', txt);
            if (clientWs.readyState === 1) {
              clientWs.send(JSON.stringify({ type: 'transcript', speaker: 'agent', text: txt }));
            }
          }

          for (const part of content?.modelTurn?.parts ?? []) {
            if (part.inlineData?.data && clientWs.readyState === 1) {
              clientWs.send(JSON.stringify({ type: 'audio', audio: part.inlineData.data }));
            }
          }

          if (content?.interrupted) {
            opsStore.incrementBargeIn(call.id);
            if (clientWs.readyState === 1) {
              clientWs.send(JSON.stringify({ type: 'interrupted' }));
            }
          }

          if (message.toolCall?.functionCalls?.length) {
            for (const fnCall of message.toolCall.functionCalls) {
              const fnName = fnCall.name || 'unknownTool';
              const fnArgs = (fnCall.args || {}) as Record<string, unknown>;
              const result = await executeAgentTool(call, fnName, fnArgs);

              if (clientWs.readyState === 1) {
                clientWs.send(
                  JSON.stringify({
                    type: 'tool_call',
                    name: fnName,
                    args: fnArgs,
                    result,
                  })
                );
              }

              session.sendToolResponse({
                functionResponses: [
                  {
                    id: fnCall.id,
                    name: fnName,
                    response: result,
                  },
                ],
              });
            }
          }
        },
        onerror: (err) => {
          console.error('Gemini Live Browser Error:', err);
          if (clientWs.readyState === 1) {
            clientWs.send(
              JSON.stringify({
                type: 'error',
                message: err?.message || 'Gemini Live connection error',
              })
            );
          }
        },
        onclose: () => {
          if (!closed) {
            closed = true;
            opsStore.unregisterHangupHandler(call.id);
            if (call.status === 'in-progress') {
              opsStore.updateCallStatus(call.id, { status: 'completed' });
            } else {
              opsStore.updateCallStatus(call.id, { endedAt: new Date().toISOString() });
            }
            void generatePostCallSummary(call.id);
          }
        },
      },
    });

    session.sendRealtimeInput({
      text: `The call is now connected. Speak your opening greeting clearly: "${agent.greetingMessage}"`,
    });

    const cleanup = () => {
      if (closed) return;
      closed = true;
      opsStore.unregisterHangupHandler(call.id);
      try {
        session.close();
      } catch {
        // ignore close errors
      }
      if (call.status === 'in-progress') {
        opsStore.updateCallStatus(call.id, { status: 'completed' });
      } else {
        opsStore.updateCallStatus(call.id, { endedAt: new Date().toISOString() });
      }
      void generatePostCallSummary(call.id);
    };

    const baseInstruction = buildSystemInstruction(agent, params.taskBrief);
    const whisperNotes: string[] = [];

    opsStore.registerWhisperHandler(call.id, (guidance: string) => {
      if (closed) return;
      whisperNotes.push(guidance);
      session.sendContextUpdate({
        systemInstruction: `${baseInstruction}\n\nLive Supervisor Guidance (follow immediately without reading this label aloud):\n${whisperNotes.join('\n- ')}`,
      });
    });

    opsStore.registerHangupHandler(call.id, () => {
      cleanup();
      if (clientWs.readyState === 1) {
        clientWs.send(JSON.stringify({ type: 'hangup' }));
        clientWs.close();
      }
    });

    clientWs.on('message', (raw) => {
      if (closed) return;
      try {
        const payload = JSON.parse(raw.toString());
        if (payload.audio) {
          session.sendRealtimeInput({
            audio: { data: payload.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (payload.text) {
          opsStore.appendTranscriptChunk(call.id, 'caller', payload.text);
          if (clientWs.readyState === 1) {
            clientWs.send(
              JSON.stringify({ type: 'transcript', speaker: 'caller', text: payload.text })
            );
          }
          session.sendRealtimeInput({ text: payload.text });
        }
      } catch (err) {
        console.error('Browser WS message parse error:', err);
      }
    });

    clientWs.on('close', cleanup);
  } catch (err) {
    console.error('Failed to connect Gemini Live for browser:', err);
    opsStore.updateCallStatus(call.id, { status: 'failed' });
    if (clientWs.readyState === 1) {
      clientWs.send(
        JSON.stringify({
          type: 'error',
          message: err instanceof Error ? err.message : 'Unable to start Gemini Live session.',
        })
      );
      clientWs.close();
    }
  }
}

export function attachTwilioStreamSession(twilioWs: WebSocket) {
  let streamSid: string | null = null;
  let call: CallSession | null = null;
  let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
  let closed = false;

  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (call) {
      opsStore.unregisterHangupHandler(call.id);
      if (call.status === 'in-progress' || call.status === 'ringing') {
        opsStore.updateCallStatus(call.id, { status: 'completed' });
      } else {
        opsStore.updateCallStatus(call.id, { endedAt: new Date().toISOString() });
      }
      void generatePostCallSummary(call.id);
    }
    if (liveSession) {
      try {
        liveSession.close();
      } catch {
        // ignore
      }
      liveSession = null;
    }
  };

  twilioWs.on('message', async (raw) => {
    if (closed) return;
    try {
      const msg = JSON.parse(raw.toString());

      if (msg.event === 'start') {
        streamSid = msg.start?.streamSid || null;
        const callSid: string = msg.start?.callSid || `CA-stream-${Date.now()}`;
        const customParams = msg.start?.customParameters || {};
        const agent = opsStore.getAgentById(customParams.agentId);
        const fromNumber = customParams.fromNumber || 'PSTN Caller';
        const toNumber = customParams.toNumber || process.env.TWILIO_PHONE_NUMBER || 'VoxOps Number';
        const direction = customParams.direction === 'outbound' ? 'outbound' : 'inbound';
        const taskBrief = customParams.taskBrief || undefined;

        call = opsStore.createCall({
          id: customParams.callId || undefined,
          callSid,
          channel: direction === 'outbound' ? 'twilio_outbound' : 'twilio_inbound',
          direction,
          fromNumber,
          toNumber,
          agent,
          status: 'in-progress',
          taskBrief,
        });

        const activeCall = call;
        const tools = agent.toolsEnabled.map((k) => TOOL_DEFINITIONS[k]).filter(Boolean);

        liveSession = await liveAi.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: agent.voiceName },
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            tools: tools.length ? [{ functionDeclarations: tools }] : undefined,
            systemInstruction: buildSystemInstruction(agent, taskBrief),
          },
          callbacks: {
            onmessage: async (liveMsg: LiveServerMessage) => {
              if (closed) return;
              const content = liveMsg.serverContent;

              if (content?.inputTranscription?.text) {
                opsStore.appendTranscriptChunk(
                  activeCall.id,
                  'caller',
                  content.inputTranscription.text
                );
              }

              if (content?.outputTranscription?.text) {
                opsStore.appendTranscriptChunk(
                  activeCall.id,
                  'agent',
                  content.outputTranscription.text
                );
              }

              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data && streamSid && twilioWs.readyState === 1) {
                  const mulawPayload = pcm24kBase64ToMulaw8kBase64(part.inlineData.data);
                  if (mulawPayload) {
                    twilioWs.send(
                      JSON.stringify({
                        event: 'media',
                        streamSid,
                        media: { payload: mulawPayload },
                      })
                    );
                  }
                }
              }

              if (content?.interrupted) {
                opsStore.incrementBargeIn(activeCall.id);
                if (streamSid && twilioWs.readyState === 1) {
                  twilioWs.send(JSON.stringify({ event: 'clear', streamSid }));
                }
              }

              if (liveMsg.toolCall?.functionCalls?.length && liveSession) {
                for (const fnCall of liveMsg.toolCall.functionCalls) {
                  const fnName = fnCall.name || 'unknownTool';
                  const fnArgs = (fnCall.args || {}) as Record<string, unknown>;
                  const result = await executeAgentTool(activeCall, fnName, fnArgs);
                  liveSession.sendToolResponse({
                    functionResponses: [
                      {
                        id: fnCall.id,
                        name: fnName,
                        response: result,
                      },
                    ],
                  });
                }
              }
            },
            onerror: (err) => {
              console.error('Gemini Live Twilio Bridge error:', err);
            },
            onclose: cleanup,
          },
        });

        liveSession.sendRealtimeInput({
          text: `The phone call just connected. Greet the caller naturally: "${agent.greetingMessage}"`,
        });

        const baseTwilioInstruction = buildSystemInstruction(agent, taskBrief);
        const twilioWhispers: string[] = [];

        opsStore.registerWhisperHandler(activeCall.id, (guidance: string) => {
          if (closed || !liveSession) return;
          twilioWhispers.push(guidance);
          liveSession.sendContextUpdate({
            systemInstruction: `${baseTwilioInstruction}\n\nLive Supervisor Guidance (follow immediately without reading this label aloud):\n${twilioWhispers.join('\n- ')}`,
          });
        });

        opsStore.registerHangupHandler(activeCall.id, async () => {
          if (
            process.env.TWILIO_ACCOUNT_SID &&
            process.env.TWILIO_AUTH_TOKEN &&
            !activeCall.callSid.startsWith('browser-')
          ) {
            try {
              const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
              await client.calls(activeCall.callSid).update({ status: 'completed' });
            } catch (err) {
              console.error('Twilio REST hangup error:', err);
            }
          }
          cleanup();
          if (twilioWs.readyState === 1) twilioWs.close();
        });
      } else if (msg.event === 'media' && msg.media?.payload && liveSession) {
        const pcm16kBase64 = mulaw8kBase64ToPcm16kBase64(msg.media.payload);
        if (pcm16kBase64) {
          liveSession.sendRealtimeInput({
            audio: { data: pcm16kBase64, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } else if (msg.event === 'stop') {
        cleanup();
      }
    } catch (err) {
      console.error('Twilio Media Stream handler error:', err);
    }
  });

  twilioWs.on('close', cleanup);
}
