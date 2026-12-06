import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Radio,
  Send,
  Volume2,
  Wrench,
  AlertCircle,
  ArrowUpRight,
  Truck,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
} from 'lucide-react';
import type {
  CallSession,
  CustomerRecord,
  FieldSite,
  TelephonyConfigStatus,
  VoiceAgent,
} from '../shared/types';
import { LiveAudioEngine } from '../utils/browserAudio';

interface LiveVoiceStudioProps {
  agents: VoiceAgent[];
  calls: CallSession[];
  sites: FieldSite[];
  customers: CustomerRecord[];
  telephony: TelephonyConfigStatus;
  selectedAgentId: string;
  initialTaskBrief?: string;
  onSelectAgent: (id: string) => void;
  onOpenSetup: () => void;
  onOpenDispatch: () => void;
}

const DEMO_SCENARIOS = [
  {
    label: 'Site-4 Power Outage Dispatch',
    agentId: 'agent-marcus',
    brief: 'Incoming field worker reporting power and relay outage at Site-4.',
    utterance:
      'Site-4 Bay Area Substation just lost primary power and network telemetry is down. Dispatch an electrical crew urgently!',
  },
  {
    label: 'Order ORD-9104 Reroute + SMS',
    agentId: 'agent-marcus',
    brief: 'Customer calling regarding delayed order ORD-9104.',
    utterance:
      'Hi Marcus, check order ORD-9104 for Maya Lin, upgrade it to morning air reroute, and send an SMS confirmation.',
  },
  {
    label: 'Hindi / Hinglish Appointment',
    agentId: 'agent-aria',
    brief: 'Bilingual patient care scheduling call.',
    utterance:
      'Namaste Aria, main Aarav Sharma bol raha hoon. Mera 8 December ka clinic appointment 2:00 PM pe shift kar dijiye.',
  },
  {
    label: 'P1 Outage Screening & Escalation',
    agentId: 'agent-elena',
    brief: 'Enterprise priority call screening and warm escalation.',
    utterance:
      'Our production payments API is throwing 502 errors for all customers. Log a critical ticket and escalate to on-call immediately.',
  },
];

