import React, { useState } from 'react';
import { Calendar, Ticket, Truck, UserCheck, MessageSquare, Wrench, Plus } from 'lucide-react';
import type { ActionType, CustomerRecord, OpsActionRecord } from '../shared/types';

interface ActionLedgerViewProps {
  actions: OpsActionRecord[];
  customers: CustomerRecord[];
}

export const ActionLedgerView: React.FC<ActionLedgerViewProps> = ({ actions, customers }) => {
  const [typeFilter, setTypeFilter] = useState<'all' | ActionType>('all');
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custEmail, setCustEmail] = useState('');
  const [custTier, setCustTier] = useState('Enterprise SLA');
  const [custOrderId, setCustOrderId] = useState('');
  const [custOrderStatus, setCustOrderStatus] = useState('Processing at hub');
  const [savingCust, setSavingCust] = useState(false);

  const filtered = actions.filter((a) => (typeFilter === 'all' ? true : a.type === typeFilter));

  const countsByType: { type: ActionType; label: string; count: number }[] = [
    { type: 'dispatch', label: 'Field Dispatches', count: actions.filter((a) => a.type === 'dispatch').length },
    { type: 'appointment', label: 'Bookings', count: actions.filter((a) => a.type === 'appointment').length },
    { type: 'order_update', label: 'Order Updates', count: actions.filter((a) => a.type === 'order_update').length },
    { type: 'ticket', label: 'Tickets', count: actions.filter((a) => a.type === 'ticket').length },
    { type: 'escalation', label: 'Escalations', count: actions.filter((a) => a.type === 'escalation').length },
    { type: 'sms_followup', label: 'SMS Alerts', count: actions.filter((a) => a.type === 'sms_followup').length },
  ];
  const maxCount = Math.max(1, ...countsByType.map((c) => c.count));

  const handleAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!custName.trim() || !custPhone.trim()) return;
    setSavingCust(true);
    try {
      const res = await fetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: custName,
          phone: custPhone,
          email: custEmail,
          accountTier: custTier,
          recentOrderId: custOrderId,
          recentOrderStatus: custOrderStatus,
        }),
      });
      if (res.ok) {
        setCustName('');
        setCustPhone('');
        setCustEmail('');
        setCustOrderId('');
        setShowAddCustomer(false);
      }
    } finally {
      setSavingCust(false);
    }
  };

  const renderIcon = (type: ActionType) => {
    switch (type) {
      case 'dispatch':
        return <Wrench className="w-4 h-4 text-blue-600 shrink-0" />;
      case 'appointment':
        return <Calendar className="w-4 h-4 text-blue-600 shrink-0" />;
      case 'ticket':
        return <Ticket className="w-4 h-4 text-amber-600 shrink-0" />;
      case 'order_update':
        return <Truck className="w-4 h-4 text-emerald-600 shrink-0" />;
      case 'escalation':
        return <UserCheck className="w-4 h-4 text-red-600 shrink-0" />;
      case 'sms_followup':
        return <MessageSquare className="w-4 h-4 text-slate-600 shrink-0" />;
    }
  };

  return (
    <div className="space-y-8">
      <div className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">Autonomous Action Ledger</h2>
            <p className="text-sm text-slate-600 mt-1">
              Every field crew dispatched, appointment booked, support ticket logged, order rerouted, and human handoff triggered live during phone calls.
            </p>
          </div>

          <div className="inline-flex items-center p-1 bg-slate-100 border border-slate-200 rounded-lg overflow-x-auto max-w-full">
            {(
              [
                ['all', 'All'],
                ['dispatch', 'Dispatches'],
                ['appointment', 'Bookings'],
                ['ticket', 'Tickets'],
                ['order_update', 'Orders'],
                ['escalation', 'Escalations'],
                ['sms_followup', 'SMS'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTypeFilter(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  typeFilter === key
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Real Outcome Distribution Bar Strip */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500 mb-3">
            Recorded Tool Executions Breakdown
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            {countsByType.map((item) => (
              <div key={item.type} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 truncate">{item.label}</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {item.count}
                  </span>
                </div>
                <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-slate-900 rounded-full"
                    style={{ width: `${Math.round((item.count / maxCount) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Customer / Site</th>
                  <th className="py-3 px-4">Details</th>
                  <th className="py-3 px-4">Agent</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-slate-500">
                      No actions recorded under this filter yet.
                    </td>
                  </tr>
                ) : (
                  filtered.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2.5">
                          {renderIcon(item.type)}
                          <span className="font-medium text-slate-900 text-xs">{item.title}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="text-xs font-medium text-slate-900">{item.customerName}</div>
                        <div className="text-xs font-mono text-slate-500">{item.customerPhone}</div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 max-w-md">
                        {item.details}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-medium text-slate-800">
                        {item.agentName}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-medium">
                        <span
                          className={
                            item.status === 'escalated'
                              ? 'text-red-700'
                              : item.status === 'open'
                              ? 'text-amber-700'
                              : item.status === 'dispatched'
                              ? 'text-blue-700'
                              : 'text-emerald-700'
                          }
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right text-xs font-mono text-slate-500 tabular-nums">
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

      {/* Live CRM Customer Directory queried by Voice Agents */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Connected CRM & Order Directory
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Voice agents query and update these profiles in real time. Add your own test customer or order ID below.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddCustomer((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 self-start"
          >
            <Plus className="w-3.5 h-3.5" />
            {showAddCustomer ? 'Cancel' : 'Add Customer / Order'}
          </button>
        </div>

        {showAddCustomer && (
          <form
            onSubmit={handleAddCustomer}
            className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-3 gap-4"
          >
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={custName}
                onChange={(e) => setCustName(e.target.value)}
                placeholder="e.g., Rohan Verma"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone (E.164)</label>
              <input
                type="tel"
                required
                value={custPhone}
                onChange={(e) => setCustPhone(e.target.value)}
                placeholder="+919876543210"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Order ID</label>
              <input
                type="text"
                value={custOrderId}
                onChange={(e) => setCustOrderId(e.target.value)}
                placeholder="ORD-5520"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
              <input
                type="email"
                value={custEmail}
                onChange={(e) => setCustEmail(e.target.value)}
                placeholder="rohan@company.com"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Account Tier</label>
              <input
                type="text"
                value={custTier}
                onChange={(e) => setCustTier(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
              />
            </div>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label className="block text-xs font-medium text-slate-700 mb-1">Order Status</label>
                <input
                  type="text"
                  value={custOrderStatus}
                  onChange={(e) => setCustOrderStatus(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={savingCust}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 whitespace-nowrap"
              >
                {savingCust ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        )}

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Phone</th>
                  <th className="py-3 px-4">Order ID</th>
                  <th className="py-3 px-4">Order Status</th>
                  <th className="py-3 px-4">Next Appointment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{c.name}</div>
                      <div className="text-slate-500">{c.accountTier}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700 tabular-nums">{c.phone}</td>
                    <td className="py-3 px-4 font-mono font-medium text-blue-700">
                      {c.recentOrderId}
                    </td>
                    <td className="py-3 px-4 text-slate-700">{c.recentOrderStatus}</td>
                    <td className="py-3 px-4 font-mono text-slate-600 tabular-nums">
                      {c.appointmentDate || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
