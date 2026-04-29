'use client';

import React, { useEffect, useState } from 'react';
import ChatPanel from '@/components/ChatPanel';
import { useRouter } from 'next/navigation';

export default function PainelPage() {
  const router = useRouter();
  const [tenantId, setTenantId] = useState<string | null>(null);

  useEffect(() => {
    // Busca na memória do navegador a chave de autenticação
    const savedTenant = localStorage.getItem('@alertazap_tenant');
    if (!savedTenant) {
      router.replace('/login');
    } else {
      setTenantId(savedTenant);
    }
  }, [router]);

  // Se não validou ainda, não mostra nada pra evitar piscada de tela
  if (!tenantId) return <div className="h-screen bg-[#EFEAE2] flex items-center justify-center">Carregando painel...</div>;

  return (
    <main>
      <ChatPanel tenantId={tenantId} />
    </main>
  );
}
