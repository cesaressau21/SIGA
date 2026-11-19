import { type Accion, type Modulo, puede, type SesionRespuesta, type Usuario } from '@siga/shared';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, refreshSession, setAccessToken, setOnSessionLost } from './api';

interface AuthState {
  usuario: Usuario | null;
  cargando: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  can: (modulo: Modulo, accion?: Accion) => boolean;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [cargando, setCargando] = useState(true);
  const qc = useQueryClient();

  useEffect(() => {
    setOnSessionLost(() => {
      setAccessToken(null);
      setUsuario(null);
      qc.clear();
    });
    // Restaurar la sesión con la cookie de refresco al abrir la aplicación.
    refreshSession()
      .then((s) => setUsuario(s?.usuario ?? null))
      .finally(() => setCargando(false));
  }, [qc]);

  const login = useCallback(async (email: string, password: string) => {
    const s = await api.post<SesionRespuesta>('/auth/login', { email, password });
    setAccessToken(s.accessToken);
    setUsuario(s.usuario);
  }, []);

  const logout = useCallback(async () => {
    await api.post('/auth/logout').catch(() => undefined);
    setAccessToken(null);
    setUsuario(null);
    qc.clear();
  }, [qc]);

  const can = useCallback(
    (modulo: Modulo, accion: Accion = 'ver') => !!usuario && puede(usuario.rol, modulo, accion),
    [usuario],
  );

  const value = useMemo(() => ({ usuario, cargando, login, logout, can }), [usuario, cargando, login, logout, can]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}
