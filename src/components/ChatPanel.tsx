'use client';

import React, { useEffect, useState, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import { ShieldCheck, Send, Loader2, User, Search, Bell, Clock, Plus, Trash2, Calendar, UserPlus } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';

const SOCKET_URL = 'http://localhost:3001';

type Chat = { id: string; name: string; timestamp: number; unreadCount: number; };
type Message = { id: string; body: string; fromMe: boolean; timestamp: number; author?: string; };
type Alert = { id: string; message: string; scheduledAt: string; isRecurring: boolean; recurringInterval: string | null; isGlobal: boolean; contactId: string | null; status: string; };

export default function ChatPanel({ tenantId }: { tenantId: string }) {
  const [status, setStatus] = useState<'DISCONNECTED' | 'CONNECTED'>('DISCONNECTED');
  const [qrCode, setQrCode] = useState<string | null>(null);

  const [socket, setSocket] = useState<Socket | null>(null);
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeChat, setActiveChat] = useState<Chat | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');

  // Alerts State
  const [viewMode, setViewMode] = useState<'CHATS' | 'GLOBAL_ALERTS'>('CHATS');
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [showModal, setShowModal] = useState(false);
  
  // Form State
  const [alertForm, setAlertForm] = useState({ message: '', date: '', time: '', isRecurring: false, interval: 'DAILY' as string });
  const [savedContacts, setSavedContacts] = useState<any[]>([]);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const newSocket = io(SOCKET_URL, { query: { tenantId: tenantId } });
    setSocket(newSocket);

    newSocket.on('status', (data) => {
      setStatus(data.status);
      if (data.qr) setQrCode(data.qr);
      else setQrCode(null);
      if (data.status === 'CONNECTED') {
        newSocket.emit('get_chats');
        fetchAlerts();
        fetchContacts();
      }
    });

    newSocket.on('chats_data', (data) => setChats(data));
    newSocket.on('messages_data', (data) => {
      setMessages(data.messages);
      setTimeout(scrollToBottom, 100);
    });
    newSocket.on('new_message', (data) => {
      setActiveChat((curr) => {
        if (curr && curr.id === data.chatId) {
          setMessages((prev) => [...prev, data.message]);
          setTimeout(scrollToBottom, 100);
        }
        return curr;
      });
    });
    newSocket.on('refresh_chats', () => newSocket.emit('get_chats'));

    return () => { newSocket.disconnect(); }
  }, []);

  const fetchAlerts = async () => {
    try {
      const res = await fetch(`${SOCKET_URL}/api/alerts`, { headers: { 'x-tenant-id': tenantId }});
      const data = await res.json();
      setAlerts(data);
    } catch(e) {}
  };

  const fetchContacts = async () => {
    try {
      const res = await fetch(`${SOCKET_URL}/api/contacts`, { headers: { 'x-tenant-id': tenantId }});
      const data = await res.json();
      setSavedContacts(data);
    } catch(e) {}
  };

  const toggleContactStatus = async () => {
    if(!activeChat) return;
    const isSaved = savedContacts.some(c => c.id === activeChat.id);
    try {
      if(isSaved) {
         await fetch(`${SOCKET_URL}/api/contacts/${activeChat.id}`, { method: 'DELETE', headers: { 'x-tenant-id': tenantId }});
      } else {
         await fetch(`${SOCKET_URL}/api/contacts`, { 
            method: 'POST', headers: { 'Content-Type': 'application/json', 'x-tenant-id': tenantId }, body: JSON.stringify({ id: activeChat.id, name: activeChat.name })
         });
      }
      fetchContacts();
    } catch(e) { console.error(e); }
  };

  const createAlert = async (isGlobal: boolean) => {
    try {
      if(!alertForm.date || !alertForm.time || !alertForm.message) return alert("Preencha todos os campos do lembrete!");
      
      const scheduledAt = new Date(`${alertForm.date}T${alertForm.time}:00`).toISOString();
      const payload = {
        message: alertForm.message,
        scheduledAt,
        isRecurring: alertForm.isRecurring,
        recurringInterval: alertForm.isRecurring ? alertForm.interval : null,
        isGlobal,
        contactId: isGlobal ? null : activeChat?.id
      };

      await fetch(`${SOCKET_URL}/api/alerts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-tenant-id': tenantId },
        body: JSON.stringify(payload)
      });
      setShowModal(false);
      setAlertForm({ message: '', date: '', time: '', isRecurring: false, interval: 'DAILY' });
      fetchAlerts();
    } catch(e) {
      alert("Erro ao criar alerta.");
    }
  };

  const deleteAlert = async (id: string) => {
    await fetch(`${SOCKET_URL}/api/alerts/${id}`, { method: 'DELETE', headers: { 'x-tenant-id': tenantId } });
    fetchAlerts();
  };

  const scrollToBottom = () => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });

  const loadChat = (chat: Chat) => {
    setActiveChat(chat);
    setMessages([]);
    socket?.emit('get_messages', chat.id);
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || !activeChat) return;
    socket?.emit('send_message', { chatId: activeChat.id, text: draft });
    setDraft('');
  };

  const formatTime = (ts: number) => new Date(ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const formatIsoDate = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });

  if (status === 'DISCONNECTED') {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-8 font-sans">
        <div className="w-full max-w-md bg-white shadow-xl rounded-2xl p-8 border border-gray-100 flex flex-col items-center">
          <h2 className="text-xl font-bold text-gray-800 mb-2">Conecte seu WhatsApp</h2>
          <p className="text-sm text-gray-500 mb-8 text-center">Abra o app no celular, vá em Aparelhos Conectados e aponte a câmera.</p>
          {qrCode ? <div className="p-4 bg-white border rounded-xl shadow-sm"><QRCodeSVG value={qrCode} size={256} /></div> : <div className="flex flex-col items-center justify-center h-64 text-gray-400"><Loader2 className="animate-spin mb-4" size={32} /></div>}
        </div>
      </div>
    );
  }

  const filteredChats = chats.filter((c) => c.name.toLowerCase().includes(search.toLowerCase()) || c.id.includes(search.replace(/\D/g, '')));

  return (
    <div className="h-screen bg-gray-100 flex font-sans p-4 gap-4 overflow-hidden relative">
      
      {/* SIDEBAR */}
      <div className="w-1/3 max-w-sm bg-white rounded-2xl shadow-sm border border-gray-200 flex flex-col overflow-hidden">
        <div className="p-4 border-b border-gray-100 bg-gray-50 flex items-center justify-between shadow-sm z-10">
          <h1 className="font-bold text-gray-800">Painel do Agente</h1>
          <div className="flex bg-emerald-100 text-emerald-700 px-2 py-1 rounded-full text-[11px] font-bold items-center gap-1 uppercase tracking-wide">
             <ShieldCheck size={14}/> Ativo
          </div>
        </div>

        <div className="flex w-full bg-gray-100 border-b border-gray-200">
           <button onClick={() => setViewMode('CHATS')} className={`flex-1 py-3 text-sm font-semibold transition-all ${viewMode === 'CHATS' ? 'bg-white text-emerald-600 border-b-2 border-emerald-500' : 'text-gray-500 hover:text-gray-700'}`}>
              Conversas
           </button>
           <button onClick={() => setViewMode('GLOBAL_ALERTS')} className={`flex-1 py-3 text-sm font-semibold flex items-center justify-center gap-2 transition-all ${viewMode === 'GLOBAL_ALERTS' ? 'bg-white text-emerald-600 border-b-2 border-emerald-500' : 'text-gray-500 hover:text-gray-700'}`}>
              <Bell size={16} className={viewMode === 'GLOBAL_ALERTS' ? "fill-emerald-100" : ""} /> Disparos Globais
           </button>
        </div>

        {viewMode === 'CHATS' && (
          <>
            <div className="p-3 border-b border-gray-100 bg-white">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                <input type="text" placeholder="Buscar chats..." value={search} onChange={(e) => setSearch(e.target.value)} className="w-full pl-9 pr-4 py-2 bg-gray-100 border-none rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 outline-none" />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto style-scroll">
              {filteredChats.map((chat) => (
                <button
                  key={chat.id}
                  onClick={() => loadChat(chat)}
                  className={`w-full text-left p-3 border-b border-gray-50 hover:bg-gray-50 transition-colors flex items-center gap-3 ${activeChat?.id === chat.id ? 'bg-emerald-50/40 border-l-4 border-l-emerald-500' : 'border-l-4 border-l-transparent'}`}
                >
                  <div className="w-11 h-11 rounded-full bg-emerald-100 flex items-center justify-center flex-shrink-0 text-emerald-600 shadow-sm border border-emerald-200"><User size={20} /></div>
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between items-baseline mb-0.5">
                      <h3 className="text-[14px] font-semibold text-gray-800 truncate pr-2">{chat.name}</h3>
                      <span className="text-[10px] text-gray-400 flex-shrink-0">{formatTime(chat.timestamp)}</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </>
        )}

        {viewMode === 'GLOBAL_ALERTS' && (
          <div className="flex-1 overflow-y-auto style-scroll bg-gray-50 flex flex-col items-center">
            <div className="w-full p-4 border-b border-gray-200 flex justify-between items-center bg-white sticky top-0 shadow-sm">
               <span className="text-sm font-semibold text-gray-600">Lembretes para Todos</span>
               <button onClick={() => { setActiveChat(null); setShowModal(true); }} className="p-2 bg-emerald-100 text-emerald-700 rounded-lg hover:bg-emerald-200 transition-colors" title="Criar Alerta Global"><Plus size={18}/></button>
            </div>
            <div className="w-full p-4 flex flex-col gap-3">
              {alerts.filter(a => a.isGlobal).length === 0 && (
                <p className="text-sm text-center text-gray-400 mt-10">Nenhum aviso global criado.</p>
              )}
              {alerts.filter(a => a.isGlobal).map(alert => (
                 <div key={alert.id} className={`bg-white p-4 border ${alert.status === 'ACTIVE' ? 'border-emerald-100 border-l-4 border-l-emerald-500' : 'border-gray-200 border-l-4 border-l-gray-400 opacity-60'} rounded-lg shadow-sm`}>
                   <div className="flex justify-between">
                     <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wide flex items-center gap-1">
                        {alert.status === 'ACTIVE' ? <Loader2 size={12} className="animate-spin text-emerald-500"/> : <ShieldCheck size={12}/>} 
                        {alert.status} {alert.isRecurring && `(REPETE)`}
                     </span>
                     <button onClick={() => deleteAlert(alert.id)} className="text-red-400 hover:text-red-600"><Trash2 size={14}/></button>
                   </div>
                   <p className="text-sm font-medium text-gray-800 mt-2">{alert.message}</p>
                   <div className="flex items-center gap-1 text-xs text-gray-500 mt-3 bg-gray-50 w-fit px-2 py-1 border border-gray-100 rounded-md">
                     <Calendar size={12}/> Próx Disparo: {formatIsoDate(alert.scheduledAt)}
                   </div>
                 </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* CHAT AREA OU GLOBAL ALERTS CREATION */}
      <div className="flex-1 bg-white rounded-2xl shadow-sm border border-gray-200 flex flex-col overflow-hidden relative">
        {viewMode === 'GLOBAL_ALERTS' ? (
             <div className="flex-1 flex flex-col items-center justify-center p-8 bg-[#EFEAE2] relative">
               <div className="absolute inset-0 opacity-40 bg-[url('https://i.pinimg.com/736x/8c/98/99/8c98994518b575bfd8c949e91d20548b.jpg')] mix-blend-overlay"></div>
               
               <div className="relative z-10 flex flex-col items-center bg-white/80 backdrop-blur-md p-10 rounded-2xl shadow-lg border border-white/50 text-center max-w-sm">
                 <div className="w-20 h-20 bg-emerald-100 rounded-full flex items-center justify-center mb-6 shadow-inner">
                    <Bell size={40} className="text-emerald-500" />
                 </div>
                 <p className="text-2xl font-bold text-gray-800">Disparos em Massa</p>
                 <p className="text-sm mt-3 text-gray-600 leading-relaxed">
                   Os avisos criados na aba lateral enviarão mensagens automaticamente para <b className="text-emerald-700">TODOS os {savedContacts.length} clientes válidos</b> presentes na sua Agenda Privada.
                 </p>
                 <button onClick={() => { setActiveChat(null); setShowModal(true); }} className="mt-8 px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-full font-semibold shadow-md transition-all flex items-center gap-2">
                   <Plus size={18}/> Novo Disparo Geral
                 </button>
               </div>
             </div>
        ) : activeChat ? (
          <>
            {/* Header */}
            <div className="p-4 border-b border-gray-200 bg-white flex justify-between items-center z-10 shadow-sm relative">
              <div className="flex items-center gap-4">
                 <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600 shadow-inner"><User size={20} /></div>
                 <div>
                   <h2 className="font-bold text-gray-800 leading-tight">{activeChat.name}</h2>
                   <p className="text-xs text-gray-500 mt-0.5">+{activeChat.id.replace('@c.us', '')}</p>
                 </div>
              </div>
              <div className="flex items-center gap-2">
                 <button onClick={toggleContactStatus} className={`flex items-center gap-2 px-3 py-2 rounded-lg transition-colors font-medium text-sm shadow-sm border ${savedContacts.some(c => c.id === activeChat.id) ? 'bg-emerald-50 text-emerald-600 border-emerald-100 hover:bg-emerald-100' : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'}`}>
                    <UserPlus size={16}/> {savedContacts.some(c => c.id === activeChat.id) ? 'Cliente Validado' : 'Salvar na Agenda'}
                 </button>
                 <button onClick={() => setShowModal(true)} className="flex items-center gap-2 px-3 py-2 bg-indigo-50 text-indigo-600 rounded-lg hover:bg-indigo-100 transition-colors font-medium text-sm border border-indigo-100 shadow-sm">
                    <Clock size={16}/> Lembrete Individual
                 </button>
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-3 relative" style={{ backgroundColor: '#EFEAE2' }}>
              <div className="absolute inset-0 opacity-40 bg-[url('https://i.pinimg.com/736x/8c/98/99/8c98994518b575bfd8c949e91d20548b.jpg')] mix-blend-overlay pointer-events-none"></div>
              <div className="relative z-10 flex flex-col gap-3 h-full">
                {messages.filter((v,i,a)=>a.findIndex(t=>(t.id === v.id))===i).map((msg, i) => (
                  <div key={`${msg.id}-${i}`} className={`max-w-[75%] rounded-lg px-4 py-2 relative shadow-sm text-[15px] leading-relaxed ${msg.fromMe ? 'bg-[#d9fdd3] text-[#111b21] self-end rounded-tr-none' : 'bg-white text-[#111b21] self-start rounded-tl-none'}`}>
                    <p className="pb-3 break-words whitespace-pre-wrap">{msg.body}</p>
                    <span className="text-[10px] text-gray-500 absolute bottom-1 right-2">{formatTime(msg.timestamp)}</span>
                  </div>
                ))}
                <div ref={messagesEndRef} className="h-2 flex-shrink-0" />
              </div>
            </div>

            <form onSubmit={handleSend} className="p-4 bg-gray-50 border-t border-gray-200 flex items-end gap-3 z-10 relative">
              <div className="flex-1 bg-white border border-gray-300 rounded-2xl shadow-sm focus-within:ring-2 focus-within:ring-emerald-500 transition-all">
                <textarea rows={2} placeholder="Escreva uma mensagem..." value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => {if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();handleSend(e as any)}}} className="w-full bg-transparent border-none rounded-2xl resize-none py-3 px-4 outline-none text-[15px] font-medium text-gray-900 placeholder:text-gray-400 h-auto" />
              </div>
              <button type="submit" disabled={!draft.trim()} className="w-12 h-12 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-400 text-white rounded-full flex items-center justify-center shadow-md transition-all flex-shrink-0">
                 <Send size={18} className="translate-x-0.5 translate-y-0.5"/>
              </button>
            </form>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-gray-400 bg-gray-50 relative">
            <ShieldCheck size={64} className="mb-4 text-gray-300" />
            <p className="text-xl font-medium text-gray-600">WhatsApp CRM</p>
            <p className="text-sm mt-2">Nenhum chat selecionado.</p>
          </div>
        )}
      </div>

      {/* MODAL DE CRIAÇÃO DE ALERTA */}
      {showModal && (
         <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
            <div className="bg-white rounded-3xl max-w-md w-full p-7 shadow-2xl border border-gray-100">
               <div className="flex justify-between items-center mb-6">
                 <h2 className="text-xl font-bold flex items-center gap-2">
                   {viewMode === 'GLOBAL_ALERTS' ? <span className="text-emerald-600 flex items-center gap-2"><Bell size={24}/> Alerta Global</span> : <span className="text-indigo-600 flex items-center gap-2"><Clock size={24}/> Lembrete Individual</span>}
                 </h2>
                 <button onClick={() => setShowModal(false)} className="w-8 h-8 flex items-center justify-center bg-gray-100 rounded-full text-gray-500 hover:bg-gray-200 transition-colors text-xl leading-none">&times;</button>
               </div>
               
               <div className="flex flex-col gap-4">
                 <div>
                   <label className="block text-sm font-semibold text-gray-700 mb-1">Qual mensagem você quer enviar?</label>
                   <textarea rows={3} className="w-full border border-gray-300 rounded-xl p-3 text-[15px] font-medium text-gray-900 placeholder:text-gray-400 outline-none focus:ring-2 focus:ring-emerald-500 resize-none bg-white shadow-inner" value={alertForm.message} onChange={e => setAlertForm({...alertForm, message: e.target.value})} placeholder={viewMode === 'GLOBAL_ALERTS' ? "Ex: Prezado cliente, nossa loja fechará no feriado..." : "Ex: Olá! Lembrete do seu retorno com o dentista amanhã..."}/>
                 </div>
                 <div className="flex gap-4">
                    <div className="flex-1">
                      <label className="block text-sm font-semibold text-gray-700 mb-1">Data</label>
                      <input type="date" className="w-full border border-gray-300 bg-white shadow-inner rounded-xl p-2.5 text-[15px] font-medium text-gray-900 outline-none focus:ring-2 focus:ring-emerald-500" value={alertForm.date} onChange={e => setAlertForm({...alertForm, date: e.target.value})}/>
                    </div>
                    <div className="flex-1">
                      <label className="block text-sm font-semibold text-gray-700 mb-1">Hora</label>
                      <input type="time" className="w-full border border-gray-300 bg-white shadow-inner rounded-xl p-2.5 text-[15px] font-medium text-gray-900 outline-none focus:ring-2 focus:ring-emerald-500" value={alertForm.time} onChange={e => setAlertForm({...alertForm, time: e.target.value})}/>
                    </div>
                 </div>

                 <div className="flex items-center justify-between mt-2 bg-indigo-50 p-3.5 rounded-xl border border-indigo-100">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={alertForm.isRecurring} onChange={e => setAlertForm({...alertForm, isRecurring: e.target.checked})} className="w-4 h-4 text-indigo-600 rounded cursor-pointer"/>
                      <span className="text-sm font-semibold text-indigo-900">Mensagem Recorrente</span>
                    </label>
                    {alertForm.isRecurring && (
                      <select value={alertForm.interval} onChange={e => setAlertForm({...alertForm, interval: e.target.value})} className="border border-indigo-200 rounded-lg p-1.5 px-2 text-xs font-bold text-indigo-700 bg-white outline-none cursor-pointer">
                        <option value="DAILY">Diário</option>
                        <option value="WEEKLY">Semanal</option>
                        <option value="MONTHLY">Mensal</option>
                        <option value="YEARLY">Anual</option>
                      </select>
                    )}
                 </div>

                 <button onClick={() => createAlert(viewMode === 'GLOBAL_ALERTS')} className={`w-full py-4 rounded-xl text-white font-bold mt-4 shadow-md transition-all tracking-wide ${viewMode === 'GLOBAL_ALERTS' ? 'bg-emerald-600 hover:bg-emerald-700 hover:shadow-lg' : 'bg-indigo-600 hover:bg-indigo-700 hover:shadow-lg'}`}>
                    Agendar Mensagem
                 </button>

                 {/* Lista lembretes locais */}
                 {viewMode === 'CHATS' && activeChat && alerts.filter(a => a.contactId === activeChat.id).length > 0 && (
                   <div className="mt-4 pt-4 border-t border-gray-100 max-h-36 overflow-y-auto">
                      <h4 className="text-[10px] font-bold text-gray-400 mb-2 uppercase tracking-wide">Agendamentos Ativos com este cliente</h4>
                      {alerts.filter(a => a.contactId === activeChat.id).map(al => (
                        <div key={al.id} className="flex justify-between items-center text-xs py-2.5 border-b last:border-0 border-gray-100">
                          <div>
                            <span className="font-semibold text-gray-700 bg-gray-100 px-1.5 py-0.5 rounded">{formatIsoDate(al.scheduledAt)}</span>
                            <span className="text-gray-500 truncate block max-w-[220px] mt-1">{al.message}</span>
                          </div>
                          <button onClick={() => deleteAlert(al.id)} className="text-red-400 p-2 hover:bg-red-50 rounded-lg transition-colors" title="Cancelar Lembrete"><Trash2 size={16}/></button>
                        </div>
                      ))}
                   </div>
                 )}
               </div>
            </div>
         </div>
      )}
    </div>
  );
}
