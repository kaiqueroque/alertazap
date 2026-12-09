// Resposta de IA local via Ollama. Sem dependência nova: usa o fetch nativo do Node 20+.
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://ollama:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen3:8b';

// Histórico curto por conversa, para a IA não esquecer o contexto.
// Chave inclui o tenant, porque o projeto é multi-tenant.
const historico = new Map(); // chave: `${tenantId}:${chatId}` -> [{ role, content }]

async function responderIA(tenantId, chatId, texto) {
  const chave = `${tenantId}:${chatId}`;
  const msgs = historico.get(chave) || [];
  msgs.push({ role: 'user', content: texto });
  if (msgs.length > 20) msgs.splice(0, msgs.length - 20); // últimas 10 trocas

  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      stream: false,
      messages: [
        {
          role: 'system',
          content:
            'Você é o atendente do AlertaZap no WhatsApp. Responda em português, de forma curta e direta. ' +
            'Se não souber responder, diga que vai passar para um humano, sem inventar informação.',
        },
        ...msgs,
      ],
    }),
  });
  if (!res.ok) throw new Error(`Ollama respondeu ${res.status}`);
  const data = await res.json();
  const resposta = (data.message?.content || '').trim();
  if (resposta) msgs.push({ role: 'assistant', content: resposta });
  historico.set(chave, msgs);
  return resposta;
}

module.exports = { responderIA };
