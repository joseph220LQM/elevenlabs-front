import React, { useEffect, useRef, useState } from "react";

const joinURL = (base = "", path = "") =>
  `${String(base).replace(/\/+$/, "")}/${String(path).replace(/^\/+/, "")}`;

// 🎧 Mozart 2.0 — Modo llamada continua real
export default function VoiceChatWidget({
  apiBase = import.meta?.env?.VITE_API_BASE ?? "https://elevenlabs-back-production.up.railway.app",
  wsPath = "wss://elevenlabs-back-production.up.railway.app/ws",
  clientId,
  title = "AGENTE MOZART 2.0",
  subtitle = "Modo llamada continua en tiempo real",
  greeting = "Hola 👋 Soy Mozart. Ya estás en línea, háblame libremente.",
  position = "bottom-right",
  zIndex = 50,
}) {
  const clientIdRef = useRef(
    clientId ||
      localStorage.getItem("mozart.clientId") ||
      (() => {
        const gen =
          (crypto?.randomUUID?.() ??
            `client-${Date.now()}-${Math.random().toString(36).slice(2)}`);
        localStorage.setItem("mozart.clientId", gen);
        return gen;
      })()
  );

  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const wsRef = useRef(null);
  const mediaRef = useRef({ stream: null, node: null, ctx: null });
  const audioRef = useRef(null);
  const ttsAbortRef = useRef(null);

  const WS_URL = (() => {
    if (wsPath && /^wss?:\/\//i.test(wsPath)) return wsPath;
    const wsBase = apiBase.replace(/^http(s?):\/\//i, (_, s) => `ws${s ? "s" : ""}://`);
    return joinURL(wsBase, wsPath);
  })();

  // --- Detener voz actual
  const stopSpeak = async () => {
    try {
      if (ttsAbortRef.current) {
        ttsAbortRef.current.abort();
        ttsAbortRef.current = null;
      }
    } catch {}
    try {
      if (!audioRef.current) audioRef.current = new Audio();
      const a = audioRef.current;
      a.pause();
      if (a.src && a.src.startsWith("blob:")) URL.revokeObjectURL(a.src);
      a.src = "";
      fetch(joinURL(apiBase, "/speak/stop") + `?clientId=${clientIdRef.current}`, {
        method: "POST",
      }).catch(() => {});
    } catch {}
  };

  // --- Reproduce voz en tiempo real
  const speak = async (text) => {
    if (!text || !text.trim()) return;
    setSpeaking(true);
    try {
      const ctrl = new AbortController();
      ttsAbortRef.current = ctrl;
      const res = await fetch(joinURL(apiBase, "/speak") + `?clientId=${clientIdRef.current}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal: ctrl.signal,
      });

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      if (!audioRef.current) audioRef.current = new Audio();
      const a = audioRef.current;
      a.src = url;
      a.onended = () => URL.revokeObjectURL(url);
      await a.play().catch((err) => console.warn("⚠️ Autoplay:", err));
    } catch (err) {
      console.error("❌ Error speak:", err);
    } finally {
      setSpeaking(false);
    }
  };

  // --- Inicia la llamada
  const startRecording = async () => {
    if (listening) return;
    console.log("🎧 Iniciando llamada...");
    await stopSpeak();

    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => setListening(true);
    ws.onclose = () => {
      setListening(false);
      wsRef.current = null;
    };

    ws.onmessage = async (event) => {
      const data = JSON.parse(event.data);
      if (data.transcript && data.isPartial) return;
      if (data.bedrockReplyPartial) {
  console.log("🧠 Respuesta parcial:", data.bedrockReplyPartial);

  // 🔇 Pausa solo el track del micrófono (sin cerrar conexión)
  const micStream = mediaRef.current?.stream;
  if (micStream) {
    micStream.getAudioTracks().forEach(track => track.enabled = false);
  }

  // 🗣️ Reproduce voz de Mozart
  await speak(data.bedrockReplyPartial);

  // 🎙️ Reactiva micrófono luego de hablar
  setTimeout(() => {
    if (micStream) {
      micStream.getAudioTracks().forEach(track => track.enabled = true);
    }
  }, 300);
}

    };

    // 🎙️ Iniciar micrófono continuo
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC({ sampleRate: 44100 });
    await ctx.audioWorklet.addModule(new URL("./pcm-worklet.js", import.meta.url));
    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, "pcm-processor", {
      numberOfInputs: 1,
      numberOfOutputs: 0,
    });

    node.port.onmessage = (e) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(e.data);
    };

    source.connect(node);
    mediaRef.current = { stream, node, ctx };
  };

  // --- Finaliza la llamada manualmente
  const stopRecording = async () => {
    console.log("🛑 Llamada finalizada por el usuario");
    if (mediaRef.current.stream)
      mediaRef.current.stream.getTracks().forEach((t) => t.stop());
    if (mediaRef.current.ctx)
      try {
        await mediaRef.current.ctx.close();
      } catch {}
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {}
      wsRef.current = null;
    }
    setListening(false);
  };

  useEffect(() => {
    const clean = () => {
      stopRecording();
      stopSpeak();
    };
    window.addEventListener("beforeunload", clean);
    return () => {
      window.removeEventListener("beforeunload", clean);
      clean();
    };
  }, []);

  // --- UI
  return (
    <div className={`fixed ${position === "bottom-left" ? "left-4 bottom-4" : "right-4 bottom-4"}`} style={{ zIndex }}>
      {!open ? (
        <button
          onClick={() => setOpen(true)}
          className="cursor-pointer flex items-center gap-3 bg-white/95 backdrop-blur rounded-full pl-3 pr-4 py-2 border border-slate-200 shadow hover:shadow-lg transition"
        >
          🎙️ {title}
        </button>
      ) : (
        <div className="w-[360px] h-[460px] bg-white rounded-2xl border border-slate-200 shadow-lg flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-white">
            <div>
              <div className="text-[12px] font-semibold text-slate-900 uppercase tracking-wide">
                {title}
              </div>
              <div className="text-[11px] text-slate-500">{subtitle}</div>
            </div>
            <button
              onClick={() => {
                stopRecording();
                stopSpeak();
                setOpen(false);
              }}
              className="text-slate-500 hover:text-slate-800 text-lg"
            >
              ✕
            </button>
          </div>

          <div className="flex-1 flex flex-col items-center justify-center bg-slate-50/70 gap-3">
            {speaking ? (
              <>
                <div className="w-20 h-20 rounded-full bg-emerald-100 ring-2 ring-emerald-400 flex items-center justify-center animate-pulse">
                  🔊
                </div>
                <p className="text-sm text-slate-700">Mozart está hablando…</p>
              </>
            ) : listening ? (
              <>
                <div className="w-20 h-20 rounded-full bg-blue-100 ring-2 ring-blue-400 flex items-center justify-center animate-pulse">
                  🎧
                </div>
                <p className="text-sm text-slate-700">Llamada activa — te escucho…</p>
              </>
            ) : (
              <>
                <div className="w-16 h-16 rounded-full border border-slate-300 bg-white grid place-items-center text-slate-500">
                  🎤
                </div>
                <p className="text-sm text-slate-600 text-center">{greeting}</p>
              </>
            )}
          </div>

          <div className="p-3 border-t border-slate-200 bg-white flex items-center justify-center">
            {!listening ? (
              <button
                onClick={startRecording}
                className="flex-1 px-5 py-3 rounded-full bg-gradient-to-b from-emerald-500 to-emerald-600 text-white font-semibold shadow hover:brightness-105"
              >
                Iniciar llamada
              </button>
            ) : (
              <button
                onClick={stopRecording}
                className="flex-1 px-5 py-3 rounded-full bg-gradient-to-b from-rose-500 to-rose-600 text-white font-semibold shadow hover:brightness-105"
              >
                Finalizar llamada
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}















