import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { HandLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import { API, BACKEND_URL } from '../config';

// =====================================
// PHILEON AR - CLEAN REBUILD
// =====================================

export default function TryOnWeb() {
  const { ringId } = useParams();
  const navigate = useNavigate();

  // ===== REFS =====
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const handLandmarkerRef = useRef(null);
  const ringImgRef = useRef(null);

  // ===== CAMERA STATE =====
  const [cameraStatus, setCameraStatus] = useState("idle"); // idle | starting | running | error
  const [cameraError, setCameraError] = useState("");

  // ===== RING STATE =====
  const [ring, setRing] = useState(null);
  const [ringReady, setRingReady] = useState(false);

  // ===== SETTINGS PANEL =====
  const [showSettings, setShowSettings] = useState(false);

  // ===== LOCALSTORAGE HELPERS =====
  const safeLSGet = (k, fallback) => {
    try { return localStorage.getItem(k) ?? fallback; } catch { return fallback; }
  };
  const safeLSSet = (k, v) => {
    try { localStorage.setItem(k, v); } catch {}
  };

  // ===== RING SIZING OPTIONS =====
  const HANDS = ["left", "right"];
  const FINGERS = ["thumb", "index", "middle", "ring", "pinky"];
  const SIZE_OPTIONS = [4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12, 12.5, 13, 13.5, 14];

  // ===== PREVIEW SETTINGS (in modal) =====
  const [hand, setHand] = useState(safeLSGet("phileon_hand", "right"));
  const [finger, setFinger] = useState(safeLSGet("phileon_finger", "ring"));
  const [ringSize, setRingSize] = useState(parseFloat(safeLSGet("phileon_ring_size_us", "10")));
  const [fineTunePct, setFineTunePct] = useState(parseFloat(safeLSGet("phileon_ring_finetune", "0")));

  // ===== APPLIED SETTINGS (used in AR) =====
  const [appliedHand, setAppliedHand] = useState(safeLSGet("phileon_hand", "right"));
  const [appliedFinger, setAppliedFinger] = useState(safeLSGet("phileon_finger", "ring"));
  const [appliedRingSize, setAppliedRingSize] = useState(parseFloat(safeLSGet("phileon_ring_size_us", "10")));
  const [appliedFineTunePct, setAppliedFineTunePct] = useState(parseFloat(safeLSGet("phileon_ring_finetune", "0")));

  // ===== SMOOTHING STATE =====
  const smoothRef = useRef({
    has: false,
    x: 0,
    y: 0,
    scale: 1,
    angle: 0,
    lastSeenTs: 0,
  });

  // =====================================
  // APPLY SETTINGS
  // =====================================
  const applySettings = () => {
    setAppliedHand(hand);
    setAppliedFinger(finger);
    setAppliedRingSize(ringSize);
    setAppliedFineTunePct(fineTunePct);

    safeLSSet("phileon_hand", hand);
    safeLSSet("phileon_finger", finger);
    safeLSSet("phileon_ring_size_us", String(ringSize));
    safeLSSet("phileon_ring_finetune", String(fineTunePct));

    setShowSettings(false);
  };

  // =====================================
  // WAIT FOR EVENT HELPER
  // =====================================
  const waitForEvent = (el, eventName, timeoutMs = 5000) => {
    return new Promise((resolve, reject) => {
      if (!el) return reject(new Error("Missing element"));
      
      let done = false;
      const cleanup = () => {
        el.removeEventListener(eventName, onOk);
        clearTimeout(tid);
      };

      const onOk = () => {
        if (done) return;
        done = true;
        cleanup();
        resolve(true);
      };

      const onTimeout = () => {
        if (done) return;
        done = true;
        cleanup();
        reject(new Error(`${eventName} timeout`));
      };

      el.addEventListener(eventName, onOk, { once: true });
      const tid = setTimeout(onTimeout, timeoutMs);
    });
  };

  // =====================================
  // STOP CAMERA
  // =====================================
  const stopCamera = () => {
    try {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    } catch (e) {
      console.warn("[CAMERA] stopCamera error:", e);
    }
  };

  // =====================================
  // START CAMERA
  // =====================================
  const startCamera = async () => {
    // Prevent double-start
    if (cameraStatus === "starting") return;

    setCameraError("");
    setCameraStatus("starting");

    // HARD TIMEOUT (8 seconds)
    const HARD_TIMEOUT_MS = 8000;
    const hardTimeout = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Camera start timeout (8s)")), HARD_TIMEOUT_MS)
    );

    try {
      // Ensure video element exists
      if (!videoRef.current) {
        await new Promise(r => setTimeout(r, 250));
        if (!videoRef.current) throw new Error("Video element not mounted");
      }

      // Stop previous stream
      stopCamera();

      // Request camera
      const constraints = {
        audio: false,
        video: {
          facingMode: "environment",
          width: { ideal: 1280 },
          height: { ideal: 720 }
        }
      };

      const startPromise = (async () => {
        console.log("[CAMERA] Requesting getUserMedia...");
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        streamRef.current = stream;

        const video = videoRef.current;
        video.setAttribute("playsinline", "true");
        video.muted = true;
        video.autoplay = true;
        video.srcObject = stream;

        // STEP 1: Wait for loadedmetadata
        console.log("[CAMERA] Waiting for loadedmetadata...");
        await waitForEvent(video, "loadedmetadata", 5000);

        // STEP 2: Call play()
        console.log("[CAMERA] Calling video.play()...");
        const playResult = video.play();
        if (playResult && typeof playResult.then === "function") {
          await playResult;
        }

        // STEP 3: Wait for playing event
        console.log("[CAMERA] Waiting for playing event...");
        await waitForEvent(video, "playing", 5000);

        console.log("[CAMERA] ✅ Camera ready:", video.videoWidth, "x", video.videoHeight);

        // Initialize MediaPipe if needed
        if (!handLandmarkerRef.current) {
          console.log("[CAMERA] Initializing MediaPipe...");
          await initMediaPipe();
          console.log("[CAMERA] ✅ MediaPipe ready");
        }

        // Start AR loop
        rafRef.current = requestAnimationFrame(loop);
        
        setCameraStatus("running");
        return true;
      })();

      await Promise.race([startPromise, hardTimeout]);

    } catch (e) {
      console.error("[CAMERA] startCamera failed:", e);

      // Cleanup
      stopCamera();

      // Set error state
      setCameraStatus("error");
      
      let errorMsg = "Camera failed to start. ";
      if (e.name === "NotAllowedError") {
        errorMsg += "Permission denied. Allow camera access in browser settings.";
      } else if (e.name === "NotFoundError") {
        errorMsg += "No camera found.";
      } else if (e.name === "NotReadableError") {
        errorMsg += "Camera is in use by another app.";
      } else if (e.message?.includes("timeout")) {
        errorMsg += "Camera took too long to respond.";
      } else {
        errorMsg += e.message || "Unknown error";
      }

      setCameraError(errorMsg);
    }
  };

  // =====================================
  // INIT MEDIAPIPE
  // =====================================
  async function initMediaPipe() {
    const vision = await FilesetResolver.forVisionTasks(
      "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32/wasm"
    );

    const handLandmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
        delegate: "GPU",
      },
      numHands: 2,
      runningMode: "VIDEO",
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });

    handLandmarkerRef.current = handLandmarker;
  }

  // =====================================
  // AR LOOP (PLACEHOLDER)
  // =====================================
  function loop() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const hl = handLandmarkerRef.current;

    if (!video || !canvas || !hl) {
      rafRef.current = requestAnimationFrame(loop);
      return;
    }

    const ctx = canvas.getContext("2d");

    // Fullscreen canvas sizing
    const cw = window.innerWidth;
    const ch = window.innerHeight;
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    // Clear and draw video
    ctx.clearRect(0, 0, cw, ch);
    ctx.save();
    ctx.scale(-1, 1);
    ctx.drawImage(video, -cw, 0, cw, ch);
    ctx.restore();

    // TODO: Add hand detection and ring rendering here
    
    rafRef.current = requestAnimationFrame(loop);
  }

  // =====================================
  // LOAD RING
  // =====================================
  useEffect(() => {
    let cancelled = false;
    let forceEnableTimeout;

    // Force enable after 5 seconds
    forceEnableTimeout = setTimeout(() => {
      if (!cancelled) {
        console.warn("[RING] Timeout, force enabling");
        setRingReady(true);
      }
    }, 5000);

    async function loadRing() {
      try {
        console.log("[RING] Loading ring:", ringId);
        const res = await fetch(`${API}/rings/${ringId}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        
        const data = await res.json();
        console.log("[RING] Ring data:", data);
        setRing(data);

        // Initialize AR defaults from ring record OR localStorage OR hard defaults
        const initHand = data.default_hand || safeLSGet("phileon_hand", "right");
        const initFinger = data.default_finger || safeLSGet("phileon_finger", "ring");
        const initSize = data.default_ring_size_us || parseFloat(safeLSGet("phileon_ring_size_us", "10"));
        const initFine = data.default_finetune_pct || parseFloat(safeLSGet("phileon_ring_finetune", "0"));

        console.log("[RING] Initializing AR defaults:", {
          hand: initHand,
          finger: initFinger,
          size: initSize,
          fine: initFine
        });

        // Set both preview and applied states
        setHand(initHand);
        setFinger(initFinger);
        setRingSize(initSize);
        setFineTunePct(initFine);

        setAppliedHand(initHand);
        setAppliedFinger(initFinger);
        setAppliedRingSize(initSize);
        setAppliedFineTunePct(initFine);

        // Load ring image
        if (data.images && data.images.length > 0) {
          const imgUrl = data.images[0].ar_png_url;
          const fullUrl = imgUrl.startsWith("http") ? imgUrl : `${BACKEND_URL}${imgUrl}`;
          const cacheBust = `${fullUrl}?t=${Date.now()}`;

          const img = new Image();
          img.onload = () => {
            if (cancelled) return;
            ringImgRef.current = img;
            setRingReady(true);
            console.log("[RING] ✅ Image loaded");
          };
          img.onerror = () => {
            console.error("[RING] Image load failed");
            setRingReady(true); // Enable anyway
          };
          img.src = cacheBust;
        } else {
          setRingReady(true);
        }

      } catch (e) {
        console.error("[RING] Load failed:", e);
        setRingReady(true); // Enable anyway
      }
    }

    if (ringId) {
      loadRing();
    }

    return () => {
      cancelled = true;
      clearTimeout(forceEnableTimeout);
    };
  }, [ringId]);

  // =====================================
  // CLEANUP ON UNMOUNT
  // =====================================
  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  // =====================================
  // RENDER
  // =====================================
  return (
    <div className="fixed inset-0 bg-black overflow-hidden">
      
      {/* ===== CAMERA VIEW (RUNNING) ===== */}
      {cameraStatus === "running" && (
        <>
          {/* VIDEO - FULLSCREEN */}
          <video
            ref={videoRef}
            className="fixed inset-0 w-full h-full"
            style={{ objectFit: "cover" }}
            playsInline
            muted
            autoPlay
          />

          {/* CANVAS OVERLAY - FULLSCREEN */}
          <div className="fixed inset-0 pointer-events-none">
            <canvas
              ref={canvasRef}
              className="w-full h-full"
              style={{ display: "block", width: "100%", height: "100%" }}
            />
          </div>

          {/* TOP CONTROLS */}
          <div className="fixed top-4 left-4 right-4 flex items-center justify-between z-50" style={{ pointerEvents: "auto" }}>
            <button
              type="button"
              className="rounded-full px-5 py-3 bg-black/60 backdrop-blur border border-[#b08d3a]/40 text-[#b08d3a] font-semibold"
              onClick={() => navigate(`/rings/${ringId}`)}
            >
              ← Back
            </button>

            <button
              type="button"
              className="h-12 w-12 rounded-full bg-black/60 backdrop-blur border border-[#b08d3a]/40 text-[#b08d3a] flex items-center justify-center text-xl"
              onClick={() => setShowSettings(true)}
              aria-label="Settings"
            >
              ⚙️
            </button>
          </div>
        </>
      )}

      {/* ===== START CAMERA SCREEN ===== */}
      {cameraStatus !== "running" && (
        <div className="fixed inset-0 flex items-center justify-center z-40 p-4">
          <div className="w-full max-w-md rounded-3xl bg-black/80 backdrop-blur border border-[#b08d3a]/30 p-6">
            <div className="text-white text-3xl font-semibold mb-2">AR Ring Try-On</div>
            <div className="text-white/60 mb-6 text-sm">
              Experience how the ring sits on your hand — in real scale, real time.
            </div>

            {/* ERROR MESSAGE */}
            {cameraStatus === "error" && (
              <div className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-red-200 text-sm">
                <div className="font-semibold">Camera Access Issue</div>
                <div className="opacity-90 whitespace-pre-wrap">{cameraError}</div>
              </div>
            )}

            {/* START BUTTON */}
            <button
              type="button"
              onClick={startCamera}
              className="w-full rounded-full py-4 font-semibold border border-[#b08d3a]/40 bg-[#b08d3a] text-black disabled:opacity-60 transition-all"
              disabled={!ringReady || cameraStatus === "starting"}
            >
              {cameraStatus === "starting" ? "Starting Camera..." : 
               ringReady ? "Start Camera" : "Loading Ring..."}
            </button>

            {/* TIP */}
            <div className="mt-4 text-xs text-white/40">
              Tip: If this hangs, check camera permissions in browser settings.
            </div>
          </div>
        </div>
      )}

      {/* ===== SETTINGS MODAL ===== */}
      {showSettings && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setShowSettings(false)}
          />
          <div className="relative w-full max-w-md rounded-3xl border border-[#b08d3a]/30 bg-black/90 backdrop-blur p-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <div className="text-white text-xl font-semibold">Ring Settings</div>
              <button
                type="button"
                className="text-white/70 hover:text-white text-2xl"
                onClick={() => setShowSettings(false)}
              >
                ✕
              </button>
            </div>

            {/* HAND */}
            <div className="mb-4">
              <div className="text-sm text-white/70 mb-2">Hand</div>
              <div className="grid grid-cols-2 gap-2">
                {HANDS.map(h => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setHand(h)}
                    className={`rounded-xl px-4 py-3 font-medium transition ${
                      hand === h ? "bg-[#b08d3a] text-black" : "bg-white/5 text-white hover:bg-white/10"
                    }`}
                  >
                    {h === "left" ? "👈 Left" : "Right 👉"}
                  </button>
                ))}
              </div>
            </div>

            {/* FINGER */}
            <div className="mb-4">
              <div className="text-sm text-white/70 mb-2">Finger</div>
              <div className="grid grid-cols-3 gap-2">
                {FINGERS.map(f => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFinger(f)}
                    className={`rounded-xl px-3 py-2 text-sm font-medium capitalize transition ${
                      finger === f ? "bg-[#b08d3a] text-black" : "bg-white/5 text-white hover:bg-white/10"
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            {/* RING SIZE */}
            <div className="mb-4">
              <div className="text-sm text-white/70 mb-2">US Ring Size</div>
              <select
                value={ringSize}
                onChange={(e) => setRingSize(parseFloat(e.target.value))}
                className="w-full rounded-xl bg-white/5 text-white px-4 py-3 border border-white/10"
                style={{ colorScheme: "dark" }}
              >
                {SIZE_OPTIONS.map(s => (
                  <option key={s} value={s} className="bg-black">
                    US {s}
                  </option>
                ))}
              </select>
            </div>

            {/* FINE TUNE */}
            <div className="mb-5">
              <div className="text-sm text-white/70 mb-2">
                Fine-tune fit: <span className="text-white">{fineTunePct}%</span>
              </div>
              <input
                type="range"
                min={-20}
                max={20}
                step={1}
                value={fineTunePct}
                onChange={(e) => setFineTunePct(parseFloat(e.target.value))}
                className="w-full"
                style={{ touchAction: "none" }}
              />
              <div className="flex justify-between text-xs text-white/40 mt-1">
                <span>Tighter</span>
                <span>Looser</span>
              </div>
            </div>

            {/* BUTTONS */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className="rounded-xl py-3 bg-white/5 text-white hover:bg-white/10 font-medium"
                onClick={() => setShowSettings(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="rounded-xl py-3 bg-[#b08d3a] text-black font-semibold"
                onClick={applySettings}
              >
                Apply
              </button>
            </div>

            {/* CURRENT APPLIED */}
            <div className="mt-3 text-xs text-white/40 text-center">
              Current: {appliedHand} {appliedFinger} • US {appliedRingSize} • {appliedFineTunePct}%
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
