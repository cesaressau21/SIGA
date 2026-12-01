import type { Rol } from '@siga/shared';
import type { Env } from '../config/env';
import type { AppContext } from '../lib/context';
import { hashPassword } from '../modules/auth/service';
import * as cosechas from '../modules/cosechas/service';
import * as productores from '../modules/productores/service';
import * as jornadas from '../modules/personal/jornadas';
import * as pagos from '../modules/personal/pagos';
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
  const personal = await seedPersonal(ctx, adminId);
  if (ya[0]!.n > 0) return { usuarios: 4, productores: 0, cosechas: 0, jornadas: personal, omitido: true };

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
  return { usuarios: 4, productores: prodIds.length, cosechas: n, jornadas: personal, omitido: false };
}

const JORNALEROS = [
  { nombre: 'Miguel', apellidos: 'Gómez Reyes', comunidad: 'El Mirador', telefono: '3225550101' },
  { nombre: 'Lucía', apellidos: 'Vargas Ortiz', comunidad: 'Las Palmas', telefono: '3225550102' },
  { nombre: 'Ramón', apellidos: 'Castillo Mendoza', comunidad: 'San Isidro', telefono: '3225550103' },
  { nombre: 'Elena', apellidos: 'Morales Jiménez', comunidad: 'El Mirador', telefono: '3225550104' },
  { nombre: 'Andrés', apellidos: 'Navarro Silva', comunidad: 'Las Palmas', telefono: '3225550105' },
];

/** Tarifas, jornaleros, jornadas de las últimas 4 semanas y un pago de ejemplo (sólo demo). */
async function seedPersonal(ctx: AppContext, adminId: string): Promise<number> {
  const { db } = ctx;
  const { rows: ya } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM jornaleros');
  if (ya[0]!.n > 0) return 0;

  const desde = new Date();
  desde.setMonth(desde.getMonth() - 6);
  const vigente = desde.toISOString().slice(0, 10);
  const MONTOS: Record<string, number> = {
    'Jornada general': 350,
    'Limpieza y deshierbe': 320,
    'Corte de mango': 18,
    'Corte de chile': 4.5,
    'Corte de jitomate': 15,
    Empaque: 6,
  };
  const { rows: acts } = await db.query<{ id: string; nombre: string; tipo_pago: string }>(
    'SELECT id, nombre, tipo_pago FROM actividades ORDER BY nombre',
  );
  for (const a of acts) {
    await db.query('INSERT INTO tarifas (actividad_id, monto, vigente_desde, creado_por) VALUES ($1, $2, $3, $4)', [
      a.id,
      MONTOS[a.nombre] ?? 300,
      vigente,
      adminId,
    ]);
  }

  const ids: string[] = [];
  for (const j of JORNALEROS) {
    const { rows } = await db.query<{ id: string }>(
      'INSERT INTO jornaleros (nombre, apellidos, comunidad, telefono) VALUES ($1, $2, $3, $4) RETURNING id',
      [j.nombre, j.apellidos, j.comunidad, j.telefono],
    );
    ids.push(rows[0]!.id);
  }

  let n = 0;
  const hoy = new Date();
  for (let d = 27; d >= 1; d--) {
    const fecha = new Date(hoy.getTime() - d * 86_400_000);
    if (fecha.getDay() === 0) continue; // domingo
    for (const [i, jornaleroId] of ids.entries()) {
      if ((d + i) % 4 === 0) continue;
      const a = acts[(d + i) % acts.length]!;
      await jornadas.registrar(
        ctx,
        {
          jornaleroId,
          fecha: fecha.toISOString().slice(0, 10),
          horaInicio: '07:00',
          horaFin: '15:00',
          actividadId: a.id,
          cultivoId: null,
          cantidadTrabajo: a.tipo_pago === 'destajo' ? 40 + ((d * 7 + i * 13) % 60) : null,
          observaciones: null,
        },
        adminId,
      );
      n++;
    }
  }

  // Pago de ejemplo: las jornadas de la primera quincena del primer jornalero.
  const { rows: pend } = await db.query<{ id: string }>(
    `SELECT id FROM jornadas WHERE jornalero_id = $1 AND estado = 'pendiente' AND fecha < current_date - 14`,
    [ids[0]],
  );
  if (pend.length) {
    await pagos.registrar(
      ctx,
      { jornaleroId: ids[0]!, jornadaIds: pend.map((p) => p.id), metodo: 'efectivo', fechaPago: hoy.toISOString().slice(0, 10), notas: 'Pago de ejemplo' },
      adminId,
    );
  }
  return n;
}
