const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Client, LocalAuth } = require('whatsapp-web.js');
const cors = require('cors');
require('dotenv').config();

const { Pool } = require('pg');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('@prisma/client');

const connectionString = process.env.DATABASE_URL ? process.env.DATABASE_URL.replace(':6543', ':5432') : '';
const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });
const cron = require('node-cron');

const app = express();
app.use(cors());
app.use(express.json());

// Middleware Mestre que intercepta o TenantID da Request
app.use((req, res, next) => {
  req.tenantId = req.headers['x-tenant-id'] || 'default';
  next();
});

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*', methods: ['GET', 'POST', 'DELETE'] } });

// ======================================
// ENGINES MULTI-TENANT
// ======================================
const activeSessions = new Map();

function getOrCreateWhatsappClient(tenantId) {
  if (activeSessions.has(tenantId)) return activeSessions.get(tenantId);
  
  console.log(`[++] Inicializando Client Isolado para Tenant: ${tenantId}`);
  const client = new Client({
    authStrategy: new LocalAuth({ clientId: tenantId }),
    puppeteer: { args: ['--no-sandbox', '--disable-setuid-sandbox'] }
  });

  client.on('qr', (qr) => io.to(tenantId).emit('status', { status: 'DISCONNECTED', qr }));
  client.on('ready', () => io.to(tenantId).emit('status', { status: 'CONNECTED' }));
  client.on('disconnected', (reason) => {
    console.log(`[--] Client ${tenantId} Desconectou. Motivo: ${reason}`);
    io.to(tenantId).emit('status', { status: 'DISCONNECTED' });
    activeSessions.delete(tenantId);
    client.destroy();
  });
  
  client.on('message_create', async (message) => {
    if (message.from !== 'status@broadcast') {
      const isGroup = message.from.includes('@g.us') || message.to.includes('@g.us');
      if (isGroup) return;

      io.to(tenantId).emit('new_message', {
        chatId: message.fromMe ? message.to : message.from,
        message: { id: message.id._serialized, body: message.body, fromMe: message.fromMe, timestamp: message.timestamp, author: message.author }
      });
      io.to(tenantId).emit('refresh_chats');
    }
  });

  client.initialize().catch(e => console.error(`[!!] Erro ao iniciar client do Tenant ${tenantId}:`, e));
  activeSessions.set(tenantId, client);
  return client;
}

// ======================================
// WEBSOCKETS (FRONT-END PANEL)
// ======================================
io.on('connection', (socket) => {
  const tenantId = socket.handshake.query.tenantId || 'default';
  socket.join(tenantId);
  console.log(`Conexão Socket: ${socket.id} (Room Tenant: ${tenantId})`);

  const client = getOrCreateWhatsappClient(tenantId);

  // Status Check imediato se ele atualizou a tela
  if (client.info) socket.emit('status', { status: 'CONNECTED' });
  else socket.emit('status', { status: 'DISCONNECTED' });

  socket.on('get_chats', async () => {
    if (client.info) {
      try {
        const chats = await client.getChats();
        const simplifiedChats = chats
          .filter(c => !c.isGroup)
          .slice(0, 30)
          .map(c => ({
            id: c.id._serialized,
            name: c.name || c.number || 'Desconhecido',
            timestamp: c.timestamp,
            unreadCount: c.unreadCount
          }));
        socket.emit('chats_data', simplifiedChats);
      } catch (err) {}
    }
  });

  socket.on('get_messages', async (chatId) => {
    if (client.info) {
      try {
        const chat = await client.getChatById(chatId);
        const messages = await chat.fetchMessages({ limit: 50 });
        const simplifiedMsgs = messages.map(m => ({
          id: m.id._serialized, body: m.body, fromMe: m.fromMe, timestamp: m.timestamp, author: m.author
        }));
        socket.emit('messages_data', { chatId, messages: simplifiedMsgs });
        if (chat.unreadCount > 0) await chat.sendSeen();
      } catch (err) {}
    }
  });

  socket.on('send_message', async ({ chatId, text }) => {
    if (client.info) {
      try {
        await client.sendMessage(chatId, text);
      } catch (err) {}
    }
  });
});

