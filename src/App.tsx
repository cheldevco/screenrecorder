import { useState, useRef, useCallback } from 'react';
import { cn } from './utils/cn';

export function App() {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recordingTime, setRecordingTime] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const videoRef = useRef<HTMLVideoElement>(null);
  const timerRef = useRef<number | null>(null);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  };

  const getSupportedMimeType = () => {
    const mimeTypes = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp8',
      'video/webm',
      'video/mp4',
    ];
    
    for (const mimeType of mimeTypes) {
      if (MediaRecorder.isTypeSupported(mimeType)) {
        return mimeType;
      }
    }
    return 'video/webm';
  };

  const downloadFile = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const startRecording = useCallback(async () => {
    try {
      setError(null);
      
      // Проверяем поддержку API
      if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
        setError('Ваш браузер не поддерживает запись экрана. Используйте Chrome, Firefox или Edge.');
        return;
      }

      let displayStream: MediaStream;
      
      try {
        displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: {
            width: { ideal: 1920 },
            height: { ideal: 1080 },
            frameRate: { ideal: 30 }
          },
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
          },
        });
      } catch (err: unknown) {
        const error = err as Error & { name?: string };
        if (error.name === 'NotAllowedError') {
          setError('Вы отменили выбор экрана. Нажмите "Начать запись" и выберите экран для записи.');
        } else if (error.name === 'NotFoundError') {
          setError('Не найден источник для записи.');
        } else if (error.name === 'NotReadableError') {
          setError('Не удалось получить доступ к экрану. Возможно, он уже используется.');
        } else {
          setError(`Ошибка: ${error.message || 'Не удалось получить доступ к экрану'}`);
        }
        return;
      }

      setStream(displayStream);
      
      if (videoRef.current) {
        videoRef.current.srcObject = displayStream;
        videoRef.current.play().catch(() => {});
      }

      const mimeType = getSupportedMimeType();
      console.log('Используемый MIME тип:', mimeType);

      let mediaRecorder: MediaRecorder;
      try {
        mediaRecorder = new MediaRecorder(displayStream, {
          mimeType,
          videoBitsPerSecond: 2500000,
        });
      } catch {
        mediaRecorder = new MediaRecorder(displayStream);
      }

      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      mediaRecorder.onstop = async () => {
        setIsProcessing(true);
        
        if (chunksRef.current.length === 0) {
          setError('Запись пуста. Попробуйте ещё раз.');
          setIsProcessing(false);
          return;
        }

        // Создаём blob из записанных данных
        const mimeType = mediaRecorderRef.current?.mimeType || 'video/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        
        // Определяем расширение файла
        const extension = mimeType.includes('mp4') ? 'mp4' : 'webm';
        const filename = `Запись_${new Date().toLocaleString('ru-RU').replace(/[,:]/g, '-').replace(/\\s/g, '_')}.${extension}`;
        
        console.log(`Скачивание: ${filename}, размер: ${formatSize(blob.size)}`);
        
        // Автоматическое скачивание
        downloadFile(blob, filename);
        
        chunksRef.current = [];
        setIsProcessing(false);
      };

      mediaRecorder.onerror = () => {
        setError('Произошла ошибка во время записи.');
        stopRecording();
      };

      displayStream.getVideoTracks()[0].onended = () => {
        stopRecording();
      };

      mediaRecorder.start(1000);
      setIsRecording(true);
      setRecordingTime(0);
      
      timerRef.current = window.setInterval(() => {
        setRecordingTime((prev) => prev + 1);
      }, 1000);
      
    } catch (err: unknown) {
      const error = err as Error;
      console.error('Ошибка при запуске записи:', error);
      setError(`Произошла ошибка: ${error.message || 'Не удалось начать запись'}`);
    }
  }, []);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current) {
      if (mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
      
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      
      setStream(null);
      setIsRecording(false);
      setIsPaused(false);
      setRecordingTime(0);
    }
  }, [stream]);

  const pauseRecording = useCallback(() => {
    if (mediaRecorderRef.current && isRecording) {
      if (isPaused) {
        mediaRecorderRef.current.resume();
        timerRef.current = window.setInterval(() => {
          setRecordingTime((prev) => prev + 1);
        }, 1000);
      } else {
        mediaRecorderRef.current.pause();
        if (timerRef.current) {
          clearInterval(timerRef.current);
        }
      }
      setIsPaused(!isPaused);
    }
  }, [isRecording, isPaused]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-purple-900 to-slate-900">
      {/* Header */}
      <header className="border-b border-white/10 bg-black/20 backdrop-blur-xl">
        <div className="mx-auto max-w-4xl px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-red-500 to-pink-600 shadow-lg shadow-red-500/25">
              <svg className="h-5 w-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <circle cx="12" cy="12" r="10" />
                <circle cx="12" cy="12" r="4" fill="currentColor" />
              </svg>
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">Запись Экрана</h1>
              <p className="text-xs text-slate-400">Записывайте и скачивайте сразу</p>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8">
        {/* Error Message */}
        {error && (
          <div className="mb-6 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-300">
            <div className="flex items-start gap-2">
              <svg className="h-5 w-5 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <div className="flex-1">
                <span>{error}</span>
              </div>
              <button 
                onClick={() => setError(null)}
                className="text-red-400 hover:text-red-300"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        )}

        {/* Processing Overlay */}
        {isProcessing && (
          <div className="mb-6 rounded-xl border border-blue-500/30 bg-blue-500/10 p-4 text-blue-300">
            <div className="flex items-center gap-3">
              <svg className="h-5 w-5 animate-spin" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              <p>Подготовка файла для скачивания...</p>
            </div>
          </div>
        )}

        {/* Recording Panel */}
        <div className="overflow-hidden rounded-2xl border border-white/10 bg-black/30 backdrop-blur-xl">
          {/* Preview Area */}
          <div className="relative aspect-video bg-slate-900/50">
            {isRecording ? (
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className="h-full w-full object-contain"
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center text-slate-500">
                <svg className="mb-4 h-20 w-20" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1}>
                  <rect x="2" y="3" width="20" height="14" rx="2" />
                  <path d="M8 21h8" />
                  <path d="M12 17v4" />
                </svg>
                <p className="text-xl font-medium">Готов к записи</p>
                <p className="text-sm mt-1">Нажмите кнопку ниже, чтобы начать</p>
              </div>
            )}
            
            {/* Recording Indicator */}
            {isRecording && (
              <div className="absolute left-4 top-4 flex items-center gap-2 rounded-full bg-black/60 px-3 py-1.5 backdrop-blur-sm">
                <span className={cn(
                  "h-3 w-3 rounded-full",
                  isPaused ? "bg-yellow-500" : "bg-red-500 animate-pulse"
                )} />
                <span className="font-mono text-sm text-white">{formatTime(recordingTime)}</span>
                <span className="text-xs text-slate-400">{isPaused ? 'Пауза' : 'Запись'}</span>
              </div>
            )}
          </div>

          {/* Controls */}
          <div className="flex items-center justify-center gap-4 border-t border-white/10 bg-black/20 p-6">
            {!isRecording ? (
              <button
                onClick={startRecording}
                disabled={isProcessing}
                className="group flex items-center gap-3 rounded-xl bg-gradient-to-r from-red-500 to-pink-600 px-8 py-4 font-semibold text-white shadow-lg shadow-red-500/25 transition-all hover:scale-105 hover:shadow-xl hover:shadow-red-500/30 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/20">
                  <span className="h-3 w-3 rounded-full bg-white" />
                </span>
                Начать запись
              </button>
            ) : (
              <>
                <button
                  onClick={pauseRecording}
                  className={cn(
                    "flex items-center gap-2 rounded-xl px-6 py-3 font-medium transition-all hover:scale-105",
                    isPaused 
                      ? "bg-green-500/20 text-green-400 hover:bg-green-500/30" 
                      : "bg-yellow-500/20 text-yellow-400 hover:bg-yellow-500/30"
                  )}
                >
                  {isPaused ? (
                    <>
                      <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 24 24">
                        <path d="M8 5v14l11-7z" />
                      </svg>
                      Продолжить
                    </>
                  ) : (
                    <>
                      <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 24 24">
                        <path d="M6 4h4v16H6zM14 4h4v16h-4z" />
                      </svg>
                      Пауза
                    </>
                  )}
                </button>
                
                <button
                  onClick={stopRecording}
                  className="flex items-center gap-2 rounded-xl bg-red-500/20 px-6 py-3 font-medium text-red-400 transition-all hover:scale-105 hover:bg-red-500/30"
                >
                  <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 24 24">
                    <rect x="6" y="6" width="12" height="12" rx="1" />
                  </svg>
                  Остановить и скачать
                </button>
              </>
            )}
          </div>
        </div>

        {/* Info Cards */}
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-white/10 bg-white/5 p-5">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-purple-500/20">
              <svg className="h-5 w-5 text-purple-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
              </svg>
            </div>
            <h3 className="font-medium text-white">Выберите источник</h3>
            <p className="mt-1 text-sm text-slate-400">Весь экран, окно приложения или вкладка браузера</p>
          </div>
          
          <div className="rounded-xl border border-white/10 bg-white/5 p-5">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-blue-500/20">
              <svg className="h-5 w-5 text-blue-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" />
              </svg>
            </div>
            <h3 className="font-medium text-white">Со звуком</h3>
            <p className="mt-1 text-sm text-slate-400">Включите "Поделиться звуком" для записи аудио</p>
          </div>
          
          <div className="rounded-xl border border-white/10 bg-white/5 p-5">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-green-500/20">
              <svg className="h-5 w-5 text-green-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
            </div>
            <h3 className="font-medium text-white">Мгновенное скачивание</h3>
            <p className="mt-1 text-sm text-slate-400">Файл скачается автоматически после остановки</p>
          </div>
        </div>

        {/* Tips */}
        <div className="mt-6 rounded-xl border border-white/10 bg-white/5 p-5">
          <h3 className="mb-3 flex items-center gap-2 font-medium text-white">
            <span className="text-xl">💡</span>
            Советы для записи
          </h3>
          <ul className="space-y-2 text-sm text-slate-400">
            <li className="flex items-start gap-2">
              <span className="text-purple-400">•</span>
              Для записи вкладки браузера со звуком выберите вкладку и отметьте "Также поделиться звуком вкладки"
            </li>
            <li className="flex items-start gap-2">
              <span className="text-purple-400">•</span>
              Вы можете приостановить запись и продолжить позже
            </li>
            <li className="flex items-start gap-2">
              <span className="text-purple-400">•</span>
              Запись также остановится, если вы нажмёте "Остановить демонстрацию" в браузере
            </li>
            <li className="flex items-start gap-2">
              <span className="text-purple-400">•</span>
              Файл сохраняется в формате WebM — его можно открыть в любом современном браузере или видеоплеере
            </li>
          </ul>
        </div>
      </main>

      {/* Footer */}
      <footer className="mt-8 border-t border-white/10 bg-black/20 py-4 text-center text-sm text-slate-500">
        <div className="flex items-center justify-center gap-2">
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
          </svg>
          Вся обработка происходит локально. Ваши данные не покидают устройство.
        </div>
      </footer>
    </div>
  );
}
