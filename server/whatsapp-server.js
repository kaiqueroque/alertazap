const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Client, LocalAuth } = require('whatsapp-web.js');
const cors = require('cors');
require('dotenv').config();

const { Pool } = require('pg');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('@prisma/client');

const connectionString = process.env.DATABASE_URL
  ? process.env.DATABASE_URL.replace(':6543', ':5432')
  : '';
const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });
const cron = require('node-cron');

// Auto-resposta com IA local (Ollama) — ver server/ai.js
const { responderIA } = require('./ai');

const app = express();
app.use(cors());
app.use(express.json());

// Middleware: extrai tenantId do header de cada request REST
app.use((req, res, next) => {
  req.tenantId = req.headers['x-tenant-id'] || 'default';
  next();
});

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] },
});

// ======================================
// SESSION MANAGER (Multi-Tenant)
// ======================================
const activeSessions = new Map();

function getOrCreateWhatsappClient(tenantId) {
  if (activeSessions.has(tenantId)) return activeSessions.get(tenantId);

  // Sanitiza o clientId: apenas alfanuméricos, hifens e underscores
  const safeId = tenantId.replace(/[^a-zA-Z0-9_-]/g, '_');
  console.log(`[++] Inicializando Client para Tenant: ${safeId}`);

  const client = new Client({
    authStrategy: new LocalAuth({ clientId: safeId }),
    puppeteer: { args: ['--no-sandbox', '--disable-setuid-sandbox'] },
  });

  client.on('qr', (qr) => io.to(tenantId).emit('status', { status: 'DISCONNECTED', qr }));
  client.on('ready', () => io.to(tenantId).emit('status', { status: 'CONNECTED' }));
  client.on('disconnected', (reason) => {
    console.log(`[--] Client ${safeId} desconectou. Motivo: ${reason}`);
    io.to(tenantId).emit('status', { status: 'DISCONNECTED' });
    activeSessions.delete(tenantId);
    client.destroy();
  });

  client.on('message_create', async (message) => {
    if (message.from === 'status@broadcast') return;
    const isGroup =
      message.from.includes('@g.us') || message.to.includes('@g.us');
    if (isGroup) return;

    io.to(tenantId).emit('new_message', {
      chatId: message.fromMe ? message.to : message.from,
      message: {
        id: message.id._serialized,
        body: message.body,
        fromMe: message.fromMe,
        timestamp: message.timestamp,
        author: message.author,
      },
    });
    io.to(tenantId).emit('refresh_chats');

    // Auto-resposta com IA: só para mensagens recebidas, nunca para as enviadas pelo bot.
    // Sem o `!message.fromMe`, o bot responderia às próprias mensagens em loop.
    if (!message.fromMe && message.body && message.body.trim()) {
      try {
        const resposta = await responderIA(tenantId, message.from, message.body.trim());
        if (resposta) await client.sendMessage(message.from, resposta);
      } catch (err) {
        console.error('[IA] Falha ao responder, mensagem ignorada:', err.message);
        // Não responde nada em caso de erro: melhor silêncio do que uma resposta errada.
      }
    }
  });

  client
    .initialize()
    .catch((e) =>
      console.error(`[!!] Erro ao iniciar client do Tenant ${safeId}:`, e)
    );
  activeSessions.set(tenantId, client);
  return client;
}

