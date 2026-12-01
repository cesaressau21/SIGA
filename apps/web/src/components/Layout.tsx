import { type Modulo, ROL_ETIQUETA } from '@siga/shared';
import {
  Boxes,
  CalendarClock,
  FileBarChart,
  Coins,
  HandCoins,
  HardHat,
  ClipboardCheck,
  PackageMinus,
  PackageSearch,
  ClipboardList,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  QrCode,
  Sprout,
  Tractor,
  UserCog,
  Users,
  Warehouse,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { useAuth } from '../lib/auth';
import { CambiarPasswordModal } from '../pages/Perfil';
import { cx } from './ui';

interface Item {
  to: string;
  label: string;
  icon: ReactNode;
  modulo: Modulo;
}

const SECCIONES: { titulo: string; items: Item[] }[] = [
  {
    titulo: 'General',
    items: [
      { to: '/', label: 'Panel principal', icon: <LayoutDashboard />, modulo: 'dashboard' },
      { to: '/reportes', label: 'Reportes', icon: <FileBarChart />, modulo: 'reportes' },
    ],
  },
  {
    titulo: 'Producción',
    items: [
      { to: '/productores', label: 'Productores', icon: <Users />, modulo: 'productores' },
      { to: '/cosechas', label: 'Cosechas', icon: <Tractor />, modulo: 'cosechas' },
      { to: '/lotes', label: 'Lotes', icon: <Boxes />, modulo: 'lotes' },
      { to: '/trazabilidad', label: 'Trazabilidad QR', icon: <QrCode />, modulo: 'lotes' },
    ],
  },
  {
    titulo: 'Almacén',
    items: [
      { to: '/inventario', label: 'Inventario', icon: <PackageSearch />, modulo: 'inventario' },
      { to: '/calidad', label: 'Calidad', icon: <ClipboardCheck />, modulo: 'calidad' },
      { to: '/mermas', label: 'Mermas', icon: <PackageMinus />, modulo: 'mermas' },
    ],
  },
  {
    titulo: 'Personal',
    items: [
      { to: '/jornaleros', label: 'Jornaleros', icon: <HardHat />, modulo: 'jornaleros' },
      { to: '/jornadas', label: 'Jornadas', icon: <CalendarClock />, modulo: 'jornadas' },
      { to: '/pagos', label: 'Pagos', icon: <HandCoins />, modulo: 'pagos' },
      { to: '/tarifas', label: 'Tarifas', icon: <Coins />, modulo: 'jornadas' },
    ],
  },
  {
    titulo: 'Catálogos',
    items: [
      { to: '/cultivos', label: 'Cultivos', icon: <Sprout />, modulo: 'cultivos' },
      { to: '/bodegas', label: 'Bodegas', icon: <Warehouse />, modulo: 'bodegas' },
    ],
  },
  {
    titulo: 'Administración',
    items: [
      { to: '/usuarios', label: 'Usuarios', icon: <UserCog />, modulo: 'usuarios' },
      { to: '/auditoria', label: 'Bitácora', icon: <ClipboardList />, modulo: 'auditoria' },
    ],
  },
];

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { can } = useAuth();
  return (
    <nav className="flex h-full flex-col gap-6 overflow-y-auto px-3 py-5" aria-label="Navegación principal">
      <div className="flex items-center gap-2.5 px-3">
        <img src="/favicon.svg" alt="" className="size-9" />
        <div>
          <p className="text-lg font-bold leading-tight text-white">SIGA</p>
          <p className="text-xs text-brand-200">Gestión agrícola</p>
        </div>
      </div>
      {SECCIONES.map((s) => {
        const items = s.items.filter((i) => can(i.modulo));
        if (!items.length) return null;
        return (
          <div key={s.titulo}>
            <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-brand-200/70">{s.titulo}</p>
            <ul className="flex flex-col gap-0.5">
              {items.map((i) => (
                <li key={i.to}>
                  <NavLink
                    to={i.to}
                    end={i.to === '/'}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cx(
                        'flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-[15px] font-medium transition-colors [&>svg]:size-5',
                        isActive ? 'bg-white/12 text-white' : 'text-brand-100/85 hover:bg-white/6 hover:text-white',
                      )
                    }
                  >
                    {i.icon}
                    {i.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

export function Layout() {
  const { usuario, logout } = useAuth();
  const [menu, setMenu] = useState(false);
  const [perfil, setPerfil] = useState(false);
  const [pwd, setPwd] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMenu(false);
    setPerfil(false);
  }, [location.pathname]);

  const iniciales = usuario?.nombre
    .split(' ')
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  return (
    <div className="min-h-screen lg:pl-64">
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-64 bg-brand-800 lg:block">
        <Sidebar />
      </aside>

      {menu && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMenu(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-brand-800 shadow-xl">
            <button className="absolute right-3 top-4 rounded-lg p-2 text-white" onClick={() => setMenu(false)} aria-label="Cerrar menú">
              <X className="size-5" />
            </button>
            <Sidebar onNavigate={() => setMenu(false)} />
          </aside>
        </div>
      )}

      <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-line bg-white/95 px-4 backdrop-blur sm:px-6">
        <button className="rounded-lg p-2 text-ink hover:bg-canvas lg:hidden" onClick={() => setMenu(true)} aria-label="Abrir menú">
          <Menu className="size-6" />
        </button>
        <div className="flex-1" />
        <div className="relative">
          <button
            onClick={() => setPerfil((v) => !v)}
            className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-canvas"
            aria-expanded={perfil}
            aria-haspopup="menu"
            aria-label="Menú de usuario"
          >
            <span className="hidden text-right sm:block">
              <span className="block text-sm font-semibold leading-tight">{usuario?.nombre}</span>
              <span className="block text-xs text-muted">{usuario && ROL_ETIQUETA[usuario.rol]}</span>
            </span>
            <span className="flex size-9 items-center justify-center rounded-full bg-brand-700 text-sm font-semibold text-white">
              {iniciales}
            </span>
          </button>
          {perfil && (
            <div role="menu" className="absolute right-0 mt-2 w-56 rounded-xl border border-line bg-white p-1.5 shadow-lg">
              <p className="truncate px-3 py-2 text-xs text-muted">{usuario?.email}</p>
              <button role="menuitem" onClick={() => { setPerfil(false); setPwd(true); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-canvas">
                <KeyRound className="size-4" /> Cambiar contraseña
              </button>
              <button role="menuitem" onClick={() => void logout()} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-red-700 hover:bg-red-50">
                <LogOut className="size-4" /> Cerrar sesión
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8">
        <Outlet />
      </main>
      <CambiarPasswordModal open={pwd} onClose={() => setPwd(false)} />
    </div>
  );
}
