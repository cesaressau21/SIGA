import type { Rol } from '@siga/shared';
import type { Env } from '../config/env';
import type { AppContext } from '../lib/context';
import { hashPassword } from '../modules/auth/service';
import * as cosechas from '../modules/cosechas/service';
import * as productores from '../modules/productores/service';
import type { Database } from './client';

/** Crea (o actualiza la contraseña de) un usuario. */
export async function upsertUsuario(ctx: AppContext, u: { nombre: string; email: string; password: string; rol: Rol }) {
  const hash = await hashPassword(ctx, u.password);
  const { rows } = await ctx.db.query<{ id: string }>(
    `INSERT INTO usuarios (nombre, email, password_hash, rol) VALUES ($1, lower($2), $3, $4)
     ON CONFLICT ((lower(email))) DO UPDATE SET password_hash = EXCLUDED.password_hash, rol = EXCLUDED.rol, activo = true
     RETURNING id`,
    [u.nombre, u.email, hash, u.rol],
  );
  return rows[0]!.id;
}

const PRODUCTORES = [
  { nombre: 'José', apellidos: 'Hernández López', comunidad: 'El Mirador', telefono: '3221234567' },
  { nombre: 'María', apellidos: 'Ramírez Cruz', comunidad: 'Las Palmas', telefono: '3227654321' },
  { nombre: 'Juan', apellidos: 'Pérez García', comunidad: 'El Mirador', telefono: '3221112233' },
  { nombre: 'Rosa', apellidos: 'Martínez Flores', comunidad: 'San Isidro', telefono: '3224445566' },
  { nombre: 'Pedro', apellidos: 'Sánchez Díaz', comunidad: 'Las Palmas', telefono: '3227778899' },
  { nombre: 'Guadalupe', apellidos: 'Torres Ruiz', comunidad: 'San Isidro', telefono: '3229990011' },
];

/**
 * Datos de DEMOSTRACIÓN. Se registran mediante los mismos servicios que usa la API,
 * por lo que respetan todas las reglas de negocio. Nunca se ejecuta en producción.
 */
export async function seedDemo(db: Database, env: Env, demoPassword: string) {
  if (env.NODE_ENV === 'production') throw new Error('La semilla de demostración no se ejecuta en producción');
  const ctx: AppContext = { db, env };

  const { rows: ya } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM productores');
  const adminId = await upsertUsuario(ctx, { nombre: 'Administrador Demo', email: 'admin@siga.local', password: demoPassword, rol: 'administrador' });
  await upsertUsuario(ctx, { nombre: 'Encargado Demo', email: 'encargado@siga.local', password: demoPassword, rol: 'encargado' });
  await upsertUsuario(ctx, { nombre: 'Trabajador Demo', email: 'trabajador@siga.local', password: demoPassword, rol: 'trabajador' });
  await upsertUsuario(ctx, { nombre: 'Consulta Demo', email: 'consulta@siga.local', password: demoPassword, rol: 'consulta' });
  if (ya[0]!.n > 0) return { usuarios: 4, productores: 0, cosechas: 0, omitido: true };

  const bodegas: string[] = [];
  for (const b of [
    { nombre: 'Bodega Central', ubicacion: 'Carretera principal km 3' },
    { nombre: 'Bodega Norte', ubicacion: 'Ejido El Mirador' },
    { nombre: 'Centro de Acopio Sur', ubicacion: 'San Isidro' },
  ]) {
    const { rows } = await db.query<{ id: string }>('INSERT INTO bodegas (nombre, ubicacion) VALUES ($1, $2) RETURNING id', [
      b.nombre,
      b.ubicacion,
    ]);
    bodegas.push(rows[0]!.id);
  }

  const { rows: cultivos } = await db.query<{ id: string; nombre: string; unidad: string }>(
    'SELECT id, nombre, unidad_predeterminada AS unidad FROM cultivos ORDER BY nombre',
  );

  const prodIds: string[] = [];
  for (const [i, p] of PRODUCTORES.entries()) {
    const c1 = cultivos[i % cultivos.length]!;
    const c2 = cultivos[(i + 1) % cultivos.length]!;
    const creado = await productores.crear(
      ctx,
      {
        ...p,
        curp: null,
        email: null,
        direccion: null,
        notas: null,
        cultivos: [
          { cultivoId: c1.id, superficieHa: 2 + i },
          { cultivoId: c2.id, superficieHa: 1.5 },
        ],
      },
      adminId,
    );
    prodIds.push(creado.id);
  }

  // Cosechas de los últimos 6 meses, con 1-2 lotes cada una.
  let n = 0;
  const hoy = new Date();
  for (let mes = 5; mes >= 0; mes--) {
    for (const [i, productorId] of prodIds.entries()) {
      if ((i + mes) % 2 === 1) continue;
      const cultivo = cultivos[(i + mes) % cultivos.length]!;
      const fecha = new Date(hoy.getFullYear(), hoy.getMonth() - mes, 3 + i * 4);
      if (fecha > hoy) continue;
      const cantidad = cultivo.unidad === 'kg' ? 400 + ((i * 137 + mes * 59) % 600) : 60 + ((i * 17 + mes * 11) % 90);
      const primera = Math.round(cantidad * 0.6);
      await cosechas.crear(
        ctx,
        {
          productorId,
          cultivoId: cultivo.id,
          fecha: fecha.toISOString().slice(0, 10),
          cantidad,
          unidad: cultivo.unidad as 'kg',
          observaciones: null,
          lotes: [
            { bodegaId: bodegas[i % bodegas.length]!, cantidad: primera, ubicacion: `Pasillo ${1 + (i % 4)}` },
            { bodegaId: bodegas[(i + 1) % bodegas.length]!, cantidad: cantidad - primera, ubicacion: null },
          ],
        },
        adminId,
      );
      n++;
    }
  }
  return { usuarios: 4, productores: prodIds.length, cosechas: n, omitido: false };
}