// ======================================
// WEBSOCKETS
// ======================================
io.on('connection', (socket) => {
  const tenantId = socket.handshake.query.tenantId || 'default';
  socket.join(tenantId);
  console.log(`Socket: ${socket.id} (Tenant: ${tenantId})`);

  const client = getOrCreateWhatsappClient(tenantId);
  socket.emit('status', {
    status: client.info ? 'CONNECTED' : 'DISCONNECTED',
  });

  socket.on('get_chats', async () => {
    if (!client.info) return;
    try {
      const chats = await client.getChats();
      const simplified = chats
        .filter((c) => !c.isGroup)
        .slice(0, 30)
        .map((c) => ({
          id: c.id._serialized,
          name: c.name || c.number || 'Desconhecido',
          timestamp: c.timestamp,
          unreadCount: c.unreadCount,
        }));
      socket.emit('chats_data', simplified);
    } catch (err) {
      console.error('Erro ao buscar chats:', err);
    }
  });

  socket.on('get_messages', async (chatId) => {
    if (!client.info) return;
    try {
      const chat = await client.getChatById(chatId);
      const messages = await chat.fetchMessages({ limit: 50 });
      socket.emit('messages_data', {
        chatId,
        messages: messages.map((m) => ({
          id: m.id._serialized,
          body: m.body,
          fromMe: m.fromMe,
          timestamp: m.timestamp,
          author: m.author,
        })),
      });
      if (chat.unreadCount > 0) await chat.sendSeen();
    } catch (err) {
      console.error('Erro ao buscar msgs:', err);
    }
  });

  socket.on('send_message', async ({ chatId, text }) => {
    if (!client.info) return;
    try {
      await client.sendMessage(chatId, text);
    } catch (err) {
      console.error('Erro SendMsg:', err);
    }
  });
});

