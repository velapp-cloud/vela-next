/**
 * app/api/wompi/calentar/route.ts
 * POST con "Authorization: Bearer <token de sesión>".
 * La pantalla de planes lo llama al abrirse: despierta la función y deja listo el token de Wompi,
 * para que el pago no tenga que pagar el arranque en frío. No devuelve datos.
 */
import { NextResponse } from 'next/server';
import { crearClienteServicio } from '@/lib/supabase/servicio';
import { calentarWompi } from '@/lib/wompi/cliente';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return NextResponse.json({ ok: false }, { status: 401 });

  const servicio = crearClienteServicio();
  const { data: auth } = await servicio.auth.getUser(token);
  if (!auth?.user) return NextResponse.json({ ok: false }, { status: 401 });

  await calentarWompi();
  return NextResponse.json({ ok: true });
}