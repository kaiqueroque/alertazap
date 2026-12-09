# AlertaZap - CRM e Agendador de Lembretes Automáticos para WhatsApp 🚀

Um painel completo desenvolvido com **Next.js**, **Node.js**, **Prisma**, **Supabase** e **WhatsApp Web.js**. 
Permite visualizar todas as conversas do seu WhatsApp em tempo real, além de automatizar o agendamento de mensagens periódicas tanto localmente (para contatos específicos) quanto globalmente (uma mesma mensagem para toda a sua lista de clientes).

## Arquitetura do Projeto

O sistema foi estipulado em uma arquitetura de servidores duplos, garantindo a solidez da sessão do WhatsApp e WebSockets sem perder a leveza de renderização do front-end em React:
- **`server/whatsapp-server.js`**: O "Back-end stateful" em Node.js puro. Responsável por iniciar a instância "headless" do Chrome pelo Puppeteer que faz login no WhatsApp. Contém o relógio (Cron) e todo o ciclo de vida e envio de mensagens para evitar desconexões ou bugs do Vercel/Next.js. Aqui ficam as APIs HTTP/WS (`http://localhost:3001`).
- **`src` (Front-end)**: Aplicação web desenvolvida com Next.js (App Router), Tailwind CSS e Lucide-React (`http://localhost:3000`).

## 🛠 Como Instalar

1. Instale todas as dependências no diretório raiz:
```bash
npm install
```

2. Configure seu banco de dados Supabase:
Copie o arquivo `.env.example` para `.env` (na raiz do projeto) e preencha a URL de conexão do PostgreSQL do seu Supabase (`DATABASE_URL` e `DIRECT_URL`).

3. Sincronize (Compile) os modelos do Prisma. Rode o comando a seguir para conectar na Nuvem e gerar as tabelas de Contatos e Alertas:
```bash
npx prisma generate
```

## 🚀 Como Executar Localmente

Você precisará de **dois terminais simultâneos**. O Front-end só renderiza devidamente caso o Server do WhatsApp esteja on.

1. **Terminal 1 (Backend Node.js & CronJobs)**:
   ```bash
   node server/whatsapp-server.js
   ```
2. **Terminal 2 (Frontend Next.js Interface)**:
   ```bash
   npm run dev
   ```

Acesso via: `http://localhost:3000`

## 📖 Funcionalidades
1. **Chat em Tempo Real**: Veja e responda conversas ao vivo.
2. **Lembrete Individual:** Defina Data e Hora exata para enviar uma mensagem automatizada a um cliente X. Pode ativar repetição contínua também (Diário, Semanal, Mensal ou Anual). *Ótimo para retorno ao Dentista, Troca de Óleo, Mensalidades.*
3. **Disparo em Massa (Globais):** Acesse a aba esquerda de "Disparos Globais". Qualquer lembrete Global será enviado, na Data e Hora estipulada, individualmente com intervalo fixo de disparo anti-ban, para TODOS os membros previamente salvos nas últimas conversas do seu banco de dados.

## 🗃 Prisma & Supabase
O envio de chaves de ambiente é via Supabase. A configuração principal de Dialeto do Prisma está estruturada em `prisma.config.ts`.
Sempre que editar o `prisma/schema.prisma` adicione a migração puxando o dialeto:

```bash
npx prisma db push --accept-data-loss
npx prisma generate
```

## 🤖 IA local no Docker (Ollama)

O servidor do WhatsApp responde mensagens recebidas automaticamente com IA local e gratuita (Ollama + `qwen3:8b`, sem custo por mensagem). A auto-resposta vive em `server/ai.js` e é chamada no `client.on('message_create')` em `server/whatsapp-server.js`.

Para subir tudo no Docker:

```bash
docker compose up --build -d
docker compose exec ollama ollama pull qwen3:8b
```

Depois escaneie o QR Code como hoje e mande uma mensagem de outro número para o número conectado.

Variáveis (com padrão, só mude se precisar): `OLLAMA_URL` (padrão `http://ollama:11434`) e `OLLAMA_MODEL` (padrão `qwen3:8b`).

Avisos: o `whatsapp-web.js` é não oficial e pode levar a banimento — não use o número pessoal. O `qwen3:8b` pede ~16 GB de RAM e, sem GPU, cada resposta pode levar 10–30 s.
