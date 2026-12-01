import jsQR from 'jsqr';
import { CameraOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}
declare global {
  interface Window {
    BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
  }
}

/**
 * Lector de códigos QR con la cámara del dispositivo.
 * Usa el detector nativo del navegador cuando existe (Android, macOS) y jsQR en los demás.
 * Requiere HTTPS o localhost para acceder a la cámara.
 */
export function EscanerQR({ onDetect }: { onDetect: (valor: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const detectado = useRef(onDetect);
  detectado.current = onDetect;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let activo = true;
    let ultimo = 0;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const nativo = window.BarcodeDetector ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;

    const leer = async (t: number) => {
      if (!activo) return;
      const v = video.current;
      // Analiza ~6 cuadros por segundo para no saturar teléfonos modestos.
      if (v && v.readyState >= 2 && t - ultimo > 160) {
        ultimo = t;
        let valor: string | undefined;
        try {
          if (nativo) {
            valor = (await nativo.detect(v))[0]?.rawValue;
          } else if (ctx) {
            canvas.width = v.videoWidth;
            canvas.height = v.videoHeight;
            ctx.drawImage(v, 0, 0);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            valor = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data;
          }
        } catch {
          /* cuadro ilegible: se intenta con el siguiente */
        }
        if (valor && activo) {
          activo = false;
          navigator.vibrate?.(80);
          detectado.current(valor);
          return;
        }
      }
      raf = requestAnimationFrame((n) => void leer(n));
    };

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Este navegador no permite usar la cámara. Abra SIGA con HTTPS o escriba el código.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (!activo) return;
        if (video.current) {
          video.current.srcObject = stream;
          await video.current.play();
        }
        raf = requestAnimationFrame((n) => void leer(n));
      } catch (e) {
        const nombre = e instanceof DOMException ? e.name : '';
        setError(
          nombre === 'NotAllowedError'
            ? 'Permiso de cámara denegado. Actívelo en la configuración del navegador.'
            : nombre === 'NotFoundError'
              ? 'No se encontró ninguna cámara en este equipo.'
              : 'No se pudo abrir la cámara.',
        );
      }
    })();

    return () => {
      activo = false;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  if (error) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <CameraOff className="size-4 shrink-0" /> {error}
      </div>
    );
  }
  return (
    <div className="relative overflow-hidden rounded-xl bg-black">
      <video ref={video} className="aspect-square w-full object-cover sm:aspect-video" muted playsInline />
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="size-52 rounded-2xl border-4 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
      </div>
      <p className="absolute inset-x-0 bottom-2 text-center text-sm font-medium text-white">Apunte la cámara al código QR del lote</p>
    </div>
  );
}
