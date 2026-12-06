import React, { useState } from 'react';
import {
  Search,
  PhoneIncoming,
  PhoneOutgoing,
  Mic,
  Wrench,
  Clock,
  Download,
  CheckCircle2,
} from 'lucide-react';
import type { CallSession } from '../shared/types';

interface CallHistoryViewProps {
  calls: CallSession[];
}

export const CallHistoryView: React.FC<CallHistoryViewProps> = ({ calls }) => {
  const [filter, setFilter] = useState<'all' | 'twilio' | 'browser'>('all');
  const [search, setSearch] = useState('');
  const [selectedCallId, setSelectedCallId] = useState<string>(calls[0]?.id || '');

  const filteredCalls = calls.filter((c) => {
    if (filter === 'twilio' && c.channel === 'browser_voice') return false;
    if (filter === 'browser' && c.channel !== 'browser_voice') return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      c.agentName.toLowerCase().includes(q) ||
      c.fromNumber.toLowerCase().includes(q) ||
      c.toNumber.toLowerCase().includes(q) ||
      c.callSid.toLowerCase().includes(q) ||
      (c.summary || '').toLowerCase().includes(q)
    );
  });

  const activeCall =
    filteredCalls.find((c) => c.id === selectedCallId) || filteredCalls[0] || null;

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const downloadCallReport = (call: CallSession) => {
    const lines = [
      `# VoxOps AI Call Report — ${call.callSid}`,
      ``,
      `- **Agent**: ${call.agentName}`,
      `- **Channel**: ${call.channel}`,
      `- **Direction**: ${call.direction}`,
      `- **From / To**: ${call.fromNumber} -> ${call.toNumber}`,
      `- **Status**: ${call.status} (${call.resolutionStatus || 'completed'})`,
      `- **Sentiment**: ${call.sentiment}`,
      `- **Duration**: ${formatDuration(call.durationSec)}`,
      `- **Tools Executed**: ${call.toolCount}`,
      `- **Barge-Ins Handled**: ${call.bargeInCount || 0}`,
      ``,
      `## Summary`,
      call.summary || 'No summary generated.',
      ``,
      `## Action Items`,
      ...(call.actionItems?.length
        ? call.actionItems.map((item) => `- ${item}`)
        : ['- None recorded']),
      ``,
      `## Transcript`,
      ...call.transcript.map(
        (t) => `- **${t.speaker.toUpperCase()}** (${new Date(t.timestamp).toLocaleTimeString()}): ${t.text}`
      ),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `voxops-${call.callSid}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Call History & Action Reports</h2>
          <p className="text-sm text-slate-600 mt-1">
            Inspect PSTN phone calls and browser sessions with transcripts, barge-in metrics, and post-call action items.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search caller, SID, or agent..."
              className="pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 w-56"
            />
          </div>

          <div className="inline-flex items-center p-1 bg-slate-100 border border-slate-200 rounded-lg">
            {(['all', 'twilio', 'browser'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filter === tab
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab === 'all' ? 'All Calls' : tab === 'twilio' ? 'Twilio PSTN' : 'Browser Mic'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filteredCalls.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <p className="text-sm font-medium text-slate-800">No calls match your filter</p>
          <p className="text-xs text-slate-500 mt-1">
            Start a session in Live Voice Studio or clear your search query to view records.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Channel & Parties</th>
                    <th className="py-3 px-4">Agent</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredCalls.map((call) => {
                    const isSelected = activeCall?.id === call.id;
                    return (
                      <tr
                        key={call.id}
                        onClick={() => setSelectedCallId(call.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-blue-50/50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2.5">
                            {call.channel === 'twilio_inbound' ? (
                              <PhoneIncoming className="w-4 h-4 text-emerald-600 shrink-0" />
                            ) : call.channel === 'twilio_outbound' ? (
                              <PhoneOutgoing className="w-4 h-4 text-blue-600 shrink-0" />
                            ) : (
                              <Mic className="w-4 h-4 text-slate-600 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="font-mono text-xs font-medium text-slate-900 truncate">
                                {call.direction === 'inbound' ? call.fromNumber : call.toNumber}
                              </div>
                              <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                                {new Date(call.startedAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}{' '}
                                · {call.toolCount} tools · {call.bargeInCount || 0} barge-ins
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-xs font-medium text-slate-800">
                          {call.agentName}
                        </td>
                        <td className="py-3.5 px-4 text-xs">
                          <span
                            className={`font-medium ${
                              call.status === 'escalated'
                                ? 'text-amber-700'
                                : call.status === 'failed'
                                ? 'text-red-700'
                                : call.status === 'in-progress' || call.status === 'ringing'
                                ? 'text-blue-700'
                                : 'text-emerald-700'
                            }`}
                          >
                            {call.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-700 tabular-nums">
                          {formatDuration(call.durationSec)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {activeCall && (
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="pb-4 border-b border-slate-200">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-mono truncate">{activeCall.callSid}</span>
                  <span className="inline-flex items-center gap-1 tabular-nums shrink-0">
                    <Clock className="w-3.5 h-3.5" />
                    {formatDuration(activeCall.durationSec)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 mt-1.5">
                  <h3 className="text-base font-semibold text-slate-900 truncate">
                    {activeCall.agentName} ·{' '}
                    {activeCall.direction === 'inbound'
                      ? activeCall.fromNumber
                      : activeCall.toNumber}
                  </h3>
                  <button
                    type="button"
                    onClick={() => downloadCallReport(activeCall)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export
                  </button>
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  {activeCall.channel.replace('_', ' ')} · Sentiment: {activeCall.sentiment} ·{' '}
                  {activeCall.bargeInCount || 0} interruptions handled
                </div>
              </div>

              {activeCall.summary && (
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
                  <div>
                    <div className="text-xs font-medium text-slate-500 mb-1">Post-Call Summary</div>
                    <p className="text-sm text-slate-800 leading-relaxed">{activeCall.summary}</p>
                  </div>

                  {activeCall.actionItems && activeCall.actionItems.length > 0 && (
                    <div className="pt-2.5 border-t border-slate-200">
                      <div className="text-xs font-medium text-slate-500 mb-1.5">Action Items</div>
                      <ul className="space-y-1">
                        {activeCall.actionItems.map((item, idx) => (
                          <li key={idx} className="text-xs text-slate-700 flex items-start gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                <div className="text-xs font-medium text-slate-500">Transcript Log</div>
                {activeCall.transcript.length === 0 ? (
                  <p className="text-xs text-slate-500">No transcript turns recorded.</p>
                ) : (
                  activeCall.transcript.map((turn) => (
                    <div
                      key={turn.id}
                      className="p-3 rounded-lg border border-slate-200 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between text-slate-500">
                        <span className="font-semibold text-slate-800">
                          {turn.speaker === 'agent'
                            ? activeCall.agentName
                            : turn.speaker === 'system'
                            ? 'Tool Execution'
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
                      <p className="text-slate-700 leading-relaxed">{turn.text}</p>
                      {turn.toolCall && (
                        <div className="pt-1.5 flex items-center gap-1.5 font-mono text-blue-800">
                          <Wrench className="w-3 h-3 shrink-0" />
                          <span>{turn.toolCall.name}</span>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