export const LiveVoiceStudio: React.FC<LiveVoiceStudioProps> = ({
  agents,
  calls,
  sites,
  customers,
  telephony,
  selectedAgentId,
  initialTaskBrief,
  onSelectAgent,
  onOpenSetup,
  onOpenDispatch,
}) => {
  const [channelMode, setChannelMode] = useState<'browser' | 'pstn'>('browser');
  const [callState, setCallState] = useState<'idle' | 'connecting' | 'connected'>('idle');
  const [activeCallId, setActiveCallId] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [pstnFilter, setPstnFilter] = useState(false);
  const [outputVolume, setOutputVolume] = useState(1);
  const [micDevices, setMicDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>('');
  const [taskBrief, setTaskBrief] = useState(initialTaskBrief || '');
  const [textUtterance, setTextUtterance] = useState('');
  const [whisperText, setWhisperText] = useState('');
  const [whisperSending, setWhisperSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [dialNumber, setDialNumber] = useState('');
  const [pstnLoading, setPstnLoading] = useState(false);
  const [pstnCallId, setPstnCallId] = useState<string | null>(null);

  const [micLevel, setMicLevel] = useState(0);
  const [agentLevel, setAgentLevel] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const audioEngineRef = useRef<LiveAudioEngine | null>(null);
  const transcriptBottomRef = useRef<HTMLDivElement | null>(null);
  const [brokenAvatars, setBrokenAvatars] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (initialTaskBrief) {
      setTaskBrief(initialTaskBrief);
    }
  }, [initialTaskBrief]);

  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    navigator.mediaDevices
      .enumerateDevices()
      .then((devices) => {
        const inputs = devices.filter((d) => d.kind === 'audioinput');
        setMicDevices(inputs);
      })
      .catch(() => {
        // ignore permissions before call
      });
  }, [callState]);

  const selectedAgent = agents.find((a) => a.id === selectedAgentId) || agents[0];

  const liveTrackedCall =
    calls.find((c) => c.id === (channelMode === 'browser' ? activeCallId : pstnCallId)) ||
    calls.find((c) => c.status === 'in-progress' || c.status === 'ringing') ||
    null;

  useEffect(() => {
    if (callState !== 'connected') {
      setElapsedSec(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [callState]);

  useEffect(() => {
    transcriptBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [liveTrackedCall?.transcript.length]);

  useEffect(() => {
    return () => {
      wsRef.current?.close();
      audioEngineRef.current?.stop();
    };
  }, []);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60)
      .toString()
      .padStart(2, '0');
    const s = (sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const startBrowserCall = async (overrideAgentId?: string, overrideBrief?: string) => {
    const targetAgentId = overrideAgentId || selectedAgent?.id;
    if (!targetAgentId) return;
    setErrorMsg(null);
    setCallState('connecting');

    try {
      const engine = new LiveAudioEngine();
      engine.setPstnFilter(pstnFilter);
      engine.setOutputVolume(outputVolume);
      audioEngineRef.current = engine;

      const wsProto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const url = new URL(`${wsProto}://${window.location.host}/api/live/browser`);
      url.searchParams.set('agentId', targetAgentId);
      const briefToUse = (overrideBrief ?? taskBrief).trim();
      if (briefToUse) url.searchParams.set('taskBrief', briefToUse);

      const ws = new WebSocket(url.toString());
      wsRef.current = ws;

      await engine.startCapture(
        (audioBase64) => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ audio: audioBase64 }));
          }
        },
        (lvl) => setMicLevel(lvl),
        selectedMicId || undefined
      );

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === 'session_ready') {
          setActiveCallId(msg.callId);
          setCallState('connected');
        } else if (msg.type === 'audio' && msg.audio) {
          engine.playOutputChunk(msg.audio, (lvl) => setAgentLevel(lvl));
        } else if (msg.type === 'interrupted') {
          engine.clearPlaybackQueue();
          setAgentLevel(0);
        } else if (msg.type === 'error') {
          setErrorMsg(msg.message || 'Live voice session error.');
          endBrowserCall();
        } else if (msg.type === 'hangup') {
          endBrowserCall();
        }
      };

      ws.onerror = () => {
        setErrorMsg('WebSocket connection error while starting live voice call.');
        endBrowserCall();
      };

      ws.onclose = () => {
        if (audioEngineRef.current) {
          audioEngineRef.current.stop();
          audioEngineRef.current = null;
        }
        setCallState('idle');
        setMicLevel(0);
        setAgentLevel(0);
      };
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Microphone access is required for live voice testing. You can still inspect Twilio setup or grant mic permissions.'
      );
      setCallState('idle');
      audioEngineRef.current?.stop();
      audioEngineRef.current = null;
    }
  };

  const endBrowserCall = () => {
    wsRef.current?.close();
    wsRef.current = null;
    audioEngineRef.current?.stop();
    audioEngineRef.current = null;
    setCallState('idle');
    setMicLevel(0);
    setAgentLevel(0);
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    audioEngineRef.current?.setMuted(next);
  };

  const togglePstnFilter = () => {
    const next = !pstnFilter;
    setPstnFilter(next);
    audioEngineRef.current?.setPstnFilter(next);
  };

  const handleVolumeChange = (val: number) => {
    setOutputVolume(val);
    audioEngineRef.current?.setOutputVolume(val);
  };

  const sendTextToCall = (textToSend?: string) => {
    const text = (textToSend ?? textUtterance).trim();
    if (!text || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ text }));
    if (!textToSend) setTextUtterance('');
  };

  const sendSupervisorWhisper = async () => {
    if (!liveTrackedCall || !whisperText.trim()) return;
    setWhisperSending(true);
    try {
      const res = await fetch(`/api/calls/${liveTrackedCall.id}/whisper`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guidance: whisperText.trim() }),
      });
      if (res.ok) {
        setWhisperText('');
      } else {
        const data = await res.json();
        setErrorMsg(data.error || 'Could not inject supervisor guidance.');
      }
    } finally {
      setWhisperSending(false);
    }
  };

  const applyDemoScenario = (scenario: (typeof DEMO_SCENARIOS)[number]) => {
    if (callState === 'idle') {
      onSelectAgent(scenario.agentId);
      setTaskBrief(scenario.brief);
      setTextUtterance(scenario.utterance);
    } else if (callState === 'connected') {
      sendTextToCall(scenario.utterance);
    }
  };

  const launchPstnCall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgent) return;
    setErrorMsg(null);
    setPstnLoading(true);

    try {
      const res = await fetch('/api/calls/outbound', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toNumber: dialNumber.trim(),
          agentId: selectedAgent.id,
          taskBrief: taskBrief.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Could not place outbound Twilio call.');
      } else if (data.call) {
        setPstnCallId(data.call.id);
      }
    } catch {
      setErrorMsg('Network error placing Twilio outbound call.');
    } finally {
      setPstnLoading(false);
    }
  };

  const hangupPstnCall = async (callId: string) => {
    try {
      await fetch(`/api/calls/${callId}/hangup`, { method: 'POST' });
    } catch {
      // ignore
    }
  };

  const bars = Array.from({ length: 24 }, (_, idx) => {
    const centerDist = Math.abs(idx - 11.5) / 11.5;
    const activeAmp = Math.max(micLevel, agentLevel);
    const heightPct =
      callState === 'connected'
        ? Math.max(12, Math.min(100, Math.round((1 - centerDist * 0.6) * activeAmp * 100 + (idx % 3) * 6)))
        : 12;
    return { idx, heightPct, isAgent: agentLevel >= micLevel };
  });

  const isTrackedCallLive =
    liveTrackedCall &&
    (liveTrackedCall.status === 'in-progress' || liveTrackedCall.status === 'escalated');

  return (
    <div className="space-y-6">
      {/* Top channel mode bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Live Voice Call Studio</h2>
          <p className="text-sm text-slate-600 mt-1">
            Speak live with SOP-grounded agents, interrupt mid-sentence, whisper supervisor guidance, and watch dispatches execute in real time.
          </p>
        </div>

        <div className="inline-flex items-center p-1 bg-slate-100 border border-slate-200 rounded-lg self-start shrink-0">
          <button
            type="button"
            onClick={() => {
              setChannelMode('browser');
              setErrorMsg(null);
            }}
            className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              channelMode === 'browser'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Browser Voice Sandbox
          </button>
          <button
            type="button"
            onClick={() => {
              setChannelMode('pstn');
              setErrorMsg(null);
            }}
            className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              channelMode === 'pstn'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Twilio Phone Call (PSTN)
          </button>
        </div>
      </div>

      {/* Agent Selection Strip */}
      <div>
        <div className="text-xs font-medium text-slate-500 mb-3">Select Voice Operations Agent</div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {agents.map((agent) => {
            const isSelected = agent.id === selectedAgent?.id;
            const avatarFailed = brokenAvatars[agent.id];
            return (
              <button
                key={agent.id}
                type="button"
                disabled={callState !== 'idle'}
                onClick={() => onSelectAgent(agent.id)}
                className={`text-left p-4 rounded-xl border transition-colors flex items-center gap-3.5 ${
                  isSelected
                    ? 'bg-white border-blue-600 ring-1 ring-blue-600'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                } ${callState !== 'idle' ? 'opacity-70 cursor-not-allowed' : ''}`}
              >
                {avatarFailed ? (
                  <div className="w-11 h-11 rounded-lg bg-slate-900 text-white flex items-center justify-center text-sm font-semibold shrink-0">
                    {agent.name.slice(0, 2).toUpperCase()}
                  </div>
                ) : (
                  <img
                    src={agent.avatarUrl}
                    alt={`${agent.name} portrait`}
                    referrerPolicy="no-referrer"
                    onError={() => setBrokenAvatars((prev) => ({ ...prev, [agent.id]: true }))}
                    className="w-11 h-11 rounded-lg object-cover border border-slate-200 shrink-0"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-slate-900 truncate">
                      {agent.name}
                    </span>
                    <span className="text-xs font-mono text-slate-500 shrink-0">
                      {agent.voiceName}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 truncate mt-0.5">{agent.title}</div>
                  <div className="text-xs text-slate-400 mt-1 truncate">
                    {agent.department} · {agent.toolsEnabled.length} tools
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Quick Demo Scenario Playbook */}
      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
          <span className="text-xs font-semibold text-slate-800">Hackathon Demo Scenarios</span>
          <span className="text-xs text-slate-500">
            {callState === 'connected'
              ? 'Click any scenario to inject it live into the active call'
              : 'Click a scenario to load the agent and brief, then start the call'}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {DEMO_SCENARIOS.map((sc) => (
            <button
              key={sc.label}
              type="button"
              onClick={() => applyDemoScenario(sc)}
              className="text-left p-3 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50/30 transition-colors"
            >
              <div className="text-xs font-semibold text-slate-900 flex items-center justify-between gap-1">
                <span className="truncate">{sc.label}</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </div>
              <div className="text-xs text-slate-500 mt-1 line-clamp-2">{sc.utterance}</div>
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-red-900">Call Session Notice</p>
              <p className="text-sm text-red-700 mt-0.5 break-words">{errorMsg}</p>
            </div>
          </div>
          {channelMode === 'pstn' && !telephony.twilioConfigured && (
            <button
              type="button"
              onClick={onOpenSetup}
              className="px-3 py-1.5 text-xs font-medium text-red-900 bg-white border border-red-200 rounded-lg hover:bg-red-100 whitespace-nowrap shrink-0 self-start sm:self-center"
            >
              View Twilio Setup
            </button>
          )}
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-5">
          {channelMode === 'browser' ? (
            <>
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-200">
                  <div>
                    <div className="text-xs font-medium text-slate-500">Audio Bridge</div>
                    <div className="text-sm font-semibold text-slate-900 mt-0.5">
                      {callState === 'connected'
                        ? `Live with ${selectedAgent?.name}`
                        : callState === 'connecting'
                        ? 'Connecting audio stream...'
                        : `Ready to call ${selectedAgent?.name}`}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-lg font-semibold text-slate-900">
                      {formatTimer(elapsedSec)}
                    </div>
                    <div className="text-xs text-slate-500">
                      {callState === 'connected' ? '16kHz / 24kHz PCM' : 'Standby'}
                    </div>
                  </div>
                </div>

                {/* Live Audio Waveform Meter */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                  <div className="flex items-center justify-between text-xs text-slate-500 mb-3">
                    <span className="flex items-center gap-1.5">
                      <Radio className="w-3.5 h-3.5 text-slate-600" />
                      {callState === 'connected'
                        ? agentLevel > 0.04
                          ? `${selectedAgent?.name} speaking`
                          : micLevel > 0.04
                          ? 'Caller speaking'
                          : 'Listening for voice'
                        : 'Audio channel idle'}
                    </span>
                    <span className="font-mono tabular-nums">
                      {pstnFilter ? '8kHz PSTN EQ' : 'HD Wideband'}
                    </span>
                  </div>
                  <div className="h-20 flex items-center justify-center gap-1">
                    {bars.map((b) => (
                      <div
                        key={b.idx}
                        style={{ height: `${b.heightPct}%` }}
                        className={`w-1.5 rounded-full transition-all duration-75 ${
                          callState !== 'connected'
                            ? 'bg-slate-200'
                            : b.isAgent && agentLevel > 0.03
                            ? 'bg-blue-600'
                            : micLevel > 0.03
                            ? 'bg-emerald-600'
                            : 'bg-slate-300'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Call Context / Outbound Mission Brief
                  </label>
                  <input
                    type="text"
                    disabled={callState !== 'idle'}
                    value={taskBrief}
                    onChange={(e) => setTaskBrief(e.target.value)}
                    placeholder="e.g., Confirm Site-4 dispatch or ORD-9104 reroute..."
                    className="w-full px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-50"
                  />
                </div>

                {/* Mic Input & Speaker Gain */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Microphone Input
                    </label>
                    <select
                      disabled={callState !== 'idle'}
                      value={selectedMicId}
                      onChange={(e) => setSelectedMicId(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg disabled:bg-slate-50"
                    >
                      <option value="">System Default Mic</option>
                      {micDevices.map((d, i) => (
                        <option key={d.deviceId || i} value={d.deviceId}>
                          {d.label || `Microphone ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Speaker Gain ({Math.round(outputVolume * 100)}%)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={outputVolume}
                      onChange={(e) => handleVolumeChange(Number(e.target.value))}
                      className="w-full accent-blue-600 mt-1.5"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  {callState === 'idle' ? (
                    <button
                      type="button"
                      onClick={() => startBrowserCall()}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap"
                    >
                      <PhoneCall className="w-4 h-4" />
                      Start Live Voice Call
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={toggleMute}
                        className={`px-4 py-3 text-sm font-medium rounded-lg border transition-colors inline-flex items-center gap-2 whitespace-nowrap ${
                          muted
                            ? 'bg-amber-50 border-amber-300 text-amber-900'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                        {muted ? 'Unmute' : 'Mute'}
                      </button>
                      <button
                        type="button"
                        onClick={endBrowserCall}
                        className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 transition-colors whitespace-nowrap"
                      >
                        <PhoneOff className="w-4 h-4" />
                        End Call
                      </button>
                    </>
                  )}
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={togglePstnFilter}
                    className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    <Volume2 className="w-4 h-4" />
                    {pstnFilter ? 'PSTN Telephone Acoustics: On' : 'PSTN Telephone Acoustics: Off'}
                  </button>
                  <span className="text-xs text-slate-400">SOP Grounded</span>
                </div>
              </div>
            </>
          ) : (
            <form onSubmit={launchPstnCall} className="space-y-5 flex-1 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="pb-4 border-b border-slate-200 flex items-center justify-between">
                  <div>
                    <div className="text-xs font-medium text-slate-500">Twilio Programmable Voice</div>
                    <div className="text-sm font-semibold text-slate-900 mt-0.5">
                      Real Outbound PSTN Call
                    </div>
                  </div>
                  <span
                    className={`text-xs font-medium ${
                      telephony.twilioConfigured ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {telephony.twilioConfigured ? 'Trunk Ready' : 'Credentials Needed'}
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Quick Select CRM Contact
                  </label>
                  <select
                    value=""
                    onChange={(e) => {
                      const c = customers.find((item) => item.id === e.target.value);
                      if (c) {
                        setDialNumber(c.phone);
                        setTaskBrief(
                          `Outbound call to ${c.name} (${c.accountTier}) regarding ${c.recentOrderId}: ${c.recentOrderStatus}.`
                        );
                      }
                    }}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                  >
                    <option value="">Choose a contact to prefill number & brief...</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} · {c.phone} ({c.recentOrderId})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Destination Phone Number (E.164)
                  </label>
                  <input
                    type="tel"
                    required
                    value={dialNumber}
                    onChange={(e) => setDialNumber(e.target.value)}
                    placeholder="+14155551234 or +919876543210"
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Agent Mission / Outbound Brief
                  </label>
                  <textarea
                    rows={3}
                    value={taskBrief}
                    onChange={(e) => setTaskBrief(e.target.value)}
                    placeholder="Tell the AI agent why it is calling this customer or technician..."
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div className="space-y-3">
                <button
                  type="submit"
                  disabled={pstnLoading}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-60 whitespace-nowrap"
                >
                  <PhoneCall className="w-4 h-4" />
                  {pstnLoading ? 'Dialing via Twilio...' : `Place Phone Call as ${selectedAgent?.name}`}
                </button>

                {liveTrackedCall &&
                  liveTrackedCall.channel === 'twilio_outbound' &&
                  (liveTrackedCall.status === 'ringing' || liveTrackedCall.status === 'in-progress') && (
                    <button
                      type="button"
                      onClick={() => hangupPstnCall(liveTrackedCall.id)}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100"
                    >
                      <PhoneOff className="w-3.5 h-3.5" />
                      Terminate Active Phone Call ({liveTrackedCall.status})
                    </button>
                  )}
              </div>
            </form>
          )}
        </div>

        {/* Right Panel: Live Transcript, Tool Trace & Supervisor Whisper */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col h-[580px]">
          <div className="flex items-center justify-between pb-4 border-b border-slate-200 shrink-0">
            <div>
              <div className="text-xs font-medium text-slate-500">
                Real-Time Conversation & Tool Trace
              </div>
              <div className="text-sm font-semibold text-slate-900 mt-0.5 flex items-center gap-2">
                {liveTrackedCall ? (
                  <>
                    <span>{liveTrackedCall.agentName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-xs text-slate-500">
                      {liveTrackedCall.callSid}
                    </span>
                  </>
                ) : (
                  <span>Awaiting active call session</span>
                )}
              </div>
            </div>
            {liveTrackedCall && (
              <div className="text-xs font-medium text-slate-600 font-mono tabular-nums">
                {liveTrackedCall.status} · {liveTrackedCall.toolCount} tools ·{' '}
                {liveTrackedCall.bargeInCount || 0} barge-ins
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto py-4 space-y-3">
            {!liveTrackedCall || liveTrackedCall.transcript.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-6">
                <p className="text-sm font-medium text-slate-700">No live transcript lines yet</p>
                <p className="text-xs text-slate-500 mt-1 max-w-md">
                  Select a Demo Scenario above or click &ldquo;Start Live Voice Call&rdquo; to speak with {selectedAgent?.name}. You can interrupt at any moment.
                </p>
              </div>
            ) : (
              liveTrackedCall.transcript.map((turn) => (
                <div
                  key={turn.id}
                  className={`p-3.5 rounded-lg border ${
                    turn.speaker === 'agent'
                      ? 'bg-slate-50 border-slate-200'
                      : turn.speaker === 'system'
                      ? 'bg-blue-50/50 border-blue-200'
                      : turn.speaker === 'supervisor'
                      ? 'bg-amber-50/60 border-amber-200'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                    <span className="font-semibold text-slate-800">
                      {turn.speaker === 'agent'
                        ? liveTrackedCall.agentName
                        : turn.speaker === 'system'
                        ? 'Autonomous Tool Execution'
                        : turn.speaker === 'supervisor'
                        ? 'Supervisor Live Whisper (Silent)'
                        : 'Caller'}
                    </span>
                    <span className="font-mono tabular-nums">
                      {new Date(turn.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="text-sm text-slate-800 leading-relaxed">{turn.text}</p>
                  {turn.toolCall && (
                    <div className="mt-2 pt-2 border-t border-blue-200/70 text-xs font-mono text-slate-700 flex items-start gap-2">
                      <Wrench className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                      <div className="min-w-0 overflow-x-auto">
                        <span className="font-semibold text-blue-800">{turn.toolCall.name}</span>
                        <span className="text-slate-500">
                          ({JSON.stringify(turn.toolCall.args)}) → {JSON.stringify(turn.toolCall.result)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}
            <div ref={transcriptBottomRef} />
          </div>

          {/* Supervisor Whisper + Caller Text Bar */}
          <div className="pt-4 border-t border-slate-200 space-y-2.5 shrink-0">
            {isTrackedCallLive && (
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-600 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={whisperText}
                    onChange={(e) => setWhisperText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void sendSupervisorWhisper();
                      }
                    }}
                    placeholder="Supervisor Live Whisper (silent guidance to agent mid-call)..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-amber-50/40 border border-amber-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <button
                  type="button"
                  disabled={whisperSending || !whisperText.trim()}
                  onClick={sendSupervisorWhisper}
                  className="px-3 py-1.5 text-xs font-semibold text-amber-900 bg-amber-100 border border-amber-200 rounded-lg hover:bg-amber-200 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  {whisperSending ? 'Sending...' : 'Whisper'}
                </button>
              </div>
            )}

            {channelMode === 'browser' && (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  disabled={callState !== 'connected'}
                  value={textUtterance}
                  onChange={(e) => setTextUtterance(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      sendTextToCall();
                    }
                  }}
                  placeholder={
                    callState === 'connected'
                      ? 'Speak into your mic or send a typed caller message...'
                      : 'Start a live call to speak or send test utterances'
                  }
                  className="flex-1 px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-50"
                />
                <button
                  type="button"
                  disabled={callState !== 'connected' || !textUtterance.trim()}
                  onClick={() => sendTextToCall()}
                  className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Live Field Sites Telemetry Strip synced with Voice Tool Calls */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Live Field Sites Status (Real-Time Voice Sync)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Watch Site-4 or any site update instantaneously when the agent runs dispatchFieldCrew mid-call.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenDispatch}
            className="text-xs font-medium text-blue-600 hover:text-blue-800 whitespace-nowrap"
          >
            Open Dispatch Board
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {sites.map((site) => (
            <div
              key={site.id}
              className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono font-semibold text-slate-900">
                  {site.code}
                </span>
                {site.status === 'crew_dispatched' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700">
                    <Truck className="w-3.5 h-3.5" />
                    Dispatched
                  </span>
                ) : site.status === 'degraded' || site.status === 'critical' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {site.status}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Nominal
                  </span>
                )}
              </div>
              <div className="text-xs font-medium text-slate-800 truncate">{site.name}</div>
              <div className="text-xs text-slate-500 truncate">
                {site.assignedCrew
                  ? `${site.assignedCrew} · ETA ${site.etaMinutes || 18}m`
                  : site.lastIncident}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
