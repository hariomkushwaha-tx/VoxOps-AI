import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  PhoneCall,
  Users,
  History,
  ClipboardList,
  Settings2,
  MapPin,
  Menu,
  X,
} from 'lucide-react';
import type {
  CallSession,
  CustomerRecord,
  FieldSite,
  OpsActionRecord,
  OpsDashboardState,
  TranscriptTurn,
  VoiceAgent,
} from './shared/types';
import { LiveVoiceStudio } from './components/LiveVoiceStudio';
import { DispatchBoardView } from './components/DispatchBoardView';
import { AgentFleetView } from './components/AgentFleetView';
import { CallHistoryView } from './components/CallHistoryView';
import { ActionLedgerView } from './components/ActionLedgerView';
import { TwilioSetupView } from './components/TwilioSetupView';

type NavTab = 'studio' | 'dispatch' | 'agents' | 'history' | 'actions' | 'setup';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('studio');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState<string>('agent-marcus');
  const [prefilledBrief, setPrefilledBrief] = useState<string>('');
  const [wsConnected, setWsConnected] = useState(false);
  const [state, setState] = useState<OpsDashboardState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const fetchState = useCallback(async () => {
    try {
      const res = await fetch('/api/state');
      if (!res.ok) throw new Error('Failed to load VoxOps state');
      const data: OpsDashboardState = await res.json();
      setState(data);
      setLoadError(null);
      if (data.agents.length > 0) {
        setSelectedAgentId((prev) =>
          data.agents.some((a) => a.id === prev) ? prev : data.agents[0].id
        );
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach server');
    }
  }, []);

  useEffect(() => {
    void fetchState();
  }, [fetchState]);

  useEffect(() => {
    let closedByUnmount = false;
    let ws: WebSocket | null = null;

    const connectOpsWs = () => {
      if (closedByUnmount) return;
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${window.location.host}/api/ops/ws`);

      ws.onopen = () => {
        setWsConnected(true);
        void fetchState();
      };

      ws.onmessage = (event) => {
        try {
          const { event: evtName, payload } = JSON.parse(event.data);
          setState((prev) => {
            if (!prev) return prev;

            if (evtName === 'call:started') {
              const newCall = payload as CallSession;
              if (prev.calls.some((c) => c.id === newCall.id)) return prev;
              return { ...prev, calls: [newCall, ...prev.calls] };
            }

            if (evtName === 'call:updated') {
              const updated = payload as CallSession;
              return {
                ...prev,
                calls: prev.calls.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)),
              };
            }

            if (evtName === 'call:transcript') {
              const { callId, turn, mode } = payload as {
                callId: string;
                turn: TranscriptTurn;
                mode: 'new' | 'append';
              };
              return {
                ...prev,
                calls: prev.calls.map((c) => {
                  if (c.id !== callId) return c;
                  if (mode === 'append') {
                    const exists = c.transcript.some((t) => t.id === turn.id);
                    if (exists) {
                      return {
                        ...c,
                        transcript: c.transcript.map((t) => (t.id === turn.id ? turn : t)),
                      };
                    }
                  }
                  if (c.transcript.some((t) => t.id === turn.id)) return c;
                  return {
                    ...c,
                    transcript: [...c.transcript, turn],
                    toolCount: turn.toolCall ? c.toolCount + 1 : c.toolCount,
                  };
                }),
              };
            }

            if (evtName === 'action:created') {
              const action = payload as OpsActionRecord;
              if (prev.actions.some((a) => a.id === action.id)) return prev;
              return { ...prev, actions: [action, ...prev.actions] };
            }

            if (evtName === 'site:updated') {
              const site = payload as FieldSite;
              const exists = prev.sites.some((s) => s.id === site.id);
              return {
                ...prev,
                sites: exists
                  ? prev.sites.map((s) => (s.id === site.id ? site : s))
                  : [...prev.sites, site],
              };
            }

            if (evtName === 'agent:updated') {
              const agent = payload as VoiceAgent;
              const exists = prev.agents.some((a) => a.id === agent.id);
              return {
                ...prev,
                agents: exists
                  ? prev.agents.map((a) => (a.id === agent.id ? agent : a))
                  : [...prev.agents, agent],
              };
            }

            if (evtName === 'customer:created') {
              const cust = payload as CustomerRecord;
              if (prev.customers.some((c) => c.id === cust.id)) return prev;
              return { ...prev, customers: [cust, ...prev.customers] };
            }

            if (evtName === 'customer:updated') {
              const cust = payload as CustomerRecord;
              return {
                ...prev,
                customers: prev.customers.map((c) => (c.id === cust.id ? cust : c)),
              };
            }

            return prev;
          });
        } catch {
          // ignore malformed event
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByUnmount) {
          reconnectTimerRef.current = window.setTimeout(connectOpsWs, 2500);
        }
      };
    };

    connectOpsWs();

    return () => {
      closedByUnmount = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      ws?.close();
    };
  }, [fetchState]);

  const navItems: { id: NavTab; label: string; icon: React.ReactNode }[] = [
    { id: 'studio', label: 'Live Call Studio', icon: <PhoneCall className="w-4 h-4" /> },
    { id: 'dispatch', label: 'Dispatch Board', icon: <MapPin className="w-4 h-4" /> },
    { id: 'agents', label: 'Agent Fleet', icon: <Users className="w-4 h-4" /> },
    { id: 'history', label: 'Call History', icon: <History className="w-4 h-4" /> },
    { id: 'actions', label: 'Action Ledger', icon: <ClipboardList className="w-4 h-4" /> },
    { id: 'setup', label: 'Twilio Setup', icon: <Settings2 className="w-4 h-4" /> },
  ];

  const activeCallsCount =
    state?.calls.filter((c) => c.status === 'in-progress' || c.status === 'ringing').length || 0;

  const activeSiteAlerts =
    state?.sites.filter((s) => s.status !== 'nominal').length || 0;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Left Sidebar */}
      <aside
        className={`${
          mobileMenuOpen ? 'fixed inset-0 z-40 flex' : 'hidden'
        } lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200`}
      >
        <div className="w-64 bg-white h-full flex flex-col justify-between p-5 border-r border-slate-200 lg:border-r-0">
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <a
                href="#studio"
                onClick={(e) => {
                  e.preventDefault();
                  setActiveTab('studio');
                }}
                className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
              >
                VoxOps AI
              </a>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="space-y-1">
              {navItems.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      {item.icon}
                      {item.label}
                    </span>
                    {item.id === 'dispatch' && state && activeSiteAlerts > 0 && (
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          isActive ? 'text-amber-300' : 'text-amber-700'
                        }`}
                      >
                        {activeSiteAlerts}
                      </span>
                    )}
                    {item.id === 'history' && state && (
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          isActive ? 'text-slate-300' : 'text-slate-400'
                        }`}
                      >
                        {state.calls.length}
                      </span>
                    )}
                    {item.id === 'actions' && state && (
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          isActive ? 'text-slate-300' : 'text-slate-400'
                        }`}
                      >
                        {state.actions.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Real Connection Summary */}
          <div className="pt-4 border-t border-slate-200 space-y-2 text-xs text-slate-600">
            <div className="flex items-center justify-between">
              <span>Ops Sync</span>
              <span className={wsConnected ? 'text-emerald-700 font-medium' : 'text-amber-700'}>
                {wsConnected ? 'Connected' : 'Reconnecting'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Twilio PSTN</span>
              <span
                className={
                  state?.telephony.twilioConfigured
                    ? 'text-emerald-700 font-medium'
                    : 'text-slate-500'
                }
              >
                {state?.telephony.twilioConfigured ? 'Ready' : 'Sandbox'}
              </span>
            </div>
            <div className="flex items-center justify-between tabular-nums">
              <span>Active Calls</span>
              <span className="font-mono font-semibold text-slate-900">{activeCallsCount}</span>
            </div>
          </div>
        </div>
        {mobileMenuOpen && (
          <div
            className="flex-1 bg-slate-900/30 lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          />
        )}
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 -ml-1.5 text-slate-600 hover:text-slate-900"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-500 truncate">
              <span className="text-slate-900 font-medium">VoxOps</span>
              <span className="mx-2" aria-hidden="true">/</span>
              <span>{navItems.find((i) => i.id === activeTab)?.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('studio')}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
            >
              Open Voice Studio
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 lg:p-8 max-w-6xl w-full mx-auto">
          {loadError ? (
            <div className="bg-white border border-red-200 rounded-xl p-6 text-sm text-red-800">
              {loadError}
            </div>
          ) : !state ? (
            <div className="space-y-4">
              <div className="h-10 bg-slate-200/70 rounded-lg w-64 animate-pulse" />
              <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
                <div className="p-4">
                  <div className="text-xs text-slate-500">Total Voice Calls</div>
                  <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
                    {state.calls.length}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-xs text-slate-500">Live Active Sessions</div>
                  <div className="text-2xl font-semibold text-blue-600 font-mono tabular-nums mt-1">
                    {activeCallsCount}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-xs text-slate-500">Autonomous Actions</div>
                  <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
                    {state.actions.length}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-xs text-slate-500">Field Site Alerts</div>
                  <div className="text-2xl font-semibold text-amber-700 font-mono tabular-nums mt-1">
                    {activeSiteAlerts}
                  </div>
                </div>
              </div>

              {activeTab === 'studio' && (
                <LiveVoiceStudio
                  agents={state.agents}
                  calls={state.calls}
                  sites={state.sites}
                  customers={state.customers}
                  telephony={state.telephony}
                  selectedAgentId={selectedAgentId}
                  initialTaskBrief={prefilledBrief}
                  onSelectAgent={setSelectedAgentId}
                  onOpenSetup={() => setActiveTab('setup')}
                  onOpenDispatch={() => setActiveTab('dispatch')}
                />
              )}

              {activeTab === 'dispatch' && (
                <DispatchBoardView
                  sites={state.sites}
                  actions={state.actions}
                  onStartDispatchCall={(agentId, brief) => {
                    setSelectedAgentId(agentId);
                    setPrefilledBrief(brief);
                    setActiveTab('studio');
                  }}
                />
              )}

              {activeTab === 'agents' && (
                <AgentFleetView
                  agents={state.agents}
                  onAgentSaved={fetchState}
                  onTestAgent={(agentId) => {
                    setSelectedAgentId(agentId);
                    setActiveTab('studio');
                  }}
                />
              )}

              {activeTab === 'history' && <CallHistoryView calls={state.calls} />}

              {activeTab === 'actions' && (
                <ActionLedgerView actions={state.actions} customers={state.customers} />
              )}

              {activeTab === 'setup' && <TwilioSetupView telephony={state.telephony} />}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
