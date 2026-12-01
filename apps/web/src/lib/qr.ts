/** Acepta el código del lote o la URL completa contenida en el QR. */
export function extraerCodigo(texto: string): string | null {
  const m = texto.trim().toUpperCase().match(/LOT-\d{4}-\d{6}/);
  return m ? m[0] : null;
}
