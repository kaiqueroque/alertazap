/**
 * server/queue.js
 * 
 * Implementação de referência para o gerenciamento de filas de disparos do AlertaZap.
 * Utiliza o BullMQ e Redis para garantir entrega resiliente e controle de vazão (rate limiting).
 * 
 * Para rodar este arquivo em produção:
 * 1. Instalar as dependências: npm install bullmq ioredis
 * 2. Ter um servidor Redis rodando (local ou nuvem)
 */

const { Queue } = require('bullmq');
const QueueMQ = require('bullmq').Queue;
const IORedis = require('ioredis');

// Configuração da conexão do Redis
const redisConnection = new IORedis(process.env.REDIS_URL || 'redis://127.0.0.1:6379', {
  maxRetriesPerRequest: null, // Requisito do BullMQ
});

// Inicialização da fila de mensagens do WhatsApp
const whatsappQueue = new Queue('whatsapp-dispatch', {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3, // Tenta até 3 vezes se falhar
    backoff: {
      type: 'exponential',
      delay: 60000, // Primeira tentativa após 1 minuto, depois 2min, 4min...
    },
    removeOnComplete: true, // Limpa da memória após enviar com sucesso
    removeOnFail: false, // Mantém falhas na fila para análise/reprocessamento
  }
});

/**
 * Adiciona uma mensagem na fila de envios com delay e rate-limiting por Tenant.
 * 
 * @param {Object} params
 * @param {string} params.tenantId - ID do cliente SaaS disparador
 * @param {string} params.contactId - ID do contato de destino (WhatsApp ID)
 * @param {string} params.messageText - Conteúdo da mensagem
 * @param {Date} [params.sendAt] - Horário agendado para o envio
 */
async function enqueueMessage({ tenantId, contactId, messageText, sendAt }) {
  const now = Date.now();
  const targetTime = sendAt ? new Date(sendAt).getTime() : now;
  const delayMs = Math.max(0, targetTime - now);

  // Criamos uma chave de agrupamento única por Tenant para que o worker
  // consiga limitar a taxa de envio daquele WhatsApp específico.
  const jobId = `${tenantId}_${contactId}_${targetTime}`;

  const job = await whatsappQueue.add(
    'send-message-job',
    {
      tenantId,
      contactId,
      messageText,
    },
    {
      jobId,
      delay: delayMs,
      // Opcional: Prioridade (VIPs enviam primeiro)
      priority: 10,
    }
  );

  console.log(`[Queue] Mensagem enfileirada com sucesso. JobID: ${job.id} (Delay: ${delayMs}ms)`);
  return job;
}

module.exports = {
  whatsappQueue,
  enqueueMessage,
  redisConnection
};
