import { loginSchema } from '@siga/shared';
import { type FormEvent, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { Button, ErrorMessage, Input } from '../components/ui';
import { useAuth } from '../lib/auth';
import { useZodForm } from '../lib/form';

export function LoginPage() {
  const { usuario, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const form = useZodForm(loginSchema, { email: '', password: '' });
  const [error, setError] = useState<unknown>(null);
  const [enviando, setEnviando] = useState(false);

  if (usuario) return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const data = form.validate();
    if (!data) return;
    setEnviando(true);
    setError(null);
    try {
      await login(data.email, data.password);
      navigate((location.state as { from?: string } | null)?.from ?? '/', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="flex min-h-screen">
      <div className="hidden flex-1 flex-col justify-between bg-brand-800 p-12 text-white lg:flex">
        <div className="flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="size-11" />
          <span className="text-2xl font-bold">SIGA</span>
        </div>
        <div className="max-w-md">
          <h1 className="text-4xl font-bold leading-tight">Sistema Integral de Gestión Agrícola</h1>
          <p className="mt-4 text-lg text-brand-100/80">
            Productores, cosechas, lotes e inventarios de la asociación en un solo lugar, con trazabilidad de cada producto.
          </p>
        </div>
        <p className="text-sm text-brand-200/60">© {new Date().getFullYear()} Asociación agrícola</p>
      </div>

      <div className="flex flex-1 items-center justify-center px-4 py-12">
        <form onSubmit={submit} className="w-full max-w-sm" noValidate>
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <img src="/favicon.svg" alt="" className="size-10" />
            <span className="text-2xl font-bold text-brand-800">SIGA</span>
          </div>
          <h2 className="text-2xl font-bold text-ink">Iniciar sesión</h2>
          <p className="mt-1 text-sm text-muted">Ingrese con el correo y la contraseña que le asignaron.</p>
          <div className="mt-8 flex flex-col gap-4">
            <Input
              label="Correo electrónico"
              type="email"
              autoComplete="username"
              inputMode="email"
              value={form.values.email}
              onChange={(e) => form.set('email', e.target.value)}
              error={form.errors.email}
              required
              autoFocus
            />
            <Input
              label="Contraseña"
              type="password"
              autoComplete="current-password"
              value={form.values.password}
              onChange={(e) => form.set('password', e.target.value)}
              error={form.errors.password}
              required
            />
            <ErrorMessage error={error} />
            <Button type="submit" loading={enviando} className="mt-2 h-12 text-base">
              Entrar
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
