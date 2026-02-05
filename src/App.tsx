import { useState, useRef, useCallback, useEffect } from 'react';
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import { cn } from './utils/cn';

interface Recording {
  id: string;
  url: string;
  name: string;
  date: Date;
  size: number;
}

export function App() {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recordingTime, setRecordingTime] = useState(0);
  const [isConverting, setIsConverting] = useState(false);
  const [conversionProgress, setConversionProgress] = useState(0);
  const [ffmpegLoaded, setFfmpegLoaded] = useState(false);
  const [ffmpegLoading, setFfmpegLoading] = useState(false);
  
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const videoRef = useRef<HTMLVideoElement>(null);
  const timerRef = useRef<number | null>(null);
  const ffmpegRef = useRef<FFmpeg | null>(null);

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

  // Загрузка FFmpeg
  const loadFFmpeg = async () => {
    if (ffmpegLoaded || ffmpegLoading) return;
    
    setFfmpegLoading(true);
    try {
      const ffmpeg = new FFmpeg();
      ffmpegRef.current = ffmpeg;
      
      ffmpeg.on('progress', ({ progress }) => {
        setConversionProgress(Math.round(progress * 100));
      });

      const baseURL = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm';
      await ffmpeg.load({
        coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
        wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm'),
      });
      
      setFfmpegLoaded(true);
    } catch (err) {
      console.error('Ошибка загрузки FFmpeg:', err);
    } finally {
      setFfmpegLoading(false);
    }
  };

  useEffect(() => {
    loadFFmpeg();
  }, []);

  // Конвертация WebM в MP4
  const convertToMp4 = async (webmBlob: Blob): Promise<Blob> => {
    if (!ffmpegRef.current || !ffmpegLoaded) {
      console.warn('FFmpeg не загружен, возвращаем WebM');
      return webmBlob;
    }

    const ffmpeg = ffmpegRef.current;
    
    try {
      const inputFileName = 'input.webm';
      const outputFileName = 'output.mp4';
      
      await ffmpeg.writeFile(inputFileName, await fetchFile(webmBlob));
      
      await ffmpeg.exec([
        '-i', inputFileName,
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-movflags', '+faststart',
        outputFileName
      ]);
      
      const data = await ffmpeg.readFile(outputFileName);
      const uint8Array = new Uint8Array(data as Uint8Array);
      const mp4Blob = new Blob([uint8Array], { type: 'video/mp4' });
      
      // Очистка
      await ffmpeg.deleteFile(inputFileName);
      await ffmpeg.deleteFile(outputFileName);
      
      return mp4Blob;
    } catch (err) {
      console.error('Ошибка конвертации:', err);
      return webmBlob;
    }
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
      } catch (err: any) {
        if (err.name === 'NotAllowedError') {
          setError('Вы отменили выбор экрана. Нажмите "Начать запись" и выберите экран для записи.');
        } else if (err.name === 'NotFoundError') {
          setError('Не найден источник для записи.');
        } else if (err.name === 'NotReadableError') {
          setError('Не удалось получить доступ к экрану. Возможно, он уже используется.');
        } else {
          setError(`Ошибка: ${err.message || 'Не удалось получить доступ к экрану'}`);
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
      } catch (err) {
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
        if (chunksRef.current.length === 0) {
          setError('Запись пуста. Попробуйте ещё раз.');
          return;
        }

        const webmBlob = new Blob(chunksRef.current, { type: 'video/webm' });
        
        setIsConverting(true);
        setConversionProgress(0);
        
        let finalBlob: Blob;
        let extension = 'mp4';
        
        if (ffmpegLoaded) {
          finalBlob = await convertToMp4(webmBlob);
          if (finalBlob.type !== 'video/mp4') {
            extension = 'webm';
          }
        } else {
          finalBlob = webmBlob;
          extension = 'webm';
        }
        
        setIsConverting(false);
        
        const url = URL.createObjectURL(finalBlob);
        const newRecording: Recording = {
          id: Date.now().toString(),
          url,
          name: `Запись_${new Date().toLocaleString('ru-RU').replace(/[,:]/g, '-').replace(/\s/g, '_')}.${extension}`,
          date: new Date(),
          size: finalBlob.size,
        };
        setRecordings((prev) => [newRecording, ...prev]);
        chunksRef.current = [];
      };

      mediaRecorder.onerror = (e: any) => {
        console.error('MediaRecorder ошибка:', e);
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
      
    } catch (err: any) {
      console.error('Ошибка при запуске записи:', err);
      setError(`Произошла ошибка: ${err.message || 'Не удалось начать запись'}`);
    }
  }, [ffmpegLoaded]);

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

  const downloadRecording = (recording: Recording) => {
    const a = document.createElement('a');
    a.href = recording.url;
    a.download = recording.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const deleteRecording = (id: string) => {
    setRecordings((prev) => {
      const recording = prev.find((r) => r.id === id);
      if (recording) {
        URL.revokeObjectURL(recording.url);
      }
      return prev.filter((r) => r.id !== id);
    });
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-purple-900 to-slate-900">
      {/* Header */}
      <header className="border-b border-white/10 bg-black/20 backdrop-blur-xl">
        <div className="mx-auto max-w-6xl px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-red-500 to-pink-600 shadow-lg shadow-red-500/25">
              <svg className="h-5 w-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <circle cx="12" cy="12" r="10" />
                <circle cx="12" cy="12" r="4" fill="currentColor" />
              </svg>
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">Запись Экрана</h1>
              <p className="text-xs text-slate-400">Записывайте экран прямо в браузере</p>
            </div>
            {/* FFmpeg status */}
            <div className="ml-auto">
              {ffmpegLoading && (
                <span className="flex items-center gap-2 text-xs text-yellow-400">
                  <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  Загрузка конвертера...
                </span>
              )}
              {ffmpegLoaded && (
                <span className="flex items-center gap-1 text-xs text-green-400">
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  MP4 готов
                </span>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8">
        {/* Error Message */}
        {error && (
          <div className="mb-6 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-300">
            <div className="flex items-start gap-2">
              <svg className="h-5 w-5 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <div>
                <span>{error}</span>
                <button 
                  onClick={() => setError(null)}
                  className="ml-2 text-red-400 hover:text-red-300 underline"
                >
                  Закрыть
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Converting Overlay */}
        {isConverting && (
          <div className="mb-6 rounded-xl border border-blue-500/30 bg-blue-500/10 p-4 text-blue-300">
            <div className="flex items-center gap-3">
              <svg className="h-5 w-5 animate-spin" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              <div className="flex-1">
                <p>Конвертация в MP4...</p>
                <div className="mt-2 h-2 w-full rounded-full bg-blue-900/50 overflow-hidden">
                  <div 
                    className="h-full bg-blue-500 transition-all duration-300"
                    style={{ width: `${conversionProgress}%` }}
                  />
                </div>
              </div>
              <span className="font-mono">{conversionProgress}%</span>
            </div>
          </div>
        )}

        <div className="grid gap-8 lg:grid-cols-3">
          {/* Recording Panel */}
          <div className="lg:col-span-2">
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
                    <svg className="mb-4 h-16 w-16" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1}>
                      <rect x="2" y="3" width="20" height="14" rx="2" />
                      <path d="M8 21h8" />
                      <path d="M12 17v4" />
                    </svg>
                    <p className="text-lg">Нажмите "Начать запись"</p>
                    <p className="text-sm">чтобы выбрать экран для записи</p>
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
                    disabled={isConverting}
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
                      Остановить
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Tips */}
            <div className="mt-6 rounded-xl border border-white/10 bg-white/5 p-4">
              <h3 className="mb-2 font-medium text-white">💡 Советы</h3>
              <ul className="space-y-1 text-sm text-slate-400">
                <li>• Вы можете записать весь экран, окно или вкладку браузера</li>
                <li>• Включите "Также поделиться звуком вкладки" для записи аудио</li>
                <li>• Записи сохраняются в формате MP4 {!ffmpegLoaded && '(конвертер загружается...)'}</li>
                <li>• Нажмите "Остановить" или прекратите демонстрацию экрана для завершения</li>
              </ul>
            </div>
          </div>

          {/* Recordings List */}
          <div className="lg:col-span-1">
            <div className="rounded-2xl border border-white/10 bg-black/30 p-6 backdrop-blur-xl">
              <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold text-white">
                <svg className="h-5 w-5 text-purple-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                </svg>
                Записи
                {recordings.length > 0 && (
                  <span className="ml-auto rounded-full bg-purple-500/20 px-2 py-0.5 text-xs text-purple-300">
                    {recordings.length}
                  </span>
                )}
              </h2>

              {recordings.length === 0 ? (
                <div className="py-8 text-center text-slate-500">
                  <svg className="mx-auto mb-3 h-12 w-12" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                  <p>Нет записей</p>
                  <p className="text-sm">Ваши записи появятся здесь</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {recordings.map((recording) => (
                    <div
                      key={recording.id}
                      className="group rounded-xl border border-white/5 bg-white/5 p-3 transition-all hover:border-white/10 hover:bg-white/10"
                    >
                      <div className="mb-2 flex items-start justify-between">
                        <div className="flex-1 min-w-0">
                          <p className="truncate text-sm font-medium text-white">
                            {recording.name}
                          </p>
                          <p className="text-xs text-slate-500">
                            {formatSize(recording.size)}
                          </p>
                        </div>
                      </div>
                      
                      <div className="flex gap-2">
                        <button
                          onClick={() => downloadRecording(recording)}
                          className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-purple-500/20 px-3 py-2 text-sm font-medium text-purple-300 transition-colors hover:bg-purple-500/30"
                        >
                          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                          </svg>
                          Скачать
                        </button>
                        <button
                          onClick={() => deleteRecording(recording.id)}
                          className="flex items-center justify-center rounded-lg bg-red-500/10 px-3 py-2 text-red-400 transition-colors hover:bg-red-500/20"
                        >
                          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="mt-auto border-t border-white/10 bg-black/20 py-4 text-center text-sm text-slate-500">
        Запись экрана работает локально в вашем браузере. Данные не передаются на сервер.
      </footer>
    </div>
  );
}
