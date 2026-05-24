'use client';

import React, { useEffect, useState, useRef, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import {
  ShieldCheck, Send, Loader2, User, Search, Bell, Clock,
  Plus, Trash2, Calendar, UserPlus, BarChart3, Zap,
  Megaphone, MessageSquare, ChevronRight, ToggleLeft,
  ToggleRight, TrendingUp, Users, CheckCircle, XCircle,
  X, Funnel
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';

const SOCKET_URL = 'http://localhost:3001';

// ===== TIPOS =====
type Chat       = { id: string; name: string; timestamp: number; unreadCount: number };
type Message    = { id: string; body: string; fromMe: boolean; timestamp: number; author?: string };
type Alert      = { id: string; message: string; scheduledAt: string; isRecurring: boolean; recurringInterval: string | null; isGlobal: boolean; contactId: string | null; status: string };
type Contact    = { id: string; name: string; funnelStage: string; createdAt: string };
type Campaign   = { id: string; name: string; messageText: string; scheduledAt: string; status: string };
type WorkflowStep = { id: string; order: number; delayDays: number; delayHours: number; messageText: string };
type Workflow   = { id: string; name: string; isActive: boolean; triggerEvent: string; steps: WorkflowStep[] };
type Metrics    = {
  contacts: { total: number; byStage: Array<{ funnelStage: string; _count: { id: number } }> };
  alerts: { total: number; active: number };
  campaigns: { total: number; pending: number; completed: number };
  messages: { sent: number; failed: number; deliveryRate: number };
};

const FUNNEL_LABELS: Record<string, { label: string; color: string }> = {
  LEAD:     { label: 'Lead',     color: 'bg-blue-100 text-blue-700' },
  PROSPECT: { label: 'Prospect', color: 'bg-yellow-100 text-yellow-700' },
  CUSTOMER: { label: 'Cliente',  color: 'bg-emerald-100 text-emerald-700' },
  VIP:      { label: 'VIP',      color: 'bg-purple-100 text-purple-700' },
  INACTIVE: { label: 'Inativo',  color: 'bg-gray-100 text-gray-500' },
};

type ViewMode = 'CHATS' | 'CAMPAIGNS' | 'WORKFLOWS' | 'METRICS';

export default function ChatPanel({ tenantId }: { tenantId: string }) {
  const [status, setStatus]           = useState<'DISCONNECTED' | 'CONNECTED'>('DISCONNECTED');
  const [qrCode, setQrCode]           = useState<string | null>(null);
  const [socket, setSocket]           = useState<Socket | null>(null);
  const [viewMode, setViewMode]       = useState<ViewMode>('CHATS');

  // Chats
  const [chats, setChats]             = useState<Chat[]>([]);
  const [activeChat, setActiveChat]   = useState<Chat | null>(null);
  const [messages, setMessages]       = useState<Message[]>([]);
  const [draft, setDraft]             = useState('');
  const [search, setSearch]           = useState('');

  // CRM
  const [contacts, setContacts]       = useState<Contact[]>([]);
  const [showCRMDrawer, setShowCRMDrawer] = useState(false);

  // Alertas
  const [alerts, setAlerts]           = useState<Alert[]>([]);
  const [showModal, setShowModal]     = useState(false);
  const [alertForm, setAlertForm]     = useState({ message: '', date: '', time: '', isRecurring: false, interval: 'DAILY' });

  // Campanhas
  const [campaigns, setCampaigns]         = useState<Campaign[]>([]);
  const [showCampaignForm, setShowCampaignForm] = useState(false);
  const [campaignForm, setCampaignForm]   = useState({ name: '', messageText: '', date: '', time: '' });

  // Workflows
  const [workflows, setWorkflows]         = useState<Workflow[]>([]);
  const [showWFForm, setShowWFForm]       = useState(false);
  const [wfForm, setWfForm]               = useState({ name: '', triggerEvent: 'MANUAL', steps: [{ delayDays: 0, delayHours: 0, messageText: '' }] });

  // Métricas
  const [metrics, setMetrics]             = useState<Metrics | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const headers = { 'x-tenant-id': tenantId };

  const api = useCallback(
    (path: string, opts?: RequestInit) =>
      fetch(`${SOCKET_URL}${path}`, { ...opts, headers: { 'Content-Type': 'application/json', ...headers, ...(opts?.headers || {}) } }),
    [tenantId]
  );

  const fetchAll = useCallback(async () => {
    const [a, c, wf, co, m] = await Promise.all([
      api('/api/alerts').then(r => r.json()).catch(() => []),
      api('/api/campaigns').then(r => r.json()).catch(() => []),
      api('/api/workflows').then(r => r.json()).catch(() => []),
      api('/api/contacts').then(r => r.json()).catch(() => []),
      api('/api/metrics').then(r => r.json()).catch(() => null),
    ]);
    setAlerts(a);
    setCampaigns(c);
    setWorkflows(wf);
    setContacts(co);
    setMetrics(m);
  }, [api]);

  useEffect(() => {
    const sock = io(SOCKET_URL, { query: { tenantId } });
    setSocket(sock);

    sock.on('status', (data) => {
      setStatus(data.status);
      setQrCode(data.qr ?? null);
      if (data.status === 'CONNECTED') {
        sock.emit('get_chats');
        fetchAll();
      }
    });

    sock.on('chats_data',   (d) => setChats(d));
    sock.on('messages_data', (d) => { setMessages(d.messages); setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 100); });
    sock.on('new_message',  (d) => {
      setActiveChat(curr => {
        if (curr?.id === d.chatId) setMessages(prev => [...prev, d.message]);
        return curr;
      });
    });
    sock.on('refresh_chats', () => sock.emit('get_chats'));

    return () => { sock.disconnect(); };
  }, []);

  // ===== HANDLERS =====
  const toggleContact = async () => {
    if (!activeChat) return;
    const compositeId = `${tenantId}_${activeChat.id}`;
    const exists = contacts.find(c => c.id === compositeId);
    if (exists) {
      await api(`/api/contacts/${activeChat.id}`, { method: 'DELETE' });
    } else {
      await api('/api/contacts', { method: 'POST', body: JSON.stringify({ id: activeChat.id, name: activeChat.name }) });
    }
    fetchAll();
  };

  const changeFunnel = async (stage: string) => {
    if (!activeChat) return;
    await api(`/api/contacts/${activeChat.id}/funnel`, { method: 'PATCH', body: JSON.stringify({ funnelStage: stage }) });
    fetchAll();
  };

  const createAlert = async (isGlobal: boolean) => {
    if (!alertForm.date || !alertForm.time || !alertForm.message) return alert('Preencha todos os campos!');
    await api('/api/alerts', {
      method: 'POST',
      body: JSON.stringify({
        message: alertForm.message,
        scheduledAt: new Date(`${alertForm.date}T${alertForm.time}:00`).toISOString(),
        isRecurring: alertForm.isRecurring,
        recurringInterval: alertForm.isRecurring ? alertForm.interval : null,
        isGlobal,
        contactId: isGlobal ? null : activeChat?.id,
      }),
    });
    setShowModal(false);
    setAlertForm({ message: '', date: '', time: '', isRecurring: false, interval: 'DAILY' });
    fetchAll();
  };

  const createCampaign = async () => {
    if (!campaignForm.name || !campaignForm.messageText || !campaignForm.date || !campaignForm.time)
      return alert('Preencha todos os campos da campanha!');
    await api('/api/campaigns', {
      method: 'POST',
      body: JSON.stringify({
        name: campaignForm.name,
        messageText: campaignForm.messageText,
        scheduledAt: new Date(`${campaignForm.date}T${campaignForm.time}:00`).toISOString(),
      }),
    });
    setShowCampaignForm(false);
    setCampaignForm({ name: '', messageText: '', date: '', time: '' });
    fetchAll();
  };

  const createWorkflow = async () => {
    if (!wfForm.name || wfForm.steps.some(s => !s.messageText))
      return alert('Nome e mensagens dos passos são obrigatórios!');
    await api('/api/workflows', {
      method: 'POST',
      body: JSON.stringify({
        name: wfForm.name,
        triggerEvent: wfForm.triggerEvent,
        steps: wfForm.steps.map((s, i) => ({ ...s, order: i + 1 })),
      }),
    });
    setShowWFForm(false);
    setWfForm({ name: '', triggerEvent: 'MANUAL', steps: [{ delayDays: 0, delayHours: 0, messageText: '' }] });
    fetchAll();
  };

  const toggleWorkflow = async (id: string) => {
    await api(`/api/workflows/${id}/toggle`, { method: 'PATCH' });
    fetchAll();
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || !activeChat) return;
    socket?.emit('send_message', { chatId: activeChat.id, text: draft });
    setDraft('');
  };

  const fmt = (ts: number) => new Date(ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const fmtDate = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
  const activeContact = activeChat ? contacts.find(c => c.id === `${tenantId}_${activeChat.id}`) : null;

  // ===== TELA DE QR CODE =====
  if (status === 'DISCONNECTED') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-emerald-50 to-teal-100 flex items-center justify-center p-8">
        <div className="bg-white shadow-2xl rounded-3xl p-10 max-w-sm w-full flex flex-col items-center border border-gray-100">
          <div className="w-16 h-16 bg-emerald-500 rounded-2xl flex items-center justify-center mb-6 shadow-lg">
            <MessageSquare size={32} className="text-white" />
          </div>
          <h2 className="text-2xl font-bold text-gray-800 mb-1">AlertaZap CRM</h2>
          <p className="text-sm text-gray-500 mb-8 text-center">Conecte seu WhatsApp para começar</p>
          {qrCode
            ? <div className="p-4 bg-white border-2 border-emerald-100 rounded-2xl shadow-inner"><QRCodeSVG value={qrCode} size={240} /></div>
            : <div className="flex flex-col items-center justify-center h-60 text-gray-300"><Loader2 className="animate-spin mb-3" size={40} /><p className="text-sm">Aguardando QR Code...</p></div>
          }
        </div>
      </div>
    );
  }

  const filteredChats = chats.filter(c =>
    c.name.toLowerCase().includes(search.toLowerCase()) || c.id.includes(search.replace(/\D/g, ''))
  );

  // ===== NAV ITEMS =====
  const navItems: { mode: ViewMode; icon: React.ReactNode; label: string }[] = [
    { mode: 'CHATS',     icon: <MessageSquare size={20} />, label: 'Conversas' },
    { mode: 'CAMPAIGNS', icon: <Megaphone size={20} />,     label: 'Campanhas' },
    { mode: 'WORKFLOWS', icon: <Zap size={20} />,           label: 'Automações' },
    { mode: 'METRICS',   icon: <BarChart3 size={20} />,     label: 'Métricas' },
  ];

  return (
    <div className="h-screen bg-gray-100 flex font-sans overflow-hidden">

      {/* ── BARRA DE NAVEGAÇÃO LATERAL FINA ── */}
      <nav className="w-16 bg-[#1a1f2e] flex flex-col items-center py-5 gap-2 flex-shrink-0 z-20">
        <div className="w-10 h-10 bg-emerald-500 rounded-xl flex items-center justify-center mb-4 shadow-lg">
          <MessageSquare size={20} className="text-white" />
        </div>
        {navItems.map(({ mode, icon, label }) => (
          <button
            key={mode}
            onClick={() => setViewMode(mode)}
            title={label}
            className={`w-12 h-12 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-all group relative ${
              viewMode === mode
                ? 'bg-emerald-500 text-white shadow-lg'
                : 'text-gray-400 hover:bg-white/10 hover:text-white'
            }`}
          >
            {icon}
            <span className="text-[9px] font-medium leading-none">{label.split(' ')[0]}</span>
          </button>
        ))}
        <div className="flex-1" />
        <div className="w-10 h-10 rounded-full bg-emerald-500/20 flex items-center justify-center">
          <div className="w-2 h-2 bg-emerald-400 rounded-full animate-pulse" />
        </div>
      </nav>

      {/* ── PAINEL ESQUERDO CONTEXTUAL ── */}
      <aside className="w-80 bg-white border-r border-gray-200 flex flex-col overflow-hidden flex-shrink-0">
        {/* Header */}
        <div className="p-4 border-b border-gray-100 flex items-center justify-between bg-gray-50">
          <div>
            <h1 className="font-bold text-gray-800 text-sm">
              {viewMode === 'CHATS'     && 'Conversas'}
              {viewMode === 'CAMPAIGNS' && 'Campanhas'}
              {viewMode === 'WORKFLOWS' && 'Automações'}
              {viewMode === 'METRICS'   && 'Métricas'}
            </h1>
            <p className="text-[10px] text-gray-400 mt-0.5">{tenantId}</p>
          </div>
          <div className="flex bg-emerald-100 text-emerald-700 px-2 py-1 rounded-full text-[10px] font-bold items-center gap-1">
            <ShieldCheck size={12} /> Ativo
          </div>
        </div>

        {/* ── LISTA DE CONVERSAS ── */}
        {viewMode === 'CHATS' && (
          <>
            <div className="p-3 border-b border-gray-100">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={14} />
                <input type="text" placeholder="Buscar..." value={search} onChange={e => setSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-2 bg-gray-100 rounded-lg text-sm outline-none focus:ring-2 focus:ring-emerald-400" />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto">
              {filteredChats.map(chat => {
                const isVIP = contacts.find(c => c.id === `${tenantId}_${chat.id}`);
                return (
                  <button key={chat.id} onClick={() => { setActiveChat(chat); setMessages([]); socket?.emit('get_messages', chat.id); setShowCRMDrawer(false); }}
                    className={`w-full text-left p-3 border-b border-gray-50 hover:bg-gray-50 transition-colors flex items-center gap-3 ${
                      activeChat?.id === chat.id ? 'bg-emerald-50 border-l-4 border-l-emerald-500' : 'border-l-4 border-l-transparent'
                    }`}>
                    <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600 flex-shrink-0 relative">
                      <User size={18} />
                      {isVIP && <span className="absolute -top-1 -right-1 w-3 h-3 bg-emerald-500 rounded-full border-2 border-white" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-baseline">
                        <h3 className="text-[13px] font-semibold text-gray-800 truncate">{chat.name}</h3>
                        <span className="text-[10px] text-gray-400 flex-shrink-0">{fmt(chat.timestamp)}</span>
                      </div>
                      {chat.unreadCount > 0 && (
                        <span className="mt-0.5 inline-block text-[10px] bg-emerald-500 text-white rounded-full px-1.5 py-0.5 font-bold">{chat.unreadCount}</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {/* ── LISTA DE CAMPANHAS ── */}
        {viewMode === 'CAMPAIGNS' && (
          <>
            <div className="p-3 border-b border-gray-100 flex justify-between items-center">
              <span className="text-xs text-gray-500 font-medium">{campaigns.length} campanha(s)</span>
              <button onClick={() => setShowCampaignForm(true)}
                className="flex items-center gap-1 text-xs bg-emerald-500 text-white px-3 py-1.5 rounded-lg hover:bg-emerald-600 transition-colors font-semibold">
                <Plus size={14} /> Nova
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2">
              {campaigns.length === 0 && <p className="text-xs text-gray-400 text-center mt-10">Nenhuma campanha criada.</p>}
              {campaigns.map(c => (
                <div key={c.id} className="bg-gray-50 border border-gray-200 rounded-xl p-3 hover:border-emerald-200 transition-colors">
                  <div className="flex justify-between items-start">
                    <p className="text-sm font-semibold text-gray-800 truncate flex-1">{c.name}</p>
                    <button onClick={() => api(`/api/campaigns/${c.id}`, { method: 'DELETE' }).then(fetchAll)}
                      className="text-red-400 hover:text-red-600 ml-2 flex-shrink-0"><Trash2 size={14} /></button>
                  </div>
                  <p className="text-xs text-gray-500 mt-1 truncate">{c.messageText}</p>
                  <div className="flex items-center justify-between mt-2">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      c.status === 'PENDING'    ? 'bg-yellow-100 text-yellow-700' :
                      c.status === 'COMPLETED'  ? 'bg-emerald-100 text-emerald-700' :
                      c.status === 'PROCESSING' ? 'bg-blue-100 text-blue-700' :
                      'bg-red-100 text-red-700'
                    }`}>{c.status}</span>
                    <span className="text-[10px] text-gray-400 flex items-center gap-1"><Calendar size={10} />{fmtDate(c.scheduledAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {/* ── LISTA DE WORKFLOWS ── */}
        {viewMode === 'WORKFLOWS' && (
          <>
            <div className="p-3 border-b border-gray-100 flex justify-between items-center">
              <span className="text-xs text-gray-500 font-medium">{workflows.length} automação(ões)</span>
              <button onClick={() => setShowWFForm(true)}
                className="flex items-center gap-1 text-xs bg-emerald-500 text-white px-3 py-1.5 rounded-lg hover:bg-emerald-600 transition-colors font-semibold">
                <Plus size={14} /> Nova
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
              {workflows.length === 0 && <p className="text-xs text-gray-400 text-center mt-10">Nenhuma automação criada.</p>}
              {workflows.map(wf => (
                <div key={wf.id} className="bg-gray-50 border border-gray-200 rounded-xl p-3">
                  <div className="flex justify-between items-start mb-2">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-800 truncate">{wf.name}</p>
                      <p className="text-[10px] text-gray-400 mt-0.5">Gatilho: {wf.triggerEvent}</p>
                    </div>
                    <div className="flex items-center gap-1 ml-2">
                      <button onClick={() => toggleWorkflow(wf.id)} className={wf.isActive ? 'text-emerald-500' : 'text-gray-300'}>
                        {wf.isActive ? <ToggleRight size={24} /> : <ToggleLeft size={24} />}
                      </button>
                      <button onClick={() => api(`/api/workflows/${wf.id}`, { method: 'DELETE' }).then(fetchAll)} className="text-red-400 hover:text-red-600">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    {wf.steps.map((step, idx) => (
                      <div key={step.id} className="flex items-center gap-2 text-[11px] text-gray-600">
                        <span className="w-5 h-5 bg-emerald-100 text-emerald-700 rounded-full flex items-center justify-center font-bold text-[10px] flex-shrink-0">{idx + 1}</span>
                        <span className="text-gray-400 flex-shrink-0">D+{step.delayDays}</span>
                        <span className="truncate">{step.messageText}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {/* ── MÉTRICAS (SIDEBAR) ── */}
        {viewMode === 'METRICS' && (
          <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
            {!metrics
              ? <div className="flex items-center justify-center h-40"><Loader2 className="animate-spin text-gray-300" size={32} /></div>
              : (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { label: 'Contatos VIP', value: metrics.contacts.total, icon: <Users size={16} />, color: 'text-blue-600', bg: 'bg-blue-50' },
                      { label: 'Alertas Ativos', value: metrics.alerts.active, icon: <Bell size={16} />, color: 'text-yellow-600', bg: 'bg-yellow-50' },
                      { label: 'Msgs Enviadas', value: metrics.messages.sent, icon: <CheckCircle size={16} />, color: 'text-emerald-600', bg: 'bg-emerald-50' },
                      { label: 'Falhas', value: metrics.messages.failed, icon: <XCircle size={16} />, color: 'text-red-600', bg: 'bg-red-50' },
                    ].map(m => (
                      <div key={m.label} className={`${m.bg} rounded-xl p-3 border border-white`}>
                        <div className={`${m.color} mb-1`}>{m.icon}</div>
                        <p className="text-xl font-bold text-gray-800">{m.value}</p>
                        <p className="text-[10px] text-gray-500 leading-tight">{m.label}</p>
                      </div>
                    ))}
                  </div>

                  <div className="bg-gradient-to-br from-emerald-500 to-teal-500 rounded-xl p-4 text-white">
                    <p className="text-xs font-semibold opacity-80 mb-1">Taxa de Entrega</p>
                    <p className="text-3xl font-bold">{metrics.messages.deliveryRate}%</p>
                    <div className="mt-2 bg-white/20 rounded-full h-1.5">
                      <div className="bg-white rounded-full h-1.5 transition-all" style={{ width: `${metrics.messages.deliveryRate}%` }} />
                    </div>
                  </div>

                  <div className="bg-white border border-gray-200 rounded-xl p-3">
                    <p className="text-xs font-bold text-gray-600 mb-3 uppercase tracking-wide">Distribuição do Funil</p>
                    {metrics.contacts.byStage.map(s => {
                      const info = FUNNEL_LABELS[s.funnelStage] || { label: s.funnelStage, color: 'bg-gray-100 text-gray-600' };
                      return (
                        <div key={s.funnelStage} className="flex items-center justify-between mb-2">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${info.color}`}>{info.label}</span>
                          <span className="text-sm font-bold text-gray-700">{s._count.id}</span>
                        </div>
                      );
                    })}
                    {metrics.contacts.byStage.length === 0 && <p className="text-xs text-gray-400 text-center">Sem dados ainda.</p>}
                  </div>
                </>
              )}
          </div>
        )}
      </aside>

      {/* ── ÁREA PRINCIPAL ── */}
      <main className="flex-1 flex flex-col overflow-hidden relative bg-white">

        {/* ── CHAT ATIVO ── */}
        {viewMode === 'CHATS' && activeChat ? (
          <>
            {/* Header do chat */}
            <div className="p-4 border-b border-gray-200 bg-white flex justify-between items-center z-10 shadow-sm">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600">
                  <User size={20} />
                </div>
                <div>
                  <h2 className="font-bold text-gray-800 leading-tight">{activeChat.name}</h2>
                  <p className="text-xs text-gray-400">+{activeChat.id.replace('@c.us', '')}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={toggleContact}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${
                    activeContact ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100' : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                  }`}>
                  <UserPlus size={15} /> {activeContact ? 'Na Agenda' : 'Salvar'}
                </button>
                {activeContact && (
                  <button onClick={() => setShowCRMDrawer(v => !v)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${
                      showCRMDrawer ? 'bg-purple-100 text-purple-700 border-purple-200' : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                    }`}>
                    <TrendingUp size={15} /> CRM
                  </button>
                )}
                <button onClick={() => setShowModal(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 text-indigo-600 rounded-lg border border-indigo-100 text-sm font-medium hover:bg-indigo-100 transition-colors">
                  <Clock size={15} /> Lembrete
                </button>
              </div>
            </div>

            <div className="flex flex-1 overflow-hidden">
              {/* Mensagens */}
              <div className="flex-1 flex flex-col overflow-hidden">
                <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-2" style={{ backgroundColor: '#EFEAE2' }}>
                  {messages
                    .filter((v, i, a) => a.findIndex(t => t.id === v.id) === i)
                    .map((msg, i) => (
                      <div key={`${msg.id}-${i}`} className={`max-w-[70%] rounded-xl px-4 py-2 shadow-sm text-[14px] leading-relaxed ${
                        msg.fromMe ? 'bg-[#d9fdd3] text-[#111b21] self-end rounded-tr-none' : 'bg-white text-[#111b21] self-start rounded-tl-none'
                      }`}>
                        <p className="pb-3 break-words whitespace-pre-wrap">{msg.body}</p>
                        <span className="text-[10px] text-gray-400 float-right">{fmt(msg.timestamp)}</span>
                      </div>
                    ))
                  }
                  <div ref={messagesEndRef} />
                </div>
                <form onSubmit={handleSend} className="p-3 bg-gray-50 border-t border-gray-200 flex gap-3 items-end">
                  <div className="flex-1 bg-white border border-gray-300 rounded-2xl shadow-sm focus-within:ring-2 focus-within:ring-emerald-400">
                    <textarea rows={2} placeholder="Escreva uma mensagem..." value={draft}
                      onChange={e => setDraft(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(e as any); } }}
                      className="w-full bg-transparent resize-none py-3 px-4 outline-none text-[14px] text-gray-800 placeholder:text-gray-400" />
                  </div>
                  <button type="submit" disabled={!draft.trim()}
                    className="w-11 h-11 bg-emerald-500 hover:bg-emerald-600 disabled:bg-gray-300 text-white rounded-full flex items-center justify-center shadow-md transition-all flex-shrink-0">
                    <Send size={17} className="translate-x-0.5" />
                  </button>
                </form>
              </div>

              {/* Drawer CRM */}
              {showCRMDrawer && activeContact && (
                <aside className="w-72 border-l border-gray-200 bg-white flex flex-col overflow-hidden">
                  <div className="p-4 border-b border-gray-100 flex justify-between items-center">
                    <h3 className="font-bold text-sm text-gray-800 flex items-center gap-2"><TrendingUp size={16} className="text-purple-500" /> Ficha CRM</h3>
                    <button onClick={() => setShowCRMDrawer(false)} className="text-gray-400 hover:text-gray-600"><X size={16} /></button>
                  </div>
                  <div className="p-4 flex flex-col gap-4 overflow-y-auto">
                    <div>
                      <p className="text-[10px] text-gray-400 uppercase font-bold mb-2">Estágio no Funil</p>
                      <div className="flex flex-col gap-1">
                        {Object.entries(FUNNEL_LABELS).map(([key, info]) => (
                          <button key={key} onClick={() => changeFunnel(key)}
                            className={`flex items-center gap-2 w-full px-3 py-2 rounded-lg text-sm font-medium transition-colors border ${
                              activeContact.funnelStage === key
                                ? `${info.color} border-current`
                                : 'text-gray-500 border-transparent hover:bg-gray-50'
                            }`}>
                            <span className={`w-2 h-2 rounded-full ${activeContact.funnelStage === key ? 'bg-current' : 'bg-gray-300'}`} />
                            {info.label}
                            {activeContact.funnelStage === key && <CheckCircle size={14} className="ml-auto" />}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="text-[10px] text-gray-400 uppercase font-bold mb-2">Lembretes Ativos</p>
                      {alerts.filter(a => a.contactId === activeChat.id).length === 0
                        ? <p className="text-xs text-gray-400">Nenhum lembrete.</p>
                        : alerts.filter(a => a.contactId === activeChat.id).map(al => (
                          <div key={al.id} className="flex justify-between items-start text-xs py-2 border-b border-gray-50">
                            <div>
                              <p className="font-medium text-gray-700 truncate max-w-[160px]">{al.message}</p>
                              <p className="text-gray-400 mt-0.5">{fmtDate(al.scheduledAt)}</p>
                            </div>
                            <button onClick={() => api(`/api/alerts/${al.id}`, { method: 'DELETE' }).then(fetchAll)} className="text-red-400 hover:text-red-600 ml-2">
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ))
                      }
                    </div>
                  </div>
                </aside>
              )}
            </div>
          </>
        ) : viewMode === 'CHATS' ? (
          /* Tela vazia de chats */
          <div className="flex-1 flex flex-col items-center justify-center text-gray-400 bg-gray-50">
            <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mb-4">
              <MessageSquare size={36} className="text-gray-300" />
            </div>
            <p className="text-lg font-medium text-gray-600">AlertaZap CRM</p>
            <p className="text-sm mt-1">Selecione uma conversa para começar</p>
          </div>
        ) : viewMode === 'CAMPAIGNS' ? (
          /* Painel central de Campanhas */
          <div className="flex-1 flex flex-col items-center justify-center p-10 bg-gray-50">
            <div className="max-w-md w-full text-center">
              <div className="w-20 h-20 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-6">
                <Megaphone size={36} className="text-emerald-500" />
              </div>
              <h2 className="text-2xl font-bold text-gray-800 mb-2">Campanhas de Disparo</h2>
              <p className="text-sm text-gray-500 mb-6 leading-relaxed">
                Crie campanhas para enviar mensagens em massa para todos os contatos da sua Agenda VIP em uma data e horário específicos.
              </p>
              <button onClick={() => setShowCampaignForm(true)}
                className="inline-flex items-center gap-2 px-6 py-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-full font-semibold shadow-md transition-all">
                <Plus size={18} /> Nova Campanha
              </button>
              <p className="text-xs text-gray-400 mt-6">{contacts.length} contatos na sua Agenda VIP</p>
            </div>
          </div>
        ) : viewMode === 'WORKFLOWS' ? (
          /* Painel central de Workflows */
          <div className="flex-1 flex flex-col items-center justify-center p-10 bg-gray-50">
            <div className="max-w-md w-full text-center">
              <div className="w-20 h-20 bg-purple-100 rounded-full flex items-center justify-center mx-auto mb-6">
                <Zap size={36} className="text-purple-500" />
              </div>
              <h2 className="text-2xl font-bold text-gray-800 mb-2">Automações de Relacionamento</h2>
              <p className="text-sm text-gray-500 mb-6 leading-relaxed">
                Configure réguas de pós-venda automáticas. Defina uma sequência de mensagens com intervalos (D+1, D+7, D+30) que serão disparadas automaticamente para novos clientes.
              </p>
              <button onClick={() => setShowWFForm(true)}
                className="inline-flex items-center gap-2 px-6 py-3 bg-purple-500 hover:bg-purple-600 text-white rounded-full font-semibold shadow-md transition-all">
                <Plus size={18} /> Nova Automação
              </button>
            </div>
          </div>
        ) : (
          /* Painel de métricas expandido */
          <div className="flex-1 overflow-y-auto p-8 bg-gray-50">
            <h2 className="text-2xl font-bold text-gray-800 mb-6 flex items-center gap-3"><BarChart3 className="text-emerald-500" /> Dashboard de Performance</h2>
            {metrics ? (
              <div className="grid grid-cols-3 gap-4 max-w-4xl">
                {[
                  { label: 'Contatos na Agenda', value: metrics.contacts.total, sub: 'Agenda VIP', icon: <Users size={24} />, color: 'from-blue-500 to-blue-600' },
                  { label: 'Alertas Agendados', value: metrics.alerts.total, sub: `${metrics.alerts.active} ativos`, icon: <Bell size={24} />, color: 'from-yellow-500 to-orange-500' },
                  { label: 'Campanhas', value: metrics.campaigns.total, sub: `${metrics.campaigns.completed} concluídas`, icon: <Megaphone size={24} />, color: 'from-emerald-500 to-teal-500' },
                  { label: 'Msgs Enviadas', value: metrics.messages.sent, sub: 'com sucesso', icon: <CheckCircle size={24} />, color: 'from-emerald-400 to-green-500' },
                  { label: 'Falhas de Envio', value: metrics.messages.failed, sub: 'com erro', icon: <XCircle size={24} />, color: 'from-red-400 to-rose-500' },
                  { label: 'Taxa de Entrega', value: `${metrics.messages.deliveryRate}%`, sub: 'dos disparos', icon: <TrendingUp size={24} />, color: 'from-purple-500 to-indigo-500' },
                ].map(card => (
                  <div key={card.label} className={`bg-gradient-to-br ${card.color} text-white rounded-2xl p-6 shadow-lg`}>
                    <div className="opacity-80 mb-3">{card.icon}</div>
                    <p className="text-3xl font-bold">{card.value}</p>
                    <p className="text-sm font-semibold mt-1">{card.label}</p>
                    <p className="text-xs opacity-70 mt-0.5">{card.sub}</p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex items-center justify-center h-40"><Loader2 className="animate-spin text-gray-300" size={40} /></div>
            )}
          </div>
        )}
      </main>

      {/* ── MODAL DE ALERTA ── */}
      {showModal && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-3xl max-w-md w-full p-7 shadow-2xl border border-gray-100">
            <div className="flex justify-between items-center mb-5">
              <h2 className="text-lg font-bold text-indigo-600 flex items-center gap-2"><Clock size={22} /> Agendar Lembrete</h2>
              <button onClick={() => setShowModal(false)} className="w-8 h-8 flex items-center justify-center bg-gray-100 rounded-full text-gray-500 hover:bg-gray-200">&times;</button>
            </div>
            <div className="flex flex-col gap-4">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Mensagem</label>
                <textarea rows={3} className="w-full border border-gray-300 rounded-xl p-3 text-sm text-gray-800 outline-none focus:ring-2 focus:ring-indigo-400 resize-none"
                  value={alertForm.message} onChange={e => setAlertForm({ ...alertForm, message: e.target.value })}
                  placeholder="Olá! Lembrete do seu retorno..." />
              </div>
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Data</label>
                  <input type="date" className="w-full border border-gray-300 bg-white rounded-xl p-2.5 text-sm text-gray-800 outline-none focus:ring-2 focus:ring-indigo-400"
                    value={alertForm.date} onChange={e => setAlertForm({ ...alertForm, date: e.target.value })} />
                </div>
                <div className="flex-1">
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Hora</label>
                  <input type="time" className="w-full border border-gray-300 bg-white rounded-xl p-2.5 text-sm text-gray-800 outline-none focus:ring-2 focus:ring-indigo-400"
                    value={alertForm.time} onChange={e => setAlertForm({ ...alertForm, time: e.target.value })} />
                </div>
              </div>
              <div className="flex items-center justify-between bg-indigo-50 p-3 rounded-xl border border-indigo-100">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={alertForm.isRecurring} onChange={e => setAlertForm({ ...alertForm, isRecurring: e.target.checked })} className="w-4 h-4 rounded" />
                  <span className="text-sm font-semibold text-indigo-800">Recorrente</span>
                </label>
                {alertForm.isRecurring && (
                  <select value={alertForm.interval} onChange={e => setAlertForm({ ...alertForm, interval: e.target.value })}
                    className="border border-indigo-200 rounded-lg px-2 py-1 text-xs font-bold text-indigo-700 bg-white outline-none">
                    <option value="DAILY">Diário</option>
                    <option value="WEEKLY">Semanal</option>
                    <option value="MONTHLY">Mensal</option>
                    <option value="YEARLY">Anual</option>
                  </select>
                )}
              </div>
              <button onClick={() => createAlert(false)}
                className="w-full py-3.5 rounded-xl text-white font-bold bg-indigo-600 hover:bg-indigo-700 shadow-md transition-all mt-2">
                Agendar Lembrete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL DE CAMPANHA ── */}
      {showCampaignForm && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-3xl max-w-md w-full p-7 shadow-2xl">
            <div className="flex justify-between items-center mb-5">
              <h2 className="text-lg font-bold text-emerald-600 flex items-center gap-2"><Megaphone size={22} /> Nova Campanha</h2>
              <button onClick={() => setShowCampaignForm(false)} className="w-8 h-8 flex items-center justify-center bg-gray-100 rounded-full text-gray-500 hover:bg-gray-200">&times;</button>
            </div>
            <div className="flex flex-col gap-4">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Nome da campanha</label>
                <input type="text" className="w-full border border-gray-300 rounded-xl p-3 text-sm text-gray-800 outline-none focus:ring-2 focus:ring-emerald-400"
                  placeholder="Ex: Promoção de Inverno" value={campaignForm.name} onChange={e => setCampaignForm({ ...campaignForm, name: e.target.value })} />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Mensagem</label>
                <textarea rows={4} className="w-full border border-gray-300 rounded-xl p-3 text-sm text-gray-800 outline-none focus:ring-2 focus:ring-emerald-400 resize-none"
                  placeholder="Olá! Temos novidades para você..." value={campaignForm.messageText} onChange={e => setCampaignForm({ ...campaignForm, messageText: e.target.value })} />
              </div>
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Data</label>
                  <input type="date" className="w-full border border-gray-300 rounded-xl p-2.5 text-sm text-gray-800 outline-none focus:ring-2 focus:ring-emerald-400"
                    value={campaignForm.date} onChange={e => setCampaignForm({ ...campaignForm, date: e.target.value })} />
                </div>
                <div className="flex-1">
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Hora</label>
                  <input type="time" className="w-full border border-gray-300 rounded-xl p-2.5 text-sm text-gray-800 outline-none focus:ring-2 focus:ring-emerald-400"
                    value={campaignForm.time} onChange={e => setCampaignForm({ ...campaignForm, time: e.target.value })} />
                </div>
              </div>
              <p className="text-xs text-gray-400 bg-gray-50 p-3 rounded-xl border border-gray-100">
                Esta campanha será enviada para todos os <strong>{contacts.length} contatos</strong> da sua Agenda VIP na data e hora escolhidas.
              </p>
              <button onClick={createCampaign}
                className="w-full py-3.5 rounded-xl text-white font-bold bg-emerald-500 hover:bg-emerald-600 shadow-md transition-all">
                Criar Campanha
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL DE WORKFLOW ── */}
      {showWFForm && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-lg w-full p-7 shadow-2xl my-4">
            <div className="flex justify-between items-center mb-5">
              <h2 className="text-lg font-bold text-purple-600 flex items-center gap-2"><Zap size={22} /> Nova Automação</h2>
              <button onClick={() => setShowWFForm(false)} className="w-8 h-8 flex items-center justify-center bg-gray-100 rounded-full text-gray-500 hover:bg-gray-200">&times;</button>
            </div>
            <div className="flex flex-col gap-4">
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Nome</label>
                  <input type="text" className="w-full border border-gray-300 rounded-xl p-3 text-sm text-gray-800 outline-none focus:ring-2 focus:ring-purple-400"
                    placeholder="Ex: Pós-venda" value={wfForm.name} onChange={e => setWfForm({ ...wfForm, name: e.target.value })} />
                </div>
                <div className="flex-1">
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Gatilho</label>
                  <select className="w-full border border-gray-300 rounded-xl p-3 text-sm text-gray-800 outline-none focus:ring-2 focus:ring-purple-400"
                    value={wfForm.triggerEvent} onChange={e => setWfForm({ ...wfForm, triggerEvent: e.target.value })}>
                    <option value="MANUAL">Manual</option>
                    <option value="NEW_CUSTOMER">Novo Cliente</option>
                    <option value="ANNIVERSARY">Aniversário</option>
                    <option value="PURCHASE">Pós-Compra</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center mb-2">
                  <label className="text-sm font-semibold text-gray-700">Passos da cadência</label>
                  <button type="button" onClick={() => setWfForm({ ...wfForm, steps: [...wfForm.steps, { delayDays: 0, delayHours: 0, messageText: '' }] })}
                    className="text-xs text-purple-600 font-semibold flex items-center gap-1 hover:underline">
                    <Plus size={12} /> Adicionar passo
                  </button>
                </div>
                <div className="flex flex-col gap-3 max-h-64 overflow-y-auto pr-1">
                  {wfForm.steps.map((step, idx) => (
                    <div key={idx} className="bg-purple-50 border border-purple-100 rounded-xl p-3">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-bold text-purple-700">Passo {idx + 1}</span>
                        {wfForm.steps.length > 1 && (
                          <button type="button" onClick={() => setWfForm({ ...wfForm, steps: wfForm.steps.filter((_, i) => i !== idx) })}
                            className="text-red-400 hover:text-red-600"><X size={14} /></button>
                        )}
                      </div>
                      <div className="flex gap-2 mb-2">
                        <div className="flex-1">
                          <label className="text-[10px] text-gray-500 font-semibold">Dias de espera</label>
                          <input type="number" min="0" className="w-full border border-gray-300 rounded-lg p-2 text-sm text-gray-800 outline-none focus:ring-1 focus:ring-purple-400 mt-0.5"
                            value={step.delayDays} onChange={e => { const s = [...wfForm.steps]; s[idx].delayDays = Number(e.target.value); setWfForm({ ...wfForm, steps: s }); }} />
                        </div>
                        <div className="flex-1">
                          <label className="text-[10px] text-gray-500 font-semibold">Horas de espera</label>
                          <input type="number" min="0" max="23" className="w-full border border-gray-300 rounded-lg p-2 text-sm text-gray-800 outline-none focus:ring-1 focus:ring-purple-400 mt-0.5"
                            value={step.delayHours} onChange={e => { const s = [...wfForm.steps]; s[idx].delayHours = Number(e.target.value); setWfForm({ ...wfForm, steps: s }); }} />
                        </div>
                      </div>
                      <textarea rows={2} placeholder={`Mensagem do passo ${idx + 1}...`}
                        className="w-full border border-gray-300 rounded-lg p-2 text-sm text-gray-800 outline-none focus:ring-1 focus:ring-purple-400 resize-none"
                        value={step.messageText} onChange={e => { const s = [...wfForm.steps]; s[idx].messageText = e.target.value; setWfForm({ ...wfForm, steps: s }); }} />
                    </div>
                  ))}
                </div>
              </div>

              <button onClick={createWorkflow}
                className="w-full py-3.5 rounded-xl text-white font-bold bg-purple-500 hover:bg-purple-600 shadow-md transition-all">
                Criar Automação
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
