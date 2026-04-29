'use client';

import React, { useState } from 'react';
import { ShieldCheck, Lock, Mail, ArrowRight, Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;
    
    setLoading(true);
    
    // Simulação do Auth (Fase 4): Geraremos um tenantId isolado a partir do email pro teste prático.
    // Ex: "joao@barbearia.com" vira "joao_barbearia_com"
    const parsedTenant = email.replace(/[^a-zA-Z0-9]/g, '_');

    setTimeout(() => {
      // Salva o "Token" do cliente na memória para o painel ler
      localStorage.setItem('@alertazap_tenant', parsedTenant);
      setLoading(false);
      
      // Redireciona o cliente pro Dashboard do WhatsApp dele!
      router.push('/painel');
    }, 1500);
  };

  return (
    <div className="flex h-screen w-full bg-[#EFEAE2] font-sans relative overflow-hidden">
      
      {/* Background Decorativo Estilo WhatsApp Web */}
      <div className="absolute inset-0 z-0">
        <div className="absolute top-0 left-0 w-full h-[30vh] bg-emerald-600"></div>
        <div className="absolute inset-0 opacity-30 bg-[url('https://i.pinimg.com/736x/8c/98/99/8c98994518b575bfd8c949e91d20548b.jpg')] mix-blend-overlay"></div>
      </div>

      <div className="relative z-10 flex w-full h-full items-center justify-center p-6">
        
        {/* Card Principal */}
        <div className="flex w-full max-w-4xl bg-white rounded-3xl shadow-2xl overflow-hidden min-h-[550px] border border-gray-100">
          
          {/* Lado Esquerdo - Branding */}
          <div className="hidden md:flex w-2/5 md:w-1/2 p-12 flex-col justify-between relative overflow-hidden bg-emerald-700 text-white">
            {/* Efeitos de Luz no Background */}
            <div className="absolute top-[-20%] left-[-20%] w-[140%] h-[140%] bg-emerald-500 rounded-full mix-blend-screen opacity-50 blur-3xl"></div>
            <div className="absolute bottom-[-10%] right-[-10%] w-[100%] h-[100%] bg-emerald-900 rounded-full mix-blend-multiply opacity-50 blur-3xl"></div>

            <div className="relative z-10 flex items-center gap-2">
              <ShieldCheck size={32} className="text-emerald-200" />
              <span className="text-xl font-bold tracking-wide">AlertaZap CRM</span>
            </div>

            <div className="relative z-10 py-10">
              <h1 className="text-4xl md:text-5xl font-extrabold leading-tight mb-6 text-white drop-shadow-sm">
                Conecte-se <br/> aos seus<br/> 
                <span className="text-emerald-200 inline-block mt-2">clientes.</span>
              </h1>
              <p className="text-emerald-100 text-[15px] font-medium max-w-sm leading-relaxed">
                Acesse o painel central para gerenciar disparos inteligentes e organizar 
                toda a comunicação do seu negócio de forma fluida.
              </p>
            </div>

            <div className="relative z-10">
               <p className="text-xs text-emerald-300 font-medium">© 2026 AlertaZap. Gerenciamento Fechado.</p>
            </div>
          </div>

          {/* Lado Direito - Formulário */}
          <div className="w-full md:w-1/2 p-8 sm:p-12 md:p-16 flex flex-col justify-center bg-white relative">
            <div className="mx-auto w-full max-w-sm">
              
              {/* Opção mobile title */}
              <div className="md:hidden flex items-center gap-2 mb-10 text-emerald-600">
                 <ShieldCheck size={28} />
                 <span className="text-xl font-bold tracking-wide">AlertaZap</span>
              </div>

              <div className="mb-10">
                <h2 className="text-3xl font-bold text-gray-900 mb-2">Bem-vindo de volta</h2>
                <p className="text-sm text-gray-500 font-medium tracking-wide">
                  Insira suas credenciais corporativas para entrar.
                </p>
              </div>

              <form onSubmit={handleLogin} className="space-y-6">
                
                {/* Input Email */}
                <div className="space-y-2">
                  <label className="text-sm font-bold text-gray-700 block">E-mail ou Usuário</label>
                  <div className="relative flex items-center focus-within:ring-2 focus-within:ring-emerald-500 rounded-xl bg-gray-50 border border-gray-200 transition-all shadow-inner">
                    <div className="pl-4 pr-2 text-gray-400">
                      <Mail size={18} />
                    </div>
                    <input 
                      type="email" 
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="admin@empresa.com.br" 
                      className="w-full p-4 pl-2 bg-transparent outline-none text-[15px] font-medium text-gray-900 placeholder:text-gray-400"
                    />
                  </div>
                </div>

                {/* Input Senha */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                     <label className="text-sm font-bold text-gray-700 block">Senha de Acesso</label>
                     <button type="button" className="text-xs font-bold text-emerald-600 hover:text-emerald-700 hover:underline">
                       Esqueceu a senha?
                     </button>
                  </div>
                  
                  <div className="relative flex items-center focus-within:ring-2 focus-within:ring-emerald-500 rounded-xl bg-gray-50 border border-gray-200 transition-all shadow-inner">
                    <div className="pl-4 pr-2 text-gray-400">
                      <Lock size={18} />
                    </div>
                    <input 
                      type="password" 
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••" 
                      className="w-full p-4 pl-2 bg-transparent outline-none text-[15px] font-medium text-gray-900 placeholder:text-gray-400"
                    />
                  </div>
                </div>

                {/* Submit */}
                <button 
                  type="submit" 
                  disabled={loading}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white p-4 rounded-xl font-bold flex items-center justify-center gap-2 transition-all shadow-md hover:shadow-lg mt-8"
                >
                  {loading ? (
                    <Loader2 size={20} className="animate-spin" />
                  ) : (
                    <>Acessar Painel <ArrowRight size={18} /></>
                  )}
                </button>

              </form>
              
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
