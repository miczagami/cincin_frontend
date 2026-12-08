import { useRef, useState, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { X, Zap, ZapOff } from 'lucide-react';
import { Spinner } from '../../components/ui';
import useScanStore from '../../context/scanStore';

export default function ScanPage() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { scanLabel, isScanning, scanError, clearScanError } = useScanStore();
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [stream, setStream] = useState(null);
  const [mode, setMode] = useState('camera');
  const [flash, setFlash] = useState(false);
  const [cameraError, setCameraError] = useState(null);

  useEffect(() => {
    let active = true;
    const start = async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
        if (active && videoRef.current) { videoRef.current.srcObject = s; setStream(s); }
      } catch (err) {
        if (active) setCameraError(err.name === 'NotAllowedError' ? 'Camera access denied. Enable it in your device settings.' : 'Could not access camera.');
      }
    };
    if (mode === 'camera') start();
    return () => { active = false; stream?.getTracks().forEach(t => t.stop()); };
  }, [mode]);

  const toggleFlash = useCallback(async () => {
    if (!stream) return;
    try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: !flash }] }); setFlash(!flash); } catch {}
  }, [stream, flash]);

  const handleCapture = useCallback(async () => {
    if (!videoRef.current || !canvasRef.current) return;
    const v = videoRef.current, c = canvasRef.current;
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    c.toBlob(async (blob) => {
      if (!blob) return;
      const result = await scanLabel(new File([blob], 'label.jpg', { type: 'image/jpeg' }));
      if (result.success) navigate('/scan/confirm');
    }, 'image/jpeg', 0.85);
  }, [scanLabel, navigate]);

  return (
    <div className="h-full relative bg-black overflow-hidden">
      <video ref={videoRef} autoPlay playsInline muted className="absolute inset-0 w-full h-full object-cover" />
      <canvas ref={canvasRef} className="hidden" />

      {cameraError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-cin-espresso/90 px-8 text-center z-10">
          <span className="text-4xl mb-4">📷</span>
          <p className="text-sm text-cin-text font-body leading-relaxed">{cameraError}</p>
          <button onClick={() => navigate('/scan/search')} className="cin-btn-outline mt-6 w-auto px-8">Use manual search instead</button>
        </div>
      )}

      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <div className="w-[min(15rem,62%)] aspect-[12/17] max-h-[52%] short:max-h-[62%] border-2 border-cin-gold/60 rounded-2xl relative -translate-y-6 short:translate-y-0">
          {['top-0 left-0 border-t-[3px] border-l-[3px]', 'top-0 right-0 border-t-[3px] border-r-[3px]', 'bottom-0 left-0 border-b-[3px] border-l-[3px]', 'bottom-0 right-0 border-b-[3px] border-r-[3px]'].map((pos, i) => (
            <div key={i} className={`absolute w-6 h-6 border-cin-gold rounded ${pos}`} />
          ))}
        </div>
        <p className="absolute bottom-[-40px] inset-x-0 text-center text-sm text-cin-text font-body short:hidden">{t('scan.pointCamera')}</p>
      </div>

      {scanError && !isScanning && !cameraError && (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center bg-cin-espresso/90 px-8 text-center z-20">
          <span className="text-4xl mb-4">🍷</span>
          <p className="text-base text-cin-cream font-display font-semibold">
            {scanError === 'No matching bottle found' ? "We couldn't identify this bottle" : 'The scan didn’t work'}
          </p>
          <p className="text-sm text-cin-text font-body leading-relaxed mt-2">
            {scanError === 'No matching bottle found'
              ? 'Try again with the front label filling the frame, in good light, or search for it by name.'
              : scanError}
          </p>
          <button onClick={clearScanError} className="cin-btn-primary mt-6 w-auto px-8">Try again</button>
          <button onClick={() => { clearScanError(); navigate('/scan/search'); }} className="cin-btn-outline mt-3 w-auto px-8">Search by name</button>
        </div>
      )}

      {isScanning && (
        <div className="absolute inset-0 bg-cin-espresso/70 flex flex-col items-center justify-center z-20">
          <Spinner size={40} />
          <p className="text-sm text-cin-gold font-body mt-4">Identifying bottle…</p>
          <p className="text-xs text-cin-muted font-body mt-1">A bottle new to CinCin is looked up online, which can take a few seconds more</p>
        </div>
      )}

      <div className="absolute top-1 left-gutter right-gutter flex justify-between z-10">
        <button onClick={() => { stream?.getTracks().forEach(t => t.stop()); navigate(-1); }} className="min-h-[44px] px-1 text-cin-cream text-sm font-body flex items-center gap-1"><X className="w-4 h-4" /> {t('scan.close')}</button>
        <button onClick={toggleFlash} className="min-h-[44px] px-1 text-cin-muted text-xs font-body flex items-center gap-1">{flash ? <Zap className="w-3.5 h-3.5 text-cin-gold" /> : <ZapOff className="w-3.5 h-3.5" />} {t('scan.flash')}</button>
      </div>

      <div className="absolute bottom-[104px] short:bottom-3 left-0 right-0 short:right-24 flex justify-center gap-2 tablet:gap-3 z-10 px-gutter">
        {['camera', 'barcode', 'search'].map((m) => (
          <button key={m} onClick={() => m === 'search' ? navigate('/scan/search') : setMode(m)}
            className={`px-4 min-h-[44px] rounded-full text-sm font-display font-semibold transition-all ${mode === m ? 'bg-cin-gold text-cin-espresso' : 'bg-white/10 text-cin-text hover:bg-white/15'}`}>
            {t(`scan.${m}`)}
          </button>
        ))}
      </div>

      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 short:bottom-auto short:left-auto short:top-1/2 short:-translate-y-1/2 short:translate-x-0 short:right-gutter z-10">
        <button onClick={handleCapture} disabled={isScanning} aria-label={t('scan.capture')} data-primary-action className="w-16 h-16 rounded-full border-[3px] border-white flex items-center justify-center disabled:opacity-40">
          <div className="w-[52px] h-[52px] rounded-full bg-white" />
        </button>
      </div>
    </div>
  );
}
