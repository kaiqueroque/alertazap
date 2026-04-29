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

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST', 'DELETE'] },
});

let qrCodeData = null;
let currentStatus = 'DISCONNECTED';

const client = new Client({
  authStrategy: new LocalAuth(),
  puppeteer: {
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  },
});

client.on('qr', (qr) => {
  console.log('QR Code recebido. Escaneie-o.');
  qrCodeData = qr;
  currentStatus = 'DISCONNECTED';
  io.emit('status', { status: currentStatus, qr: qrCodeData });
});

client.on('ready', () => {
  console.log('WhatsApp Client está conectado e pronto!');
  qrCodeData = null;
  currentStatus = 'CONNECTED';
  io.emit('status', { status: currentStatus });
});

client.on('disconnected', (reason) => {
  console.log('Client foi desconectado. Motivo:', reason);
  currentStatus = 'DISCONNECTED';
  qrCodeData = null;
  io.emit('status', { status: currentStatus });
  client.initialize(); 
});

client.on('message_create', async (message) => {
  if (message.from !== 'status@broadcast') {
    const isGroup = message.from.includes('@g.us') || message.to.includes('@g.us');
    if(isGroup) return; // Ignora grupos

    io.emit('new_message', {
      chatId: message.fromMe ? message.to : message.from,
      message: {
        id: message.id._serialized,
        body: message.body,
        fromMe: message.fromMe,
        timestamp: message.timestamp,
        author: message.author
      }
    });

    io.emit('refresh_chats');
  }
});

client.initialize();

io.on('connection', (socket) => {
  console.log('Painel Frontend conectado:', socket.id);
  socket.emit('status', { status: currentStatus, qr: qrCodeData });

  socket.on('get_chats', async () => {
    if (currentStatus === 'CONNECTED') {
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
        
        // Salva os contatos ativamente no banco para enviar Alertas no futuro
        for(let c of simplifiedChats) {
          await prisma.contact.upsert({
            where: { id: c.id },
            update: { name: c.name },
            create: { id: c.id, name: c.name }
          });
        }
          
        socket.emit('chats_data', simplifiedChats);
      } catch (err) {
        console.error('Erro ao buscar chats:', err);
      }
    }
  });

  socket.on('get_messages', async (chatId) => {
    try {
      const chat = await client.getChatById(chatId);
      const messages = await chat.fetchMessages({ limit: 50 }); 
      const simplifiedMsgs = messages.map(m => ({
        id: m.id._serialized,
        body: m.body,
        fromMe: m.fromMe,
        timestamp: m.timestamp,
        author: m.author
      }));
      socket.emit('messages_data', { chatId, messages: simplifiedMsgs });
      
      if(chat.unreadCount > 0) {
        await chat.sendSeen();
      }
    } catch (err) {
      console.error('Erro ao buscar msgs:', err);
    }
  });

  socket.on('send_message', async ({ chatId, text }) => {
    try {
      await client.sendMessage(chatId, text);
    } catch (error) {
      console.error('Erro SendMsg WS:', error);
    }
  });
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
        contactId: contactId || null
      }
    });
    return res.status(201).json(alert);
  } catch(e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/alerts', async (req, res) => {
  try {
    const alerts = await prisma.alert.findMany({ include: { contact: true }, orderBy: { scheduledAt: 'asc' } });
    return res.json(alerts);
  } catch(e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/alerts/:id', async (req, res) => {
  try {
    await prisma.alert.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch(e) {
    res.status(500).json({ error: e.message });
  }
});

// ======================================
// MOTOR DE DISPAROS CRON JOB
// ======================================
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

cron.schedule('* * * * *', async () => {
  if (currentStatus !== 'CONNECTED') return;

  try {
    const now = new Date();
    const activeAlerts = await prisma.alert.findMany({
      where: {
        status: 'ACTIVE',
        scheduledAt: { lte: now }
      }
    });

    if(activeAlerts.length > 0) {
       console.log(`Encontrados ${activeAlerts.length} alertas para agora! Iniciando disparos...`);
    }

    for(let alert of activeAlerts) {
      if (alert.isGlobal) {
        // Alerta Para Todos
        const allContacts = await prisma.contact.findMany();
        for (let contact of allContacts) {
          try {
            await client.sendMessage(contact.id, alert.message);
            await delay(6000); // 6 segundos de delay pra evitar ban global
          } catch(e) { 
            console.error(`Erro ao disparar Global para ${contact.id}:`, e);
          }
        }
      } else if (alert.contactId) {
        // Alerta Para Um Contato
        try {
          await client.sendMessage(alert.contactId, alert.message);
        } catch(e) { 
          console.error(`Erro ao disparar Alerta para ${alert.contactId}:`, e);
        }
      }

      // Rotina Pós-Disparo (Recorrência ou Descarte)
      if (alert.isRecurring && alert.recurringInterval) {
        let nextDate = new Date(alert.scheduledAt);
        if (alert.recurringInterval === 'DAILY') nextDate.setDate(nextDate.getDate() + 1);
        else if (alert.recurringInterval === 'WEEKLY') nextDate.setDate(nextDate.getDate() + 7);
        else if (alert.recurringInterval === 'MONTHLY') nextDate.setMonth(nextDate.getMonth() + 1);
        else if (alert.recurringInterval === 'YEARLY') nextDate.setFullYear(nextDate.getFullYear() + 1);
        else nextDate.setMonth(nextDate.getMonth() + 1); // Fallback
        
        // Evitar loop infinito se a scheduledAt tava mto velha
        if (nextDate <= new Date()) {
           nextDate = new Date();
           nextDate.setDate(nextDate.getDate() + 1);
        }

        await prisma.alert.update({
          where: { id: alert.id },
          data: { scheduledAt: nextDate }
        });
        console.log(`Alerta recurrente #${alert.id} reagendado para ${nextDate}`);
      } else {
        await prisma.alert.update({
          where: { id: alert.id },
          data: { status: 'COMPLETED' }
        });
        console.log(`Alerta #${alert.id} finalizado.`);
      }
    }
  } catch(e) {
    console.error('Erro na rotina de agendamentos:', e);
  }
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`WhatsApp Server rodando na porta ${PORT}`);
});
