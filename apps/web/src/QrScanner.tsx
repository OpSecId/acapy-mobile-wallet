import {ScannerFrame, type ScannerStatus} from '@acapy-mobile-wallet/ui';
import {useEffect, useEffectEvent, useRef, useState} from 'react';

/** The subset of the Barcode Detection API used here. */
interface Detector {
  detect(source: HTMLVideoElement): Promise<Array<{rawValue: string}>>;
}

/**
 * The browser's BarcodeDetector when it reads QR codes, otherwise the zxing
 * polyfill, loaded on first use with its wasm served from this app (never
 * from a CDN).
 */
async function createDetector(): Promise<Detector> {
  const native = (globalThis as {BarcodeDetector?: {
    new(options: {formats: string[]}): Detector;
    getSupportedFormats(): Promise<string[]>;
  }}).BarcodeDetector;
  if(native && (await native.getSupportedFormats()).includes('qr_code')) {
    return new native({formats: ['qr_code']});
  }
  const [{BarcodeDetector, prepareZXingModule}, {default: wasmUrl}] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url')
  ]);
  prepareZXingModule({
    overrides: {locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path)}
  });
  return new BarcodeDetector({formats: ['qr_code']});
}

const SCAN_INTERVAL_MS = 250;

/** Camera preview that calls `onDetect` once with the first QR code it reads. */
export function QrScanner({onDetect}: {onDetect: (value: string) => void}) {
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<ScannerStatus>('starting');
  const detected = useEffectEvent(onDetect);

  useEffect(() => {
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'environment'}, audio: false});
      } catch(error) {
        if(!stopped) {
          setStatus((error as Error).name === 'NotAllowedError' ? 'denied' : 'error');
        }
        return;
      }
      if(stopped || !video.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      video.current.srcObject = stream;
      await video.current.play().catch(() => {});
      let detector: Detector;
      try {
        detector = await createDetector();
      } catch {
        if(!stopped) {
          setStatus('error');
        }
        return;
      }
      if(stopped) {
        return;
      }
      setStatus('scanning');
      const scan = async () => {
        if(stopped || !video.current) {
          return;
        }
        if(video.current.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          const codes = await detector.detect(video.current).catch(() => []);
          const value = codes[0]?.rawValue;
          if(value && !stopped) {
            stopped = true;
            detected(value);
            return;
          }
        }
        timer = setTimeout(scan, SCAN_INTERVAL_MS);
      };
      void scan();
    })();

    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach(track => track.stop());
    };
  }, []);

  return (
    <ScannerFrame status={status}>
      <video ref={video} muted playsInline aria-hidden="true" className="size-full object-cover" />
    </ScannerFrame>
  );
}