// ======================================
// APIs CRUD DOS CONTATOS (OPT-IN VIP)
// ======================================
app.get('/api/contacts', async (req, res) => {
  try {
    const contacts = await prisma.contact.findMany({ where: { tenantId: req.tenantId } });
    return res.json(contacts);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/contacts', async (req, res) => {
  try {
    const { id, name } = req.body;
    let serializedId = id;
    if(!serializedId.includes('@')) serializedId = `${serializedId.replace(/\D/g, '')}@c.us`;
    
    // Check if exists
    let contact = await prisma.contact.findFirst({ where: { id: serializedId, tenantId: req.tenantId } });
    if(contact) {
      contact = await prisma.contact.update({ where: { id: serializedId }, data: { name } });
    } else {
      // Importante: No multi-tenant real, o ID precisa ser composto como @id(id, tenantId) no BD.
      // Como optamos pela chave primaria original no id bruto, se dois donos validam o mesmo numero bugaria.
      // Para driblar isso magicamente e isolarmos:
      contact = await prisma.contact.create({
        data: { id: `${req.tenantId}_${serializedId}`, name, tenantId: req.tenantId } // <--- Correção Vital
      });
    }
    return res.status(201).json(contact);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/contacts/:id', async (req, res) => {
  try {
    await prisma.contact.delete({ where: { id: `${req.tenantId}_${req.params.id}`, tenantId: req.tenantId } });
    res.json({ success: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// ======================================
// APIs CRUD DOS ALERTAS
// ======================================
app.post('/api/alerts', async (req, res) => {
  try {
    const { message, scheduledAt, isRecurring, recurringInterval, isGlobal, contactId } = req.body;
    const alert = await prisma.alert.create({
      data: {
        message, 
        scheduledAt: new Date(scheduledAt),
        isRecurring: !!isRecurring, 
        recurringInterval: recurringInterval || null, 
        isGlobal: !!isGlobal, 
        contactId: contactId ? `${req.tenantId}_${contactId}` : null,
        tenantId: req.tenantId
      }
    });
    return res.status(201).json(alert);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/alerts', async (req, res) => {
  try {
    const alerts = await prisma.alert.findMany({ 
       where: { tenantId: req.tenantId },
       include: { contact: true }, 
       orderBy: { scheduledAt: 'asc' } 
    });
    return res.json(alerts);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/alerts/:id', async (req, res) => {
  try {
    await prisma.alert.delete({ where: { id: req.params.id, tenantId: req.tenantId } });
    res.json({ success: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// ======================================
// MOTOR DE DISPAROS CRON JOB
// ======================================
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

cron.schedule('* * * * *', async () => {
  try {
    const activeAlerts = await prisma.alert.findMany({
      where: { status: 'ACTIVE', scheduledAt: { lte: new Date() } }
    });

    for(let alert of activeAlerts) {
      const client = activeSessions.get(alert.tenantId);
      
      // Se não há Client conectado para o dono do Alerta, pulamos.
      if (!client || !client.info) {
        console.log(`Tenant ${alert.tenantId} Desconectado. Pulando alerta #${alert.id}.`);
        continue;
      }

      if (alert.isGlobal) {
        const allContacts = await prisma.contact.findMany({ where: { tenantId: alert.tenantId } });
        for (let contact of allContacts) {
           const targetNumber = contact.id.replace(`${alert.tenantId}_`, ''); // desfaz nossa chave isolada
           try {
             await client.sendMessage(targetNumber, alert.message);
             await delay(6000); // 6 segundos de delay pra evitar ban global
           } catch(e) { console.error(`Erro Global:`, e); }
        }
      } else if (alert.contactId) {
        const targetNumber = alert.contactId.replace(`${alert.tenantId}_`, '');
        try {
          await client.sendMessage(targetNumber, alert.message);
        } catch(e) {}
      }

      // Rotina Pós-Disparo (Recorrência ou Descarte)
      if (alert.isRecurring && alert.recurringInterval) {
        let nextDate = new Date(alert.scheduledAt);
        if (alert.recurringInterval === 'DAILY') nextDate.setDate(nextDate.getDate() + 1);
        else if (alert.recurringInterval === 'WEEKLY') nextDate.setDate(nextDate.getDate() + 7);
        else if (alert.recurringInterval === 'MONTHLY') nextDate.setMonth(nextDate.getMonth() + 1);
        else if (alert.recurringInterval === 'YEARLY') nextDate.setFullYear(nextDate.getFullYear() + 1);
        else nextDate.setMonth(nextDate.getMonth() + 1);
        
        if (nextDate <= new Date()) {
           nextDate = new Date();
           nextDate.setDate(nextDate.getDate() + 1);
        }
        await prisma.alert.update({ where: { id: alert.id }, data: { scheduledAt: nextDate }});
      } else {
        await prisma.alert.update({ where: { id: alert.id }, data: { status: 'COMPLETED' }});
      }
    }
  } catch(e) {
    console.error('Erro no motor cron:', e);
  }
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Multi-Tenant WhatsApp Server rodando na porta ${PORT}`);
});
