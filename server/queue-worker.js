/**
 * server/queue-worker.js
 * 
 * Worker que consome os jobs da fila 'whatsapp-dispatch' do Redis.
 * É responsável por direcionar a mensagem para a sessão correta do Puppeteer
 * e gerenciar limites de requisições por Tenant para evitar suspensão por spam.
 */

const { Worker } = require('bullmq');
const IORedis = require('ioredis');

// Reutiliza a conexão do Redis
const redisConnection = new IORedis(process.env.REDIS_URL || 'redis://127.0.0.1:6379', {
  maxRetriesPerRequest: null,
});

// Delay auxiliar
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Inicializa o Worker do BullMQ.
 * Em um cenário real, você importaria a lista de sessões ativas do seu servidor express/socket.
 * 
 * @param {Map} activeSessions - Mapa contendo { tenantId: clientInstance } vindo do whatsapp-server.js
 * @param {Object} prismaInstance - Instância ativa do PrismaClient
 */
function startQueueWorker(activeSessions, prismaInstance) {
  const worker = new Worker(
    'whatsapp-dispatch',
    async (job) => {
      const { tenantId, contactId, messageText } = job.data;
      
      console.log(`[Worker] Processando Job ${job.id} para Tenant: ${tenantId}`);

      // 1. Busca a sessão do WhatsApp ativa do respectivo Tenant
      const client = activeSessions.get(tenantId);

      if (!client || !client.info) {
        console.warn(`[Worker] Tenant ${tenantId} desconectado ou inativo. Job falhou.`);
        throw new Error(`Sessão do WhatsApp indisponível para o Tenant: ${tenantId}`);
      }

      // 2. Rate Limiting Humano / Anti-Spam
      // Introduzimos um espaçamento dinâmico de 5 a 8 segundos entre disparos do mesmo Tenant
      const randomDelay = Math.floor(Math.random() * 3000) + 5000;
      console.log(`[Worker] Aplicando delay anti-spam de ${randomDelay}ms para o WhatsApp de ${tenantId}`);
      await sleep(randomDelay);

      try {
        // 3. Limpa o ID do contato de chaves do BD se houver (ex: tenant_5511... -> 5511...)
        const targetNumber = contactId.includes('_') ? contactId.split('_')[1] : contactId;

        // 4. Envia a mensagem física usando a biblioteca whatsapp-web.js
        const sentMessage = await client.sendMessage(targetNumber, messageText);
        console.log(`[Worker] Mensagem enviada com sucesso para ${targetNumber}`);

        // 5. Atualiza o banco de dados (se houver a tabela MessageLog evoluída)
        if (prismaInstance && prismaInstance.messageLog) {
          await prismaInstance.messageLog.create({
            data: {
              tenantId,
              contactId,
              messageText,
              status: 'SENT',
              sentAt: new Date(),
            }
          });
        }

        return { success: true, messageId: sentMessage.id._serialized };

      } catch (err) {
        console.error(`[Worker] Falha física ao enviar mensagem:`, err);

        // Atualiza banco com status de erro
        if (prismaInstance && prismaInstance.messageLog) {
          await prismaInstance.messageLog.create({
            data: {
              tenantId,
              contactId,
              messageText,
              status: 'FAILED',
              errorMsg: err.message,
            }
          });
        }

        throw err; // Força o BullMQ a tentar o retry de acordo com o backoff configurado
      }
    },
    {
      connection: redisConnection,
      concurrency: 5, // Processa até 5 mensagens simultâneas (distribuídas entre tenants)
    }
  );

  worker.on('completed', (job, result) => {
    console.log(`[Worker] Job ${job.id} concluído com sucesso:`, result);
  });

  worker.on('failed', (job, err) => {
    console.error(`[Worker] Job ${job.id} falhou após tentativas. Erro:`, err.message);
  });

  console.log('[Worker] Worker de disparos do BullMQ inicializado.');
  return worker;
}

module.exports = {
  startQueueWorker
};
