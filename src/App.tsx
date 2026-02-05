import { useState, useRef } from 'react';

export function App() {
  const [isRecording, setIsRecording] = useState(false);
  const [error, setError] = useState('');
  const [seconds, setSeconds] = useState(0);
  
  const mediaRecorder = useRef<MediaRecorder | null>(null);
  const recordedChunks = useRef<Blob[]>([]);
  const videoRef = useRef<HTMLVideoElement>(null);
  const timerRef = useRef<number>(0);

  const formatTime = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  };

  async function startRecording() {
    setError('');
    recordedChunks.current = [];

    try {
      // Запрашиваем доступ к экрану
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true
      });

      // Показываем превью
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }

      // Создаём рекордер
      const recorder = new MediaRecorder(stream);
      mediaRecorder.current = recorder;

      // Собираем данные
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          recordedChunks.current.push(event.data);
        }
      };

      // Когда запись остановлена - скачиваем
      recorder.onstop = () => {
        // Останавливаем все треки
        stream.getTracks().forEach(track => track.stop());
        
        if (videoRef.current) {
          videoRef.current.srcObject = null;
        }

        // Скачиваем файл
        if (recordedChunks.current.length > 0) {
          const blob = new Blob(recordedChunks.current, { type: 'video/webm' });
          const url = URL.createObjectURL(blob);
          
          const a = document.createElement('a');
          a.href = url;
          a.download = `screen-recording-${Date.now()}.webm`;
          a.click();
          
          URL.revokeObjectURL(url);
        }

        setIsRecording(false);
        setSeconds(0);
        clearInterval(timerRef.current);
      };

      // Если пользователь нажал "Остановить демонстрацию"
      stream.getVideoTracks()[0].onended = () => {
        stopRecording();
      };

      // Запускаем запись
      recorder.start(100); // каждые 100мс собираем данные
      setIsRecording(true);

      // Таймер
      setSeconds(0);
      timerRef.current = window.setInterval(() => {
        setSeconds(s => s + 1);
      }, 1000);

    } catch (err) {
      console.error('Ошибка:', err);
      if ((err as Error).name === 'NotAllowedError') {
        setError('Вы отменили выбор экрана. Попробуйте ещё раз.');
      } else {
        setError('Не удалось начать запись: ' + (err as Error).message);
      }
    }
  }

  function stopRecording() {
    if (mediaRecorder.current && mediaRecorder.current.state !== 'inactive') {
      mediaRecorder.current.stop();
    }
  }

  return (
    <div className="min-h-screen bg-gray-900 text-white p-8">
      <div className="max-w-3xl mx-auto">
        <h1 className="text-4xl font-bold text-center mb-2">🎬 Запись экрана</h1>
        <p className="text-gray-400 text-center mb-8">Нажмите кнопку, выберите экран, запишите, скачайте</p>

        {/* Ошибка */}
        {error && (
          <div className="bg-red-500/20 border border-red-500 text-red-300 p-4 rounded-lg mb-6">
            {error}
            <button onClick={() => setError('')} className="ml-4 underline">Закрыть</button>
          </div>
        )}

        {/* Превью */}
        <div className="bg-gray-800 rounded-2xl overflow-hidden mb-6 aspect-video flex items-center justify-center relative">
          <video 
            ref={videoRef} 
            muted 
            playsInline
            className="w-full h-full object-contain"
            style={{ display: isRecording ? 'block' : 'none' }}
          />
          
          {!isRecording && (
            <div className="text-center text-gray-500">
              <div className="text-6xl mb-4">🖥️</div>
              <p>Здесь будет превью записи</p>
            </div>
          )}

          {/* Индикатор записи */}
          {isRecording && (
            <div className="absolute top-4 left-4 bg-red-600 px-4 py-2 rounded-full flex items-center gap-2 animate-pulse">
              <span className="w-3 h-3 bg-white rounded-full"></span>
              <span className="font-mono font-bold">{formatTime(seconds)}</span>
            </div>
          )}
        </div>

        {/* Кнопки */}
        <div className="flex justify-center gap-4">
          {!isRecording ? (
            <button
              onClick={startRecording}
              className="bg-red-600 hover:bg-red-700 text-white text-xl font-bold px-10 py-5 rounded-xl transition-all hover:scale-105 flex items-center gap-3"
            >
              <span className="w-5 h-5 bg-white rounded-full"></span>
              Начать запись
            </button>
          ) : (
            <button
              onClick={stopRecording}
              className="bg-white hover:bg-gray-200 text-gray-900 text-xl font-bold px-10 py-5 rounded-xl transition-all hover:scale-105 flex items-center gap-3"
            >
              <span className="w-5 h-5 bg-red-600 rounded"></span>
              Остановить и скачать
            </button>
          )}
        </div>

        {/* Инструкция */}
        <div className="mt-10 bg-gray-800 rounded-xl p-6">
          <h2 className="text-xl font-bold mb-4">📋 Как пользоваться:</h2>
          <ol className="space-y-3 text-gray-300">
            <li className="flex gap-3">
              <span className="bg-blue-600 w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-sm font-bold">1</span>
              <span>Нажмите <strong>"Начать запись"</strong></span>
            </li>
            <li className="flex gap-3">
              <span className="bg-blue-600 w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-sm font-bold">2</span>
              <span>В открывшемся окне выберите что записывать: весь экран, окно или вкладку</span>
            </li>
            <li className="flex gap-3">
              <span className="bg-blue-600 w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-sm font-bold">3</span>
              <span>Для записи со звуком отметьте <strong>"Поделиться звуком"</strong></span>
            </li>
            <li className="flex gap-3">
              <span className="bg-blue-600 w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-sm font-bold">4</span>
              <span>Нажмите <strong>"Остановить и скачать"</strong> — файл сразу скачается</span>
            </li>
          </ol>
        </div>

        {/* Формат */}
        <div className="mt-6 text-center text-gray-500 text-sm">
          Формат записи: WebM (открывается в VLC, Chrome, Firefox и других плеерах)
        </div>
      </div>
    </div>
  );
}
