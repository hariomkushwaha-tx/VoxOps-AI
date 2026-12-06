import React, { useState } from 'react';
import { CheckCircle2, AlertTriangle, Truck, Wrench, RotateCcw } from 'lucide-react';
import type { FieldSite, OpsActionRecord } from '../shared/types';

interface DispatchBoardViewProps {
  sites: FieldSite[];
  actions: OpsActionRecord[];
  onStartDispatchCall: (agentId: string, brief: string) => void;
}

export const DispatchBoardView: React.FC<DispatchBoardViewProps> = ({
  sites,
  actions,
  onStartDispatchCall,
}) => {
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const dispatchesAndEscalations = actions.filter(
    (a) => a.type === 'dispatch' || a.type === 'escalation' || a.type === 'ticket'
  );

  const resolveSite = async (siteId: string) => {
    setResolvingId(siteId);
    try {
      await fetch(`/api/sites/${siteId}/resolve`, { method: 'POST' });
    } finally {
      setResolvingId(null);
    }
  };

  const renderSiteStatus = (site: FieldSite) => {
    if (site.status === 'crew_dispatched') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700">
          <Truck className="w-4 h-4 shrink-0" />
          Crew Dispatched
        </span>
      );
    }
    if (site.status === 'critical') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          Critical Alert
        </span>
      );
    }
    if (site.status === 'degraded') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          Degraded
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        Nominal
      </span>
    );
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">
            Field Service & Incident Dispatch Board
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Live infrastructure sites and active dispatch queue updated autonomously during inbound and outbound voice calls.
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            onStartDispatchCall(
              'agent-marcus',
              'Check Site-4 substation telemetry alert and coordinate technician crew dispatch.'
            )
          }
          className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 self-start"
        >
          Call Field Copilot for Site-4
        </button>
      </div>

      {/* Live Field Sites Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {sites.map((site) => (
          <div
            key={site.id}
            className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-mono text-slate-500">
                  {site.code} · {site.region}
                </div>
                <h3 className="text-base font-semibold text-slate-900 mt-0.5">{site.name}</h3>
              </div>
              {renderSiteStatus(site)}
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1.5">
              <div className="font-medium text-slate-900">Latest Status Report</div>
              <p>{site.lastIncident || 'All systems operating normally.'}</p>
              {site.assignedCrew && (
                <div className="pt-1.5 border-t border-slate-200 flex items-center justify-between font-mono text-slate-800 tabular-nums">
                  <span>Crew: {site.assignedCrew}</span>
                  {typeof site.etaMinutes === 'number' && <span>ETA: {site.etaMinutes}m</span>}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
              <span className="font-mono tabular-nums">
                Updated{' '}
                {new Date(site.updatedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
              {site.status !== 'nominal' && (
                <button
                  type="button"
                  disabled={resolvingId === site.id}
                  onClick={() => resolveSite(site.id)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {resolvingId === site.id ? 'Clearing...' : 'Mark Resolved'}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Live Dispatch & Escalation Queue */}
      <div className="space-y-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            Active Incident Tickets & Escalation Queue
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Automatically populated whenever voice agents invoke dispatchFieldCrew, createSupportTicket, or escalateToHuman.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Dispatch / Ticket</th>
                  <th className="py-3 px-4">Target / Caller</th>
                  <th className="py-3 px-4">Operational Details</th>
                  <th className="py-3 px-4">Agent</th>
                  <th className="py-3 px-4 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {dispatchesAndEscalations.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      No active incidents or dispatches yet. Report a site outage in Live Call Studio to trigger an instant dispatch.
                    </td>
                  </tr>
                ) : (
                  dispatchesAndEscalations.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="py-3.5 px-4 font-medium text-slate-900">
                        <div className="flex items-center gap-2">
                          <Wrench className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                          <span>{item.title}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-medium text-slate-900">{item.customerName}</div>
                        <div className="font-mono text-slate-500">{item.customerPhone}</div>
                      </td>
                      <td className="py-3.5 px-4 text-slate-700 max-w-md">{item.details}</td>
                      <td className="py-3.5 px-4 font-medium text-slate-800">{item.agentName}</td>
                      <td className="py-3.5 px-4 text-right font-mono text-slate-500 tabular-nums">
                        {new Date(item.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
