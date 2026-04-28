const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Client, LocalAuth } = require('whatsapp-web.js');
const cors = require('cors');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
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

client.initialize();

io.on('connection', (socket) => {
  console.log('Painel Frontend conectado:', socket.id);
  socket.emit('status', { status: currentStatus, qr: qrCodeData });
});

app.post('/api/send-message', async (req, res) => {
  if (currentStatus !== 'CONNECTED') {
    return res.status(400).json({ error: 'WhatsApp não está conectado' });
  }

  const { phone, message } = req.body;

  if (!phone || !message) {
    return res.status(400).json({ error: 'Telefone e mensagem são obrigatórios' });
  }

  try {
    const formattedPhone = `${phone.replace(/\\D/g, '')}@c.us`; 
    await client.sendMessage(formattedPhone, message);
    return res.status(200).json({ success: true, message: 'Mensagem enviada com sucesso!' });
  } catch (error) {
    console.error('Erro ao enviar mensagem:', error);
    return res.status(500).json({ error: 'Falha ao enviar mensagem', details: error.message });
  }
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`WhatsApp Server rodando na porta ${PORT}`);
});
