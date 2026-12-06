import React, { useState } from 'react';
import { Check, Copy, CheckCircle2, AlertTriangle, Play } from 'lucide-react';
import type { TelephonyConfigStatus } from '../shared/types';

interface TwilioSetupViewProps {
  telephony: TelephonyConfigStatus;
}

export const TwilioSetupView: React.FC<TwilioSetupViewProps> = ({ telephony }) => {
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [liveTwiml, setLiveTwiml] = useState<string | null>(null);
  const [testingTwiml, setTestingTwiml] = useState(false);

  const copyText = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(label);
      setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const verifyLiveTwiml = async () => {
    setTestingTwiml(true);
    try {
      const res = await fetch('/api/twilio/twiml-preview?agentId=agent-marcus');
      const xml = await res.text();
      setLiveTwiml(xml);
    } catch {
      setLiveTwiml('Error fetching live TwiML output from server.');
    } finally {
      setTestingTwiml(false);
    }
  };

  const twimlPreview =
    liveTwiml ||
    `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <Stream url="${telephony.mediaStreamWssUrl}">
      <Parameter name="agentId" value="agent-marcus" />
    </Stream>
  </Connect>
</Response>`;

  const endpoints = [
    {
      key: 'voice',
      label: 'Twilio Voice Webhook (A Call Comes In — HTTP POST)',
      value: telephony.voiceWebhookUrl,
    },
    {
      key: 'stream',
      label: 'Bidirectional Media Stream WebSocket (8kHz G.711 mu-law)',
      value: telephony.mediaStreamWssUrl,
    },
    {
      key: 'status',
      label: 'Call Status Callback URL (HTTP POST)',
      value: telephony.statusCallbackUrl,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <h2 className="text-xl font-semibold text-slate-900">Twilio Telephony & Webhook Setup</h2>
        <p className="text-sm text-slate-600 mt-1">
          Connect any Twilio Programmable Voice number to VoxOps AI for real inbound and outbound phone conversations.
        </p>
      </div>

      {/* Readiness Summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-start justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-slate-500">Voice AI Engine</div>
            <div className="text-base font-semibold text-slate-900 mt-1">
              {telephony.geminiConfigured ? 'Voice Runtime Ready' : 'Secret Required'}
            </div>
            <p className="text-xs text-slate-600 mt-1">
              Server-side real-time audio bridge and post-call action item pipeline.
            </p>
          </div>
          {telephony.geminiConfigured ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-start justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-slate-500">Twilio PSTN Carrier Trunk</div>
            <div className="text-base font-semibold text-slate-900 mt-1">
              {telephony.twilioConfigured
                ? `Connected · ${telephony.twilioPhoneNumberMasked}`
                : 'Sandbox Mode (Env Vars Unset)'}
            </div>
            <p className="text-xs text-slate-600 mt-1">
              {telephony.twilioConfigured
                ? 'Outbound calling, inbound webhooks, and SMS confirmations are active.'
                : 'Add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_PHONE_NUMBER in environment secrets to enable live PSTN dialing.'}
            </p>
          </div>
          {telephony.twilioConfigured ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
          )}
        </div>
      </div>

      {/* Webhook Endpoints */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            1. Configure Your Twilio Phone Number
          </h3>
          <p className="text-xs text-slate-600 mt-1">
            In the Twilio Console under Phone Numbers → Manage → Active Numbers, paste the Voice Webhook URL below under &ldquo;A call comes in&rdquo; (POST).
          </p>
        </div>

        <div className="space-y-3">
          {endpoints.map((ep) => (
            <div
              key={ep.key}
              className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-600">{ep.label}</div>
                <div className="text-xs font-mono text-slate-900 truncate mt-1">{ep.value}</div>
              </div>
              <button
                type="button"
                onClick={() => copyText(ep.key, ep.value)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 whitespace-nowrap shrink-0 self-start sm:self-center"
              >
                {copiedField === ep.key ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy URL
                  </>
                )}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* TwiML Preview & Architecture */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              2. Live Server TwiML Output
            </h3>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={testingTwiml}
                onClick={verifyLiveTwiml}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900"
              >
                <Play className="w-3 h-3" />
                {testingTwiml ? 'Verifying...' : 'Verify Live XML'}
              </button>
              <button
                type="button"
                onClick={() => copyText('twiml', twimlPreview)}
                className="text-xs font-medium text-blue-600 hover:text-blue-800"
              >
                {copiedField === 'twiml' ? 'Copied' : 'Copy XML'}
              </button>
            </div>
          </div>
          <pre className="p-4 rounded-lg bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
            {twimlPreview}
          </pre>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">
            3. Bidirectional Codec & Barge-In Pipeline
          </h3>
          <ol className="space-y-3 text-xs text-slate-600 list-decimal pl-4 leading-relaxed">
            <li>
              <span className="font-semibold text-slate-900">Inbound PSTN Audio:</span> Twilio streams 8kHz G.711 mu-law packets over WebSocket to <span className="font-mono">/api/twilio/stream</span>.
            </li>
            <li>
              <span className="font-semibold text-slate-900">Real-Time Transcoding:</span> VoxOps decodes mu-law to 16kHz PCM16 in-memory and pipes frames directly to the live voice model.
            </li>
            <li>
              <span className="font-semibold text-slate-900">Interruptible Speech Output:</span> 24kHz PCM16 responses are downsampled with anti-aliasing to 8kHz mu-law. Caller barge-in immediately sends a Twilio <span className="font-mono">clear</span> frame.
            </li>
            <li>
              <span className="font-semibold text-slate-900">Autonomous Actions:</span> Tool calls dispatch field crews, update sites, book appointments, send Twilio SMS confirmations, or execute warm <span className="font-mono">&lt;Dial&gt;</span> transfers.
            </li>
          </ol>
        </div>
      </div>
    </div>
  );
};