// ======================================
// API: CONTATOS (OPT-IN VIP)
// ======================================
app.get('/api/contacts', async (req, res) => {
  try {
    const contacts = await prisma.contact.findMany({
      where: { tenantId: req.tenantId },
    });
    res.json(contacts);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/contacts', async (req, res) => {
  try {
    const { id, name } = req.body;
    let wid = id;
    if (!wid.includes('@')) wid = `${wid.replace(/\D/g, '')}@c.us`;
    const compositeId = `${req.tenantId}_${wid}`;

    const existing = await prisma.contact.findFirst({
      where: { id: compositeId, tenantId: req.tenantId },
    });
    const contact = existing
      ? await prisma.contact.update({
          where: { id: compositeId },
          data: { name },
        })
      : await prisma.contact.create({
          data: { id: compositeId, name, tenantId: req.tenantId },
        });

    res.status(201).json(contact);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.patch('/api/contacts/:id/funnel', async (req, res) => {
  try {
    const { funnelStage } = req.body;
    const validStages = ['LEAD', 'PROSPECT', 'CUSTOMER', 'VIP', 'INACTIVE'];
    if (!validStages.includes(funnelStage))
      return res.status(400).json({ error: 'funnelStage inválido' });

    const contact = await prisma.contact.update({
      where: { id: `${req.tenantId}_${req.params.id}` },
      data: { funnelStage },
    });
    res.json(contact);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/contacts/:id', async (req, res) => {
  try {
    await prisma.contact.delete({
      where: { id: `${req.tenantId}_${req.params.id}` },
    });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ======================================
// API: ALERTAS (Agendamentos simples)
// ======================================
app.get('/api/alerts', async (req, res) => {
  try {
    const alerts = await prisma.alert.findMany({
      where: { tenantId: req.tenantId },
      include: { contact: true },
      orderBy: { scheduledAt: 'asc' },
    });
    res.json(alerts);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/alerts', async (req, res) => {
  try {
    const {
      message,
      scheduledAt,
      isRecurring,
      recurringInterval,
      isGlobal,
      contactId,
    } = req.body;
    const alert = await prisma.alert.create({
      data: {
        message,
        scheduledAt: new Date(scheduledAt),
        isRecurring: !!isRecurring,
        recurringInterval: recurringInterval || null,
        isGlobal: !!isGlobal,
        contactId: contactId ? `${req.tenantId}_${contactId}` : null,
        tenantId: req.tenantId,
      },
    });
    res.status(201).json(alert);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/alerts/:id', async (req, res) => {
  try {
    await prisma.alert.delete({
      where: { id: req.params.id, tenantId: req.tenantId },
    });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ======================================
// API: CAMPANHAS
// ======================================
app.get('/api/campaigns', async (req, res) => {
  try {
    const campaigns = await prisma.campaign.findMany({
      where: { tenantId: req.tenantId },
      orderBy: { scheduledAt: 'asc' },
    });
    res.json(campaigns);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/campaigns', async (req, res) => {
  try {
    const { name, messageText, scheduledAt } = req.body;
    if (!name || !messageText || !scheduledAt)
      return res.status(400).json({ error: 'Campos obrigatórios: name, messageText, scheduledAt' });

    const campaign = await prisma.campaign.create({
      data: {
        name,
        messageText,
        scheduledAt: new Date(scheduledAt),
        tenantId: req.tenantId,
      },
    });
    res.status(201).json(campaign);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/campaigns/:id', async (req, res) => {
  try {
    await prisma.campaign.delete({
      where: { id: req.params.id, tenantId: req.tenantId },
    });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ======================================
// API: WORKFLOWS (Réguas de automação)
// ======================================
app.get('/api/workflows', async (req, res) => {
  try {
    const workflows = await prisma.workflow.findMany({
      where: { tenantId: req.tenantId },
      include: { steps: { orderBy: { order: 'asc' } } },
    });
    res.json(workflows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/workflows', async (req, res) => {
  try {
    const { name, triggerEvent, steps } = req.body;
    if (!name || !triggerEvent)
      return res.status(400).json({ error: 'name e triggerEvent são obrigatórios' });

    const workflow = await prisma.workflow.create({
      data: {
        name,
        triggerEvent,
        tenantId: req.tenantId,
        steps: {
          create: (steps || []).map((s, idx) => ({
            order: s.order ?? idx + 1,
            delayDays: s.delayDays ?? 0,
            delayHours: s.delayHours ?? 0,
            messageText: s.messageText,
          })),
        },
      },
      include: { steps: true },
    });
    res.status(201).json(workflow);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.patch('/api/workflows/:id/toggle', async (req, res) => {
  try {
    const wf = await prisma.workflow.findUnique({ where: { id: req.params.id } });
    if (!wf || wf.tenantId !== req.tenantId)
      return res.status(404).json({ error: 'Workflow não encontrado' });

    const updated = await prisma.workflow.update({
      where: { id: req.params.id },
      data: { isActive: !wf.isActive },
    });
    res.json(updated);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/workflows/:id', async (req, res) => {
  try {
    await prisma.workflow.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ======================================
// API: MÉTRICAS
// ======================================
app.get('/api/metrics', async (req, res) => {
  try {
    const [
      totalContacts,
      totalAlerts,
      activeAlerts,
      totalCampaigns,
      pendingCampaigns,
      completedCampaigns,
      logsSent,
      logsFailed,
    ] = await Promise.all([
      prisma.contact.count({ where: { tenantId: req.tenantId } }),
      prisma.alert.count({ where: { tenantId: req.tenantId } }),
      prisma.alert.count({ where: { tenantId: req.tenantId, status: 'ACTIVE' } }),
      prisma.campaign.count({ where: { tenantId: req.tenantId } }),
      prisma.campaign.count({ where: { tenantId: req.tenantId, status: 'PENDING' } }),
      prisma.campaign.count({ where: { tenantId: req.tenantId, status: 'COMPLETED' } }),
      prisma.messageLog.count({ where: { tenantId: req.tenantId, status: 'SENT' } }),
      prisma.messageLog.count({ where: { tenantId: req.tenantId, status: 'FAILED' } }),
    ]);

    const funnelDistribution = await prisma.contact.groupBy({
      by: ['funnelStage'],
      where: { tenantId: req.tenantId },
      _count: { id: true },
    });

    res.json({
      contacts: { total: totalContacts, byStage: funnelDistribution },
      alerts: { total: totalAlerts, active: activeAlerts },
      campaigns: {
        total: totalCampaigns,
        pending: pendingCampaigns,
        completed: completedCampaigns,
      },
      messages: {
        sent: logsSent,
        failed: logsFailed,
        deliveryRate:
          logsSent + logsFailed > 0
            ? Math.round((logsSent / (logsSent + logsFailed)) * 100)
            : 0,
      },
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ======================================
// MOTOR DE DISPAROS CRON JOB
// ======================================
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

cron.schedule('* * * * *', async () => {
  try {
    const now = new Date();

    // --- Alertas simples ---
    const activeAlerts = await prisma.alert.findMany({
      where: { status: 'ACTIVE', scheduledAt: { lte: now } },
    });

    for (const alert of activeAlerts) {
      const client = activeSessions.get(alert.tenantId);
      if (!client || !client.info) continue;

      if (alert.isGlobal) {
        const contacts = await prisma.contact.findMany({
          where: { tenantId: alert.tenantId },
        });
        for (const contact of contacts) {
          const target = contact.id.replace(`${alert.tenantId}_`, '');
          try {
            await client.sendMessage(target, alert.message);
            await delay(6000);
          } catch (e) {
            console.error(`Erro disparo global:`, e.message);
          }
        }
      } else if (alert.contactId) {
        const target = alert.contactId.replace(`${alert.tenantId}_`, '');
        try {
          await client.sendMessage(target, alert.message);
        } catch (e) {
          console.error(`Erro disparo individual:`, e.message);
        }
      }

      // Reagendar ou completar
      if (alert.isRecurring && alert.recurringInterval) {
        let nextDate = new Date(alert.scheduledAt);
        if (alert.recurringInterval === 'DAILY') nextDate.setDate(nextDate.getDate() + 1);
        else if (alert.recurringInterval === 'WEEKLY') nextDate.setDate(nextDate.getDate() + 7);
        else if (alert.recurringInterval === 'MONTHLY') nextDate.setMonth(nextDate.getMonth() + 1);
        else if (alert.recurringInterval === 'YEARLY') nextDate.setFullYear(nextDate.getFullYear() + 1);
        if (nextDate <= now) {
          nextDate = new Date();
          nextDate.setDate(nextDate.getDate() + 1);
        }
        await prisma.alert.update({ where: { id: alert.id }, data: { scheduledAt: nextDate } });
      } else {
        await prisma.alert.update({ where: { id: alert.id }, data: { status: 'COMPLETED' } });
      }
    }

    // --- Campanhas ---
    const pendingCampaigns = await prisma.campaign.findMany({
      where: { status: 'PENDING', scheduledAt: { lte: now } },
    });

    for (const campaign of pendingCampaigns) {
      const client = activeSessions.get(campaign.tenantId);
      if (!client || !client.info) continue;

      await prisma.campaign.update({
        where: { id: campaign.id },
        data: { status: 'PROCESSING' },
      });

      const contacts = await prisma.contact.findMany({
        where: { tenantId: campaign.tenantId },
      });

      let failed = 0;
      for (const contact of contacts) {
        const target = contact.id.replace(`${campaign.tenantId}_`, '');
        try {
          await client.sendMessage(target, campaign.messageText);
          await prisma.messageLog.create({
            data: {
              tenantId: campaign.tenantId,
              contactId: contact.id,
              campaignId: campaign.id,
              messageText: campaign.messageText,
              status: 'SENT',
              sentAt: new Date(),
            },
          });
          await delay(7000);
        } catch (e) {
          failed++;
          await prisma.messageLog.create({
            data: {
              tenantId: campaign.tenantId,
              contactId: contact.id,
              campaignId: campaign.id,
              messageText: campaign.messageText,
              status: 'FAILED',
              errorMsg: e.message,
            },
          });
        }
      }

      await prisma.campaign.update({
        where: { id: campaign.id },
        data: { status: failed === contacts.length && contacts.length > 0 ? 'FAILED' : 'COMPLETED' },
      });
    }
  } catch (e) {
    console.error('Erro no motor cron:', e);
  }
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`[AlertaZap] Multi-Tenant Server rodando na porta ${PORT}`);
});
