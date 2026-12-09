/**
 * lib/email/verificacion.ts
 *
 * Envío de correos transaccionales de Vela con Resend.
 * Variables: RESEND_API_KEY, EMAIL_FROM (ej. "Vela <no-reply@myvelapp.com>"), EMAIL_REPLY_TO (opcional).
 */

export type ResultadoCorreo = { enviado: boolean; error?: string };

function escaparHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Envía un correo con Resend. Nunca lanza error: devuelve { enviado, error }. */
export async function enviarCorreo(para: string, asunto: string, html: string): Promise<ResultadoCorreo> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) return { enviado: false, error: 'Faltan RESEND_API_KEY o EMAIL_FROM' };

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [para],
        subject: asunto,
        html,
        ...(process.env.EMAIL_REPLY_TO ? { reply_to: process.env.EMAIL_REPLY_TO } : {}),
      }),
    });
    if (!res.ok) {
      const detalle = await res.text().catch(() => '');
      return { enviado: false, error: `Resend respondió ${res.status}: ${detalle.slice(0, 200)}` };
    }
    return { enviado: true };
  } catch (e: any) {
    return { enviado: false, error: e?.message ?? 'Error desconocido enviando el correo' };
  }
}

/** Correo de cuenta verificada. */
export function htmlAprobado(nombre: string, alias: string, urlLogin: string): string {
  const n = escaparHtml(nombre || 'hola');
  const a = escaparHtml(alias || '');
  const url = escaparHtml(urlLogin);
  return `<!doctype html>
<html lang="es">
  <body style="margin:0;padding:24px;background:#f5f5f7;font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;">
    <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;padding:32px;">
      <h1 style="margin:0 0 16px;font-size:28px;font-style:italic;color:#D91F3A;font-family:Georgia,serif;">Vela</h1>
      <h2 style="margin:0 0 12px;font-size:20px;">¡Tu cuenta fue verificada, ${n}!</h2>
      <p style="margin:0 0 12px;font-size:15px;line-height:1.5;">
        Ya confirmamos tu identidad. Puedes entrar a Vela y empezar a explorar.
      </p>
      ${a ? `<p style="margin:0 0 12px;font-size:15px;line-height:1.5;">Tu alias es <strong>${a}</strong>.</p>` : ''}
      <p style="margin:0 0 24px;font-size:15px;line-height:1.5;">
        Además, activamos tu prueba VIP de 3 días para que pruebes todas las funciones.
      </p>
      <a href="${url}" style="display:inline-block;background:#D91F3A;color:#ffffff;text-decoration:none;font-weight:bold;padding:14px 28px;border-radius:999px;font-size:15px;">
        Entrar a Vela
      </a>
      <p style="margin:24px 0 0;font-size:12px;color:#777777;">
        Si no creaste esta cuenta, ignora este mensaje.
      </p>
    </div>
  </body>
</html>`;
}