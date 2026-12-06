import React, { useState } from 'react';
import { Check, Plus, Save } from 'lucide-react';
import type { AgentLanguage, AgentVoice, ToolKey, VoiceAgent } from '../shared/types';

interface AgentFleetViewProps {
  agents: VoiceAgent[];
  onAgentSaved: () => void;
  onTestAgent: (agentId: string) => void;
}

const VOICES: { id: AgentVoice; desc: string }[] = [
  { id: 'Zephyr', desc: 'Warm, calm & empathetic' },
  { id: 'Kore', desc: 'Crisp, executive & steady' },
  { id: 'Fenrir', desc: 'Grounded, direct & dependable' },
  { id: 'Puck', desc: 'Friendly & conversational' },
  { id: 'Charon', desc: 'Measured & authoritative' },
];

const LANGUAGES: { id: AgentLanguage; label: string }[] = [
  { id: 'multilingual', label: 'Multilingual (Auto English / Hindi / Spanish)' },
  { id: 'en-US', label: 'English (US)' },
  { id: 'hi-IN', label: 'Hindi / Hinglish (IN)' },
  { id: 'es-ES', label: 'Spanish (ES)' },
];

const ALL_TOOLS: { id: ToolKey; label: string; desc: string }[] = [
  { id: 'dispatchFieldCrew', label: 'Field Crew Dispatch', desc: 'Log site outages & assign technician crews' },
  { id: 'lookupCustomerAccount', label: 'Customer & Order Lookup', desc: 'Query CRM profiles & order tracking' },
  { id: 'scheduleAppointment', label: 'Schedule Appointment', desc: 'Book or reschedule time slots' },
  { id: 'createSupportTicket', label: 'Create Support Ticket', desc: 'Log structured priority tickets' },
  { id: 'updateOrderDelivery', label: 'Update Order Delivery', desc: 'Reroute or update shipment instructions' },
  { id: 'escalateToHuman', label: 'Human Escalation & Warm Transfer', desc: 'Log handoff brief or transfer PSTN call' },
  { id: 'sendSmsConfirmation', label: 'Twilio SMS Confirmation', desc: 'Send follow-up confirmation SMS' },
];

