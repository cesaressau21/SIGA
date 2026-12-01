import type { Modulo } from '@siga/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ComponentType, lazy, StrictMode, Suspense, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { Layout } from './components/Layout';
import { EmptyState, Spinner } from './components/ui';
import './index.css';
import { ApiError } from './lib/api';
import { AuthProvider, useAuth } from './lib/auth';
import { LoginPage } from './pages/Login';

// Cada sección se descarga sólo cuando se visita (carga inicial más ligera en conexiones lentas).
const page = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));
const AuditoriaPage = page(() => import('./pages/Auditoria'), 'AuditoriaPage');
const BodegasPage = page(() => import('./pages/Bodegas'), 'BodegasPage');
const CosechaDetallePage = page(() => import('./pages/CosechaDetalle'), 'CosechaDetallePage');
const CosechasPage = page(() => import('./pages/Cosechas'), 'CosechasPage');
const CultivosPage = page(() => import('./pages/Cultivos'), 'CultivosPage');
const DashboardPage = page(() => import('./pages/Dashboard'), 'DashboardPage');
const LoteDetallePage = page(() => import('./pages/LoteDetalle'), 'LoteDetallePage');
const LotesPage = page(() => import('./pages/Lotes'), 'LotesPage');
const ProductorDetallePage = page(() => import('./pages/ProductorDetalle'), 'ProductorDetallePage');
const ProductoresPage = page(() => import('./pages/Productores'), 'ProductoresPage');
const TrazabilidadPage = page(() => import('./pages/Trazabilidad'), 'TrazabilidadPage');
const UsuariosPage = page(() => import('./pages/Usuarios'), 'UsuariosPage');
const InventarioPage = page(() => import('./pages/Inventario'), 'InventarioPage');
const CalidadPage = page(() => import('./pages/Calidad'), 'CalidadPage');
const MermasPage = page(() => import('./pages/Mermas'), 'MermasPage');
const JornalerosPage = page(() => import('./pages/Jornaleros'), 'JornalerosPage');
const JornaleroDetallePage = page(() => import('./pages/JornaleroDetalle'), 'JornaleroDetallePage');
const JornadasPage = page(() => import('./pages/Jornadas'), 'JornadasPage');
const PagosPage = page(() => import('./pages/Pagos'), 'PagosPage');
const TarifasPage = page(() => import('./pages/Tarifas'), 'TarifasPage');
const ReportesPage = page(() => import('./pages/Reportes'), 'ReportesPage');

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: (n, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && n < 2,
    },
  },
});

function Protegida({ children }: { children: ReactNode }) {
  const { usuario, cargando } = useAuth();
  const location = useLocation();
  if (cargando) return <Spinner label="Iniciando…" />;
  if (!usuario) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

function Permiso({ modulo, children }: { modulo: Modulo; children: ReactNode }) {
  const { can } = useAuth();
  if (!can(modulo)) return <EmptyState title="No tiene acceso a esta sección">Consulte con el administrador si lo necesita.</EmptyState>;
  return <Suspense fallback={<Spinner />}>{children}</Suspense>;
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<Protegida><Layout /></Protegida>}>
        <Route index element={<Permiso modulo="dashboard"><DashboardPage /></Permiso>} />
        <Route path="productores" element={<Permiso modulo="productores"><ProductoresPage /></Permiso>} />
        <Route path="productores/:id" element={<Permiso modulo="productores"><ProductorDetallePage /></Permiso>} />
        <Route path="cosechas" element={<Permiso modulo="cosechas"><CosechasPage /></Permiso>} />
        <Route path="cosechas/:id" element={<Permiso modulo="cosechas"><CosechaDetallePage /></Permiso>} />
        <Route path="lotes" element={<Permiso modulo="lotes"><LotesPage /></Permiso>} />
        <Route path="lotes/:id" element={<Permiso modulo="lotes"><LoteDetallePage /></Permiso>} />
        <Route path="trazabilidad" element={<Permiso modulo="lotes"><TrazabilidadPage /></Permiso>} />
        <Route path="trazabilidad/:codigo" element={<Permiso modulo="lotes"><TrazabilidadPage /></Permiso>} />
        <Route path="inventario" element={<Permiso modulo="inventario"><InventarioPage /></Permiso>} />
        <Route path="calidad" element={<Permiso modulo="calidad"><CalidadPage /></Permiso>} />
        <Route path="mermas" element={<Permiso modulo="mermas"><MermasPage /></Permiso>} />
        <Route path="jornaleros" element={<Permiso modulo="jornaleros"><JornalerosPage /></Permiso>} />
        <Route path="jornaleros/:id" element={<Permiso modulo="jornaleros"><JornaleroDetallePage /></Permiso>} />
        <Route path="jornadas" element={<Permiso modulo="jornadas"><JornadasPage /></Permiso>} />
        <Route path="pagos" element={<Permiso modulo="pagos"><PagosPage /></Permiso>} />
        <Route path="tarifas" element={<Permiso modulo="jornadas"><TarifasPage /></Permiso>} />
        <Route path="reportes" element={<Permiso modulo="reportes"><ReportesPage /></Permiso>} />
        <Route path="cultivos" element={<Permiso modulo="cultivos"><CultivosPage /></Permiso>} />
        <Route path="bodegas" element={<Permiso modulo="bodegas"><BodegasPage /></Permiso>} />
        <Route path="usuarios" element={<Permiso modulo="usuarios"><UsuariosPage /></Permiso>} />
        <Route path="auditoria" element={<Permiso modulo="auditoria"><AuditoriaPage /></Permiso>} />
        <Route path="*" element={<EmptyState title="Página no encontrada" />} />
      </Route>
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
