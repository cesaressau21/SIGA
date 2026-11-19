import { cambiarPasswordSchema } from '@siga/shared';
import { useState } from 'react';
import { Button, ErrorMessage, Input, Modal } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useZodForm } from '../lib/form';

export function CambiarPasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { logout } = useAuth();
  const form = useZodForm(cambiarPasswordSchema, { actual: '', nueva: '' });
  const [confirmar, setConfirmar] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [enviando, setEnviando] = useState(false);

  const guardar = async () => {
    const d = form.validate();
    if (!d) return;
    if (d.nueva !== confirmar) {
      setError(new Error('La confirmación no coincide con la nueva contraseña'));
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      await api.post('/auth/password', d);
      // Por seguridad, cambiar la contraseña cierra todas las sesiones.
      await logout();
    } catch (e) {
      setError(e);
      form.setServerErrors(e);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Cambiar contraseña"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={guardar} loading={enviando}>Guardar</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Contraseña actual" type="password" autoComplete="current-password" value={form.values.actual} onChange={(e) => form.set('actual', e.target.value)} error={form.errors.actual} />
        <Input label="Nueva contraseña" type="password" autoComplete="new-password" hint="Mínimo 10 caracteres, con letras y números" value={form.values.nueva} onChange={(e) => form.set('nueva', e.target.value)} error={form.errors.nueva} />
        <Input label="Confirmar nueva contraseña" type="password" autoComplete="new-password" value={confirmar} onChange={(e) => setConfirmar(e.target.value)} />
        <ErrorMessage error={error} />
        <p className="text-xs text-muted">Al guardar se cerrará la sesión en todos sus dispositivos.</p>
      </div>
    </Modal>
  );
}
