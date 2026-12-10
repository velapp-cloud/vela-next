'use client';

/**
 * app/(auth)/forgot/page.tsx
 * Recuperar contraseña con código (igual que el registro, sin enlaces):
 *  1) Se escribe el correo y Supabase envía un código de 6 dígitos (plantilla "Reset Password" con {{ .Token }}).
 *  2) Se escribe el código y la nueva contraseña: verifyOtp (type 'recovery') + updateUser.
 *  3) Se cierra la sesión temporal y se invita a iniciar sesión con la nueva contraseña.
 *
 * Por seguridad no se revela si el correo tiene o no una cuenta.
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { esCorreoValido } from '@/lib/utils/validaciones';

type Paso = 'correo' | 'codigo' | 'listo';

const REENVIO_ESPERA_SEG = 60;

export default function RecuperarClave() {
  const [paso, setPaso] = useState<Paso>('correo');
  const [correo, setCorreo] = useState('');
  const [codigo, setCodigo] = useState('');
  const [password, setPassword] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [verPassword, setVerPassword] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [reenviarEn, setReenviarEn] = useState(0);
  // Si el código ya se verificó pero falló el cambio de clave, no se vuelve a pedir el código.
  const [codigoVerificado, setCodigoVerificado] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    if (reenviarEn <= 0) return;
    const t = setTimeout(() => setReenviarEn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [reenviarEn]);

  const correoValido = esCorreoValido(correo);

  const passLargoOk = password.length >= 8;
  const passMayus = /[A-Z]/.test(password);
  const passMinus = /[a-z]/.test(password);
  const passNumero = /[0-9]/.test(password);
  const passSimbolo = /[!@#$%^&*(),.?":{}|<>_\-+=/\\[\];'`~]/.test(password);
  const passwordValida = passLargoOk && passMayus && passMinus && passNumero && passSimbolo;
  const coinciden = password.length > 0 && password === confirmar;
  const puedeGuardar = (codigoVerificado || codigo.trim().length === 6) && passwordValida && coinciden;

  async function enviarCodigo() {
    if (!correoValido || enviando) return;
    setEnviando(true);
    setError('');
    setInfo('');
    const supabase = createClient();
    try {
      const { error: err } = await supabase.auth.resetPasswordForEmail(correo.trim());
      if (err) {
        setError(traducirError(err.message));
        if (/rate limit|security purposes/i.test(err.message)) setReenviarEn(REENVIO_ESPERA_SEG);
        setEnviando(false);
        return;
      }
      setCodigo('');
      setCodigoVerificado(false);
      setReenviarEn(REENVIO_ESPERA_SEG);
      setInfo(`Si ${correo.trim()} tiene una cuenta en Vela, te enviamos un código de 6 dígitos.`);
      setPaso('codigo');
    } catch {
      setError('No se pudo enviar el código. Revisa tu conexión e intenta de nuevo.');
    }
    setEnviando(false);
  }

  async function guardarClave() {
    if (!puedeGuardar || guardando) return;
    setGuardando(true);
    setError('');
    const supabase = createClient();
    try {
      if (!codigoVerificado) {
        const { error: otpError } = await supabase.auth.verifyOtp({
          email: correo.trim(),
          token: codigo.trim(),
          type: 'recovery',
        });
        if (otpError) {
          setError(traducirError(otpError.message));
          setGuardando(false);
          return;
        }
        setCodigoVerificado(true);
      }

      const { error: updError } = await supabase.auth.updateUser({ password });
      if (updError) {
        setError(traducirError(updError.message));
        setGuardando(false);
        return;
      }

      // La sesión temporal solo servía para cambiar la clave: se cierra y se pide iniciar sesión.
      await supabase.auth.signOut();
      setPaso('listo');
    } catch {
      setError('No se pudo cambiar la contraseña. Intenta de nuevo.');
    }
    setGuardando(false);
  }

  return (
    <main className="flex-1 flex flex-col px-6 py-8 max-w-md mx-auto w-full">
      <Link
        href="/login"
        className="w-11 h-11 rounded-xl bg-vela-surface-2 flex items-center justify-center mb-5 text-vela-text"
        aria-label="Volver al inicio de sesión"
      >
        ←
      </Link>

      <h1 className="font-serif italic text-3xl text-vela-public leading-none mb-6">Vela</h1>

      {/* ───────── 1: correo ───────── */}
      {paso === 'correo' && (
        <div className="flex flex-col gap-5">
          <div>
            <h2 className="text-2xl font-extrabold text-vela-text">Recupera tu contraseña</h2>
            <p className="text-sm text-vela-text-faint mt-1">
              Escribe el correo de tu cuenta y te enviamos un código de 6 dígitos.
            </p>
          </div>

          <div>
            <label className="text-xs font-medium text-vela-text-faint">Correo electrónico</label>
            <input
              type="email"
              value={correo}
              onChange={(e) => { setCorreo(e.target.value.replace(/\s/g, '')); setError(''); }}
              onKeyDown={(e) => e.key === 'Enter' && enviarCodigo()}
              placeholder="tucorreo@ejemplo.com"
              autoComplete="email"
              autoFocus
              className="w-full mt-1.5 bg-vela-surface-2 border border-vela-line rounded-2xl px-4 h-14 text-base text-vela-text outline-none focus:border-vela-public/60"
            />
            {correo.length > 0 && !correoValido && (
              <p className="text-xs text-vela-safety mt-1.5">Escribe un correo válido, por ejemplo nombre@dominio.com.</p>
            )}
          </div>

          {error !== '' && <p className="text-sm text-vela-safety">{error}</p>}

          <button
            type="button"
            onClick={enviarCodigo}
            disabled={!correoValido || enviando}
            className={`w-full h-14 rounded-full font-bold text-base transition ${
              correoValido && !enviando ? 'bg-vela-public text-white active:scale-[0.98]' : 'bg-vela-surface-2 text-vela-text-faint'
            }`}
          >
            {enviando ? 'Enviando código...' : 'Enviar código'}
          </button>
        </div>
      )}

      {/* ───────── 2: código y nueva contraseña ───────── */}
      {paso === 'codigo' && (
        <div className="flex flex-col gap-5">
          <div>
            <h2 className="text-2xl font-extrabold text-vela-text">Revisa tu correo</h2>
            {info !== '' && <p className="text-sm text-vela-text-faint mt-1">{info}</p>}
            <p className="text-xs text-vela-text-faint mt-1">Si no lo ves, revisa también la carpeta de spam.</p>
          </div>

          <div>
            <label className="text-xs font-medium text-vela-text-faint">Código de 6 dígitos</label>
            <input
              value={codigo}
              onChange={(e) => { setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              disabled={codigoVerificado}
              className="w-full mt-1.5 bg-vela-surface-2 border border-vela-line rounded-2xl px-4 py-4 text-2xl text-center tracking-[10px] font-bold text-vela-text outline-none focus:border-vela-public/60 disabled:opacity-60"
            />
            {codigoVerificado && <p className="text-xs text-vela-verified mt-1.5">✓ Código verificado</p>}
            <div className="flex items-center justify-between mt-2">
              <button
                type="button"
                onClick={enviarCodigo}
                disabled={reenviarEn > 0 || enviando || codigoVerificado}
                className="text-xs text-vela-public font-semibold disabled:text-vela-text-faint"
              >
                {enviando ? 'Enviando...' : reenviarEn > 0 ? `Reenviar código en ${reenviarEn}s` : '¿No te llegó? Reenviar código'}
              </button>
              {!codigoVerificado && (
                <button
                  type="button"
                  onClick={() => { setPaso('correo'); setError(''); setInfo(''); }}
                  className="text-xs text-vela-text-faint font-semibold"
                >
                  Cambiar correo
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-vela-text-faint">Nueva contraseña</label>
            <div className="relative mt-1.5">
              <input
                type={verPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError(''); }}
                placeholder="Tu nueva contraseña"
                autoComplete="new-password"
                className="w-full bg-vela-surface-2 border border-vela-line rounded-2xl pl-4 pr-24 h-14 text-base text-vela-text outline-none focus:border-vela-public/60"
              />
              <button
                type="button"
                onClick={() => setVerPassword((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 h-9 px-3 rounded-xl bg-vela-surface-3 text-xs font-bold text-vela-text"
                aria-label={verPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              >
                {verPassword ? 'Ocultar' : 'Mostrar'}
              </button>
            </div>
            {password.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                <Regla ok={passLargoOk} texto="8 caracteres" />
                <Regla ok={passMayus} texto="Mayúscula" />
                <Regla ok={passMinus} texto="Minúscula" />
                <Regla ok={passNumero} texto="Número" />
                <Regla ok={passSimbolo} texto="Símbolo (! @ #)" />
              </div>
            )}
          </div>

          <div>
            <label className="text-xs font-medium text-vela-text-faint">Confirmar contraseña</label>
            <input
              type={verPassword ? 'text' : 'password'}
              value={confirmar}
              onChange={(e) => { setConfirmar(e.target.value); setError(''); }}
              onKeyDown={(e) => e.key === 'Enter' && guardarClave()}
              placeholder="Escribe la contraseña otra vez"
              autoComplete="new-password"
              className="w-full mt-1.5 bg-vela-surface-2 border border-vela-line rounded-2xl px-4 h-14 text-base text-vela-text outline-none focus:border-vela-public/60"
            />
            {confirmar.length > 0 && !coinciden && (
              <p className="text-xs text-vela-safety mt-1.5">Las contraseñas no coinciden.</p>
            )}
          </div>

          {error !== '' && <p className="text-sm text-vela-safety">{error}</p>}

          <button
            type="button"
            onClick={guardarClave}
            disabled={!puedeGuardar || guardando}
            className={`w-full h-14 rounded-full font-bold text-base transition ${
              puedeGuardar && !guardando ? 'bg-vela-public text-white active:scale-[0.98]' : 'bg-vela-surface-2 text-vela-text-faint'
            }`}
          >
            {guardando ? 'Guardando...' : 'Cambiar contraseña'}
          </button>
        </div>
      )}

      {/* ───────── 3: listo ───────── */}
      {paso === 'listo' && (
        <div className="flex flex-col gap-5">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-bold text-vela-verified bg-vela-verified-soft rounded-full px-3 py-1">
              ✓ Contraseña actualizada
            </p>
            <h2 className="text-2xl font-extrabold text-vela-text mt-3">¡Listo!</h2>
            <p className="text-sm text-vela-text-faint mt-1">
              Ya puedes iniciar sesión con tu nueva contraseña.
            </p>
          </div>
          <Link
            href="/login"
            className="w-full h-14 rounded-full font-bold text-base bg-vela-public text-white flex items-center justify-center active:scale-[0.98]"
          >
            Ir a iniciar sesión
          </Link>
        </div>
      )}
    </main>
  );
}

function Regla({ ok, texto }: { ok: boolean; texto: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-xs font-medium ${
        ok ? 'bg-vela-verified-soft text-vela-verified' : 'bg-vela-amber-soft text-vela-amber'
      }`}
    >
      <span aria-hidden="true">{ok ? '✓' : '○'}</span>
      {texto}
    </span>
  );
}

function traducirError(msg?: string): string {
  if (!msg) return 'No se pudo completar la acción. Intenta de nuevo.';
  const m = msg.toLowerCase();
  if (m.includes('rate limit') || m.includes('security purposes')) {
    return 'Demasiados intentos. Espera un minuto antes de pedir otro código.';
  }
  if (m.includes('expired') || m.includes('invalid')) return 'Código incorrecto o vencido. Pide uno nuevo.';
  if (m.includes('different from the old') || m.includes('same as the old')) {
    return 'La nueva contraseña debe ser distinta a la anterior.';
  }
  if (m.includes('weak') || m.includes('password')) return 'La contraseña no cumple los requisitos mínimos.';
  return msg;
}