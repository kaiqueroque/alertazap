'use client';

import React, { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { QRCodeSVG } from 'qrcode.react';
import { ShieldAlert, ShieldCheck, Send, Loader2 } from 'lucide-react';

const SOCKET_URL = 'http://localhost:3001';

export default function WhatsappDashboard() {
  const [status, setStatus] = useState<'DISCONNECTED' | 'CONNECTED'>('DISCONNECTED');
  const [qrCode, setQrCode] = useState<string | null>(null);
  
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [sendState, setSendState] = useState<'IDLE' | 'LOADING' | 'SUCCESS' | 'ERROR'>('IDLE');
  const [feedbackMsg, setFeedbackMsg] = useState('');

  useEffect(() => {
    const socket = io(SOCKET_URL);

    socket.on('status', (data) => {
      setStatus(data.status);
      if (data.qr) {
        setQrCode(data.qr);
      } else {
        setQrCode(null);
      }
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendState('LOADING');
    setFeedbackMsg('Enviando...');

    try {
      const resp = await fetch(`${SOCKET_URL}/api/send-message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, message }),
      });

      if (resp.ok) {
        setSendState('SUCCESS');
        setFeedbackMsg('Mensagem enviada com sucesso!');
        setMessage('');
      } else {
        const errorData = await resp.json();
        throw new Error(errorData.error || 'Erro desconhecido');
      }
    } catch (err: any) {
      setSendState('ERROR');
      setFeedbackMsg(err.message || 'Falha ao enviar. Verifique logs.');
    } setTimeout(() => {
      setSendState(prev => prev === 'ERROR' ? prev : 'IDLE');
    }, 4000);
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col items-center p-8 font-sans">
      <div className="w-full max-w-2xl bg-white shadow-xl rounded-2xl p-8 border border-gray-100">
        <div className="flex items-center justify-between mb-8 pb-6 border-b border-gray-100">
          <div>
            <h1 className="text-2xl font-bold text-gray-800">Sistema de Notificação</h1>
            <p className="text-gray-500 text-sm mt-1">Serviço de Push via WhatsApp</p>
          </div>
          
          <div className="flex items-center gap-2 px-4 py-2 rounded-full font-medium shadow-sm transition-all"
            style={{ backgroundColor: status === 'CONNECTED' ? '#ecfdf5' : '#fef2f2', color: status === 'CONNECTED' ? '#059669' : '#dc2626' }}>
            {status === 'CONNECTED' ? <ShieldCheck size={20} /> : <ShieldAlert size={20} />}
            <span>{status === 'CONNECTED' ? 'Conectado' : 'Desconectado'}</span>
          </div>
        </div>

        {status === 'DISCONNECTED' && (
          <div className="flex flex-col items-center justify-center p-6 bg-gray-50 rounded-xl border border-dashed border-gray-200">
            <h2 className="text-lg font-semibold text-gray-700 mb-4">Autenticação Necessária</h2>
            <p className="text-sm text-gray-500 mb-6 text-center">
              Abra o WhatsApp no seu celular, vá em "Aparelhos Conectados" e escaneie o código abaixo.
            </p>
            {qrCode ? (
              <div className="bg-white p-4 rounded-lg shadow-sm">
                <QRCodeSVG value={qrCode} size={256} className="transition-opacity duration-300" />
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center h-64 text-gray-400">
                <Loader2 className="animate-spin mb-4" size={32} />
                <p>Gerando QR Code...</p>
              </div>
            )}
          </div>
        )}

        {status === 'CONNECTED' && (
          <form onSubmit={handleSendMessage} className="flex flex-col gap-5">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Telefone / DDI + DDD + Número</label>
              <input
                type="text"
                placeholder="Ex: 5511999999999"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
              />
            </div>
            
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Mensagem</label>
              <textarea
                rows={4}
                required
                placeholder="Digite a mensagem de notificação..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all resize-none"
              />
            </div>

            <button
              type="submit"
              disabled={sendState === 'LOADING'}
              className="flex items-center justify-center gap-2 w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-3 px-6 rounded-lg shadow-md transition-all disabled:opacity-75 disabled:cursor-not-allowed mt-2"
            >
              {sendState === 'LOADING' ? <Loader2 size={20} className="animate-spin" /> : <Send size={20} />}
              {sendState === 'LOADING' ? 'Enviando...' : 'Disparar Mensagem'}
            </button>

            {sendState === 'SUCCESS' && (
              <div className="p-4 bg-green-50 border border-green-200 text-green-700 rounded-lg text-sm flex items-center justify-center gap-2 font-medium">
                <ShieldCheck size={18} /> {feedbackMsg}
              </div>
            )}
            {sendState === 'ERROR' && (
              <div className="p-4 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm flex items-center justify-center gap-2 font-medium">
                <ShieldAlert size={18} /> {feedbackMsg}
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
