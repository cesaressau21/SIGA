import { type Paginado, ROL_ETIQUETA, ROLES, type Rol, type Usuario, usuarioCrearSchema, usuarioEditarSchema } from '@siga/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, DataTable, ErrorMessage, FilterInput, Input, Modal, PageHeader, Pagination, Select, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useSave, useZodForm } from '../lib/form';
import { fmtFechaHora } from '../lib/format';
import { useDebounced } from '../lib/hooks';

const DESCRIPCION_ROL: Record<Rol, string> = {
  administrador: 'Acceso completo, incluidos usuarios y configuración.',
  encargado: 'Cosechas, lotes, inventarios, mermas y calidad.',
  trabajador: 'Consulta y registro de cosechas y actividades.',
  consulta: 'Sólo lectura de panel, reportes e información.',
};

function UsuarioForm({ open, onClose, usuario }: { open: boolean; onClose: () => void; usuario?: Usuario }) {
  const { usuario: yo } = useAuth();
  const schema = usuario ? usuarioEditarSchema : usuarioCrearSchema;
  const form = useZodForm(schema, { nombre: '', email: '', password: '', rol: 'trabajador' as Rol, activo: true });
  useEffect(() => {
    if (open) form.reset({ nombre: usuario?.nombre ?? '', email: usuario?.email ?? '', password: '', rol: usuario?.rol ?? 'trabajador', activo: usuario?.activo ?? true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, usuario]);
  const save = useSave(
    (d: object) => (usuario ? api.patch(`/usuarios/${usuario.id}`, d) : api.post('/usuarios', d)),
    [['usuarios']],
    onClose,
  );
  const guardar = () => {
    const { password, activo, ...resto } = form.values;
    const payload = usuario ? { ...resto, activo, ...(password ? { password } : {}) } : { ...resto, password };
    if (form.validate(payload)) save.mutate(payload, { onError: form.setServerErrors });
  };
  const esYo = usuario?.id === yo?.id;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={usuario ? 'Editar usuario' : 'Nuevo usuario'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button loading={save.isPending} onClick={guardar}>Guardar</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Nombre completo" required value={form.values.nombre} onChange={(e) => form.set('nombre', e.target.value)} error={form.errors.nombre} autoFocus />
        <Input label="Correo electrónico" type="email" required value={form.values.email} onChange={(e) => form.set('email', e.target.value)} error={form.errors.email} />
        <Input
          label={usuario ? 'Nueva contraseña' : 'Contraseña inicial'}
          type="password"
          autoComplete="new-password"
          required={!usuario}
          hint={usuario ? 'Déjela vacía para no cambiarla. Mínimo 10 caracteres con letras y números.' : 'Mínimo 10 caracteres con letras y números.'}
          value={form.values.password}
          onChange={(e) => form.set('password', e.target.value)}
          error={form.errors.password}
        />
        <Select label="Rol" value={form.values.rol} disabled={esYo} onChange={(e) => form.set('rol', e.target.value as Rol)} hint={DESCRIPCION_ROL[form.values.rol]}>
          {ROLES.map((r) => <option key={r} value={r}>{ROL_ETIQUETA[r]}</option>)}
        </Select>
        {usuario && !esYo && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-brand-700" checked={form.values.activo} onChange={(e) => form.set('activo', e.target.checked)} />
            Cuenta activa
          </label>
        )}
        <ErrorMessage error={save.error} />
      </div>
    </Modal>
  );
}

export function UsuariosPage() {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<{ open: boolean; usuario?: Usuario }>({ open: false });
  const qDeb = useDebounced(q);
  const lista = useQuery({
    queryKey: ['usuarios', qDeb, page],
    queryFn: () => api.get<Paginado<Usuario>>('/usuarios', { q: qDeb, page }),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeader
        title="Usuarios"
        subtitle="Cuentas de acceso y sus permisos."
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setForm({ open: true })}>Nuevo usuario</Button>}
      />
      <Card>
        <FilterInput className="mb-4 sm:max-w-sm" placeholder="Buscar por nombre o correo" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Buscar" />
        <ErrorMessage error={lista.error} />
        {lista.isLoading ? <Spinner /> : lista.data && (
          <>
            <DataTable
              rows={lista.data.data}
              rowKey={(u) => u.id}
              columns={[
                { header: 'Nombre', cell: (u) => <span className="font-medium">{u.nombre}</span> },
                { header: 'Correo', cell: (u) => u.email, hideOnMobile: true },
                { header: 'Rol', cell: (u) => <Badge color={u.rol === 'administrador' ? 'green' : 'gray'}>{ROL_ETIQUETA[u.rol]}</Badge> },
                { header: 'Último acceso', cell: (u) => fmtFechaHora(u.ultimoAcceso), hideOnMobile: true },
                { header: 'Estado', cell: (u) => (u.activo ? <Badge color="green">Activo</Badge> : <Badge color="red">Inactivo</Badge>) },
                { header: '', className: 'text-right', cell: (u) => <Button variant="ghost" className="px-2.5" aria-label={`Editar ${u.nombre}`} onClick={() => setForm({ open: true, usuario: u })}><Pencil className="size-4" /></Button> },
              ]}
            />
            <Pagination page={page} pageSize={lista.data.pageSize} total={lista.data.total} onChange={setPage} />
          </>
        )}
      </Card>
      <UsuarioForm open={form.open} usuario={form.usuario} onClose={() => setForm({ open: false })} />
    </>
  );
}
