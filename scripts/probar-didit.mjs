// Uso: node --env-file=.env.local scripts\probar-didit.mjs
// Crea una sesión de prueba en Didit con tu API key y workflow. No imprime claves.
const apiKey = process.env.DIDIT_API_KEY;
const workflowId = process.env.DIDIT_WORKFLOW_ID;

console.log('DIDIT_API_KEY:', apiKey ? `definida (${apiKey.length} caracteres)` : 'FALTA');
console.log('DIDIT_WORKFLOW_ID:', workflowId ? `definido (${workflowId.length} caracteres)` : 'FALTA');
if (!apiKey || !workflowId) process.exit(1);

const res = await fetch('https://verification.didit.me/v3/session/', {
  method: 'POST',
  headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    workflow_id: workflowId,
    vendor_data: 'prueba-vela',
    callback: 'https://www.myvelapp.com/pendiente',
  }),
});
const data = await res.json().catch(() => null);
console.log('HTTP', res.status);
console.log(JSON.stringify(data, null, 2));