export const AgentFleetView: React.FC<AgentFleetViewProps> = ({
  agents,
  onAgentSaved,
  onTestAgent,
}) => {
  const [editingId, setEditingId] = useState<string>(agents[0]?.id || 'new');
  const current = agents.find((a) => a.id === editingId);

  const [name, setName] = useState(current?.name || '');
  const [title, setTitle] = useState(current?.title || '');
  const [department, setDepartment] = useState(current?.department || '');
  const [voiceName, setVoiceName] = useState<AgentVoice>(current?.voiceName || 'Zephyr');
  const [language, setLanguage] = useState<AgentLanguage>(current?.language || 'multilingual');
  const [greetingMessage, setGreetingMessage] = useState(current?.greetingMessage || '');
  const [systemInstruction, setSystemInstruction] = useState(current?.systemInstruction || '');
  const [knowledgeBase, setKnowledgeBase] = useState(current?.knowledgeBase || '');
  const [toolsEnabled, setToolsEnabled] = useState<ToolKey[]>(current?.toolsEnabled || ['lookupCustomerAccount']);
  const [isDefault, setIsDefault] = useState<boolean>(Boolean(current?.isDefault));
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const loadAgent = (agent: VoiceAgent) => {
    setEditingId(agent.id);
    setName(agent.name);
    setTitle(agent.title);
    setDepartment(agent.department);
    setVoiceName(agent.voiceName);
    setLanguage(agent.language);
    setGreetingMessage(agent.greetingMessage);
    setSystemInstruction(agent.systemInstruction);
    setKnowledgeBase(agent.knowledgeBase || '');
    setToolsEnabled(agent.toolsEnabled);
    setIsDefault(Boolean(agent.isDefault));
    setSavedNotice(false);
  };

  const startNewAgent = () => {
    setEditingId('new');
    setName('');
    setTitle('Customer Voice Specialist');
    setDepartment('Operations');
    setVoiceName('Zephyr');
    setLanguage('multilingual');
    setGreetingMessage('Hello, thank you for calling VoxOps AI. How can I help you today?');
    setSystemInstruction('Speak concisely like a helpful human phone specialist. Use available tools whenever needed.');
    setKnowledgeBase('SLA POLICY:\n- Acknowledge caller intent within 1 sentence.\n- Verify account or site ID before confirming mutations.');
    setToolsEnabled(['lookupCustomerAccount', 'createSupportTicket', 'escalateToHuman']);
    setIsDefault(false);
    setSavedNotice(false);
  };

  const toggleTool = (tool: ToolKey) => {
    setToolsEnabled((prev) =>
      prev.includes(tool) ? prev.filter((t) => t !== tool) : [...prev, tool]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);

    try {
      const endpoint = editingId === 'new' ? '/api/agents' : `/api/agents/${editingId}`;
      const method = editingId === 'new' ? 'POST' : 'PUT';
      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          title,
          department,
          voiceName,
          language,
          greetingMessage,
          systemInstruction,
          knowledgeBase,
          toolsEnabled,
          isDefault,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setEditingId(data.agent.id);
        setSavedNotice(true);
        onAgentSaved();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Voice Agent Fleet</h2>
          <p className="text-sm text-slate-600 mt-1">
            Configure voice personas, multilingual routing, system prompts, and autonomous CRM tool permissions.
          </p>
        </div>
        <button
          type="button"
          onClick={startNewAgent}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 self-start"
        >
          <Plus className="w-4 h-4" />
          New Voice Agent
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Agent List */}
        <div className="lg:col-span-4 space-y-2">
          {agents.map((agent) => (
            <button
              key={agent.id}
              type="button"
              onClick={() => loadAgent(agent)}
              className={`w-full text-left p-4 rounded-xl border transition-colors ${
                editingId === agent.id
                  ? 'bg-white border-blue-600 ring-1 ring-blue-600'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm text-slate-900">{agent.name}</span>
                <span className="text-xs font-mono text-slate-500">{agent.voiceName}</span>
              </div>
              <div className="text-xs text-slate-600 mt-1">{agent.title}</div>
              <div className="text-xs text-slate-400 mt-1.5">
                {agent.department} · {agent.language} {agent.isDefault ? '· Inbound Default' : ''}
              </div>
            </button>
          ))}
        </div>

        {/* Agent Editor */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between pb-4 border-b border-slate-200">
            <h3 className="text-base font-semibold text-slate-900">
              {editingId === 'new' ? 'Create New Voice Agent' : `Configure ${name || 'Agent'}`}
            </h3>
            {editingId !== 'new' && (
              <button
                type="button"
                onClick={() => onTestAgent(editingId)}
                className="text-xs font-medium text-blue-600 hover:text-blue-800 whitespace-nowrap"
              >
                Open in Live Voice Studio
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Agent Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Priya"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Role Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Department</label>
              <input
                type="text"
                required
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Voice Persona</label>
              <select
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value as AgentVoice)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.id} — {v.desc}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Language Mode</label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as AgentLanguage)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Opening Greeting</label>
            <input
              type="text"
              required
              value={greetingMessage}
              onChange={(e) => setGreetingMessage(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              System Instructions & Guardrails
            </label>
            <textarea
              rows={4}
              required
              value={systemInstruction}
              onChange={(e) => setSystemInstruction(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Operational SOP & Policy Knowledge Base
            </label>
            <textarea
              rows={4}
              value={knowledgeBase}
              onChange={(e) => setKnowledgeBase(e.target.value)}
              placeholder="Paste SLA windows, escalation rules, pricing/refund limits, or crew rosters..."
              className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-2">
              Authorized Autonomous Tools
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {ALL_TOOLS.map((tool) => {
                const enabled = toolsEnabled.includes(tool.id);
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => toggleTool(tool.id)}
                    className={`text-left p-3 rounded-lg border transition-colors flex items-start gap-2.5 ${
                      enabled
                        ? 'bg-blue-50/50 border-blue-200 text-slate-900'
                        : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded border mt-0.5 flex items-center justify-center shrink-0 ${
                        enabled ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300'
                      }`}
                    >
                      {enabled && <Check className="w-3 h-3" />}
                    </div>
                    <div>
                      <div className="text-xs font-semibold">{tool.label}</div>
                      <div className="text-xs text-slate-500 mt-0.5">{tool.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-slate-200">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              Route inbound Twilio phone calls to this agent by default
            </label>

            <div className="flex items-center gap-3">
              {savedNotice && <span className="text-xs font-medium text-emerald-700">Saved</span>}
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Saving...' : 'Save Configuration'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
