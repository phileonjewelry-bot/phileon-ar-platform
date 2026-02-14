import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { HandLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import { API, BACKEND_URL } from '../config';
import { SessionContext } from '../App';
import { Camera } from 'lucide-react';

// LUXURY MODE: Disable debug panels in production
const LUXURY_MODE = true;

// Ring size calibration constants
const RING_SIZE_TO_DIAMETER_MM = {
  4: 14.9, 4.5: 15.3, 5: 15.7, 5.5: 16.1, 6: 16.5, 6.5: 16.9,
  7: 17.3, 7.5: 17.7, 8: 18.1, 8.5: 18.5, 9: 18.9, 9.5: 19.4,
  10: 19.8, 10.5: 20.2, 11: 20.6, 11.5: 21.0, 12: 21.4,
  12.5: 21.8, 13: 22.2, 13.5: 22.6, 14: 23.0
};

const DEFAULT_RING_SIZE_US = 7;
const DEFAULT_FIT_TUNE = 1.0;

// Clamp ring size to valid range
function clampSize(size) {
  const s = Number(size);
  if (!s || s < 4) return 7;
  if (s > 14) return 14;
  return s;
}

function safeNum(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function getSavedRingSize() {
  try {
    const saved = safeNum(localStorage.getItem("phileon_ring_size_us"), DEFAULT_RING_SIZE_US);
    return clampSize(saved);
  } catch {
    return DEFAULT_RING_SIZE_US;
  }
}

function getSavedFitTune() {
  try {
    return safeNum(localStorage.getItem("phileon_fit_tune"), DEFAULT_FIT_TUNE);
  } catch {
    return DEFAULT_FIT_TUNE;
  }
}

// ===============================
// PHILEON LUXURY PHASE 2: WRAP RING
// ===============================

function lerp(a, b, t) { 
  return a + (b - a) * t; 
}

function clamp(n, min, max) { 
  return Math.max(min, Math.min(max, n)); 
}

function getFingerAxis(landmarks, mcpIndex) {
  const mcp = landmarks[mcpIndex];
  const pip = landmarks[mcpIndex + 1];
  const dx = pip.x - mcp.x;
  const dy = pip.y - mcp.y;
  const angle = Math.atan2(dy, dx);
  return { mcp, pip, angle };
}

// Approximate "finger band" mask (where finger would occlude the back arc)
// This is not perfect segmentation, but it looks premium when tuned.
function drawFingerBandMask(ctx, cx, cy, angle, bandW, bandH) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  // Rounded rect
  const x = -bandW / 2;
  const y = -bandH / 2;
  const r = Math.min(18, bandH * 0.45);

  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + bandW - r, y);
  ctx.quadraticCurveTo(x + bandW, y, x + bandW, y + r);
  ctx.lineTo(x + bandW, y + bandH - r);
  ctx.quadraticCurveTo(x + bandW, y + bandH, x + bandW - r, y + bandH);
  ctx.lineTo(x + r, y + bandH);
  ctx.quadraticCurveTo(x, y + bandH, x, y + bandH - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

// Metallic stroke (Cartier-ish gold feel)
function strokeLuxuryMetal(ctx, rx, ry) {
  const grad = ctx.createLinearGradient(-rx, -ry, rx, ry);
  grad.addColorStop(0.00, "rgba(255, 238, 186, 0.95)");
  grad.addColorStop(0.20, "rgba(201, 162, 39, 0.95)");
  grad.addColorStop(0.55, "rgba(120, 86, 18, 0.95)");
  grad.addColorStop(0.75, "rgba(255, 216, 115, 0.95)");
  grad.addColorStop(1.00, "rgba(201, 162, 39, 0.95)");

  ctx.strokeStyle = grad;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke();
}

function drawLuxuryRingWrap({
  ctx,
  cx, cy,
  angle,
  diameterPx,
  tilt = 0.55,          // perspective squash
  thicknessPx = 12,      // ring thickness
  shadowStrength = 0.22, // 0..1
}) {
  const rx = diameterPx * 0.50;
  const ry = rx * tilt;

  // Offscreen for back arc so we can mask it cleanly
  const off = document.createElement("canvas");
  off.width = ctx.canvas.width;
  off.height = ctx.canvas.height;
  const octx = off.getContext("2d");

  // ---- BACK ARC (masked behind finger band)
  octx.save();
  octx.translate(cx, cy);
  octx.rotate(angle);

  octx.lineWidth = thicknessPx;

  // Back half arc (PI → 0)
  octx.beginPath();
  octx.ellipse(0, 0, rx, ry, 0, Math.PI, 0, true);
  strokeLuxuryMetal(octx, rx, ry);

  // Add subtle back highlight
  octx.globalAlpha = 0.35;
  octx.lineWidth = Math.max(2, thicknessPx * 0.22);
  octx.strokeStyle = "rgba(255,255,255,0.55)";
  octx.beginPath();
  octx.ellipse(0, -thicknessPx * 0.10, rx * 0.98, ry * 0.98, 0, Math.PI, 0, true);
  octx.stroke();
  octx.globalAlpha = 1;
  octx.restore();

  // Mask out where the finger sits (so back arc looks wrapped behind)
  octx.save();
  octx.globalCompositeOperation = "destination-out";
  octx.fillStyle = "rgba(0,0,0,1)";
  // Band dims tuned for realism: wider than thickness, not too tall
  const bandW = rx * 1.55;
  const bandH = thicknessPx * 1.55;
  drawFingerBandMask(octx, cx, cy, angle, bandW, bandH);
  octx.restore();

  // Draw masked back arc onto main
  ctx.drawImage(off, 0, 0);

  // ---- SHADOW (sells realism)
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.globalAlpha = shadowStrength;
  ctx.fillStyle = "rgba(0,0,0,0.75)";
  ctx.beginPath();
  ctx.ellipse(thicknessPx * 0.12, thicknessPx * 0.18, rx * 0.92, ry * 0.72, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.restore();

  // ---- FRONT ARC (always on top)
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  ctx.lineWidth = thicknessPx;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI, false);
  strokeLuxuryMetal(ctx, rx, ry);

  // Front specular highlight (Cartier-level feel)
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = Math.max(2, thicknessPx * 0.20);
  ctx.strokeStyle = "rgba(255,255,255,0.70)";
  ctx.beginPath();
  ctx.ellipse(0, -thicknessPx * 0.18, rx * 0.96, ry * 0.96, 0, 0, Math.PI, false);
  ctx.stroke();

  ctx.globalAlpha = 1;
  ctx.restore();
}

export default function TryOnWeb() {
  // Get ring context from multiple sources (priority: URL params > sessionStorage > route param)
  const { ringId: urlRingId } = useParams();
  const navigate = useNavigate();
  const { setSessionId } = React.useContext(SessionContext);

  // Helper to get URL query params
  const getQueryParam = (name) => {
    try {
      const u = new URL(window.location.href);
      return u.searchParams.get(name) || "";
    } catch {
      return "";
    }
  };

  // Determine final ring ID and image URL
  const qpRingId = getQueryParam("ringId");
  const qpRingImageUrl = getQueryParam("ringImageUrl");
  const ssRingId = typeof window !== 'undefined' ? sessionStorage.getItem("phileon_tryon_ringId") || "" : "";
  const ssRingImageUrl = typeof window !== 'undefined' ? sessionStorage.getItem("phileon_tryon_ringImageUrl") || "" : "";

  const ringId = qpRingId || ssRingId || urlRingId;
  const ringImageUrl = qpRingImageUrl || ssRingImageUrl;

  console.log("[TRY-ON] Context:", { ringId, ringImageUrl, urlRingId, qpRingId, ssRingId });

  // Sync to sessionStorage
  React.useEffect(() => {
    if (ringId) sessionStorage.setItem("phileon_tryon_ringId", ringId);
    if (ringImageUrl) sessionStorage.setItem("phileon_tryon_ringImageUrl", ringImageUrl);
  }, [ringId, ringImageUrl]);

  // ===== Camera / lifecycle refs =====
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const captureCanvasRef = useRef(null); // Hidden canvas for final composite
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const handLandmarkerRef = useRef(null);
  const ringImgRef = useRef(null);
  const captureTimeoutRef = useRef(null);

  // ===== UI states =====
  const [ring, setRing] = useState(null);
  const [cameraStatus, setCameraStatus] = useState("idle"); // "idle" | "starting" | "running" | "error"
  const [cameraError, setCameraError] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [ringReady, setRingReady] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [toast, setToast] = useState("");
  const [facingMode, setFacingMode] = useState("environment");

  // ===== LocalStorage helpers =====
  const safeLSGet = (k, fallback) => {
    try { return localStorage.getItem(k) ?? fallback; } catch { return fallback; }
  };
  const safeLSSet = (k, v) => {
    try { localStorage.setItem(k, v); } catch {}
  };

  // ===== Ring sizing defaults =====
  const HANDS = ["left", "right"];
  const FINGERS = ["thumb", "index", "middle", "ring", "pinky"];
  const SIZE_OPTIONS = [
    4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12, 12.5, 13, 13.5, 14
  ];

  // ===== Preview + Applied (Settings modal) =====
  const [hand, setHand] = useState(safeLSGet("phileon_hand", "right"));
  const [finger, setFinger] = useState(safeLSGet("phileon_finger", "ring"));
  const [ringSize, setRingSize] = useState(parseFloat(safeLSGet("phileon_ring_size_us", "10")));
  const [fineTunePct, setFineTunePct] = useState(parseFloat(safeLSGet("phileon_ring_finetune", "0")));

  const [appliedHand, setAppliedHand] = useState(safeLSGet("phileon_hand", "right"));
  const [appliedFinger, setAppliedFinger] = useState(safeLSGet("phileon_finger", "ring"));
  const [appliedRingSize, setAppliedRingSize] = useState(parseFloat(safeLSGet("phileon_ring_size_us", "10")));
  const [appliedFineTunePct, setAppliedFineTunePct] = useState(parseFloat(safeLSGet("phileon_ring_finetune", "0")));

  // Stabilization state - PRODUCTION QUALITY TRACKING
  const smoothRef = useRef({
    has: false,
    x: 0,
    y: 0,
    scale: 1,
    angle: 0,
    lastSeenTs: 0,
  });

  // Production-grade parameters - PHILEON LUXURY STANDARDS
  const SMOOTHING = 0.8;        // Higher = smoother (0.8 = very stable, minimal jitter)
  const HOLD_MS = 350;          // Hold last position briefly when hand disappears
  const SCALE_MULTIPLIER = 1.4; // Ring size relative to finger length (REALISTIC SIZE: 1.2-1.6 range)
  const TIP_OFFSET = 0.35;      // Position offset toward fingertip for better centering

  const isFrontCamera = useMemo(() => facingMode === "user", [facingMode]);

  // Check environment on mount
  useEffect(() => {
    console.log("🔍 AR Try-On Environment Check:");
    console.log("- User Agent:", navigator.userAgent);
    console.log("- Is HTTPS:", window.location.protocol === 'https:');
    console.log("- In iframe:", window.self !== window.top);
    console.log("- MediaDevices API:", !!navigator.mediaDevices);
    console.log("- getUserMedia:", !!navigator.mediaDevices?.getUserMedia);
    
    // Warn if in problematic environment
    if (window.self !== window.top) {
      console.warn("⚠️ Running inside iframe - camera access may be restricted!");
      console.log("📍 For best results, open this URL in a new tab:", window.location.href);
    }
    
    if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost') {
      console.warn("⚠️ Not using HTTPS - camera access will be blocked!");
    }
  }, []);

  // Fetch ring + load ring image with cache-bust
  useEffect(() => {
    let cancelled = false;
    let forceEnableTimeout;
    
    // Safety timeout: force enable after 5 seconds even if image fails
    forceEnableTimeout = setTimeout(() => {
      if (!cancelled) {
        console.warn("[RING] Timeout reached, force enabling button");
        setRingReady(true);
        if (!ringImgRef.current) {
          // Create a small placeholder if no image loaded
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 100;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#C8A64B';
          ctx.fillRect(0, 0, 100, 100);
          const placeholderImg = new Image();
          placeholderImg.src = canvas.toDataURL();
          ringImgRef.current = placeholderImg;
        }
      }
    }, 5000);
    
    async function loadRing() {
      try {
        console.log("[RING] Loading ring:", ringId);
        
        // If we have ringImageUrl directly from params, use it
        if (ringImageUrl) {
          console.log("[RING] Using provided ringImageUrl:", ringImageUrl);
          setRing({ _id: ringId, ringImageUrl });
          
          // Load the image
          const img = new Image();
          // Don't use crossOrigin for same-origin images
          // img.crossOrigin = "anonymous";
          img.onload = () => {
            if (cancelled) return;
            ringImgRef.current = img;
            setRingReady(true);
            console.log("[RING] Image loaded successfully");
          };
          img.onerror = (e) => {
            console.error("[RING] Image load failed, trying fallback:", e);
            // Try fallback image
            const fallbackImg = new Image();
            fallbackImg.onload = () => {
              if (cancelled) return;
              ringImgRef.current = fallbackImg;
              setRingReady(true);
              console.log("[RING] Fallback image loaded");
            };
            fallbackImg.onerror = () => {
              console.error("[RING] Fallback image also failed");
              setMsg("Ring image failed to load. Please try again.");
              // Force enable anyway
              setRingReady(true);
            };
            fallbackImg.src = "/luxury/fallback-ring.png";
          };
          img.src = ringImageUrl;
          return;
        }

        // Fallback: fetch ring from API
        const res = await fetch(`${API}/rings/${ringId}`);
        if (!res.ok) throw new Error(`Failed to load ring (${res.status})`);
        const data = await res.json();
        if (cancelled) return;

        setRing(data);

        // IMPORTANT: Prefer processed PNGs with cache-bust
        const pngUrl = 
          data.images?.[0]?.ar_png_url ||
          data.tryon_png_url ||
          data.transparent_png_url ||
          data.processed_image_url ||
          data.images?.[0]?.original_url ||
          data.image_url;

        if (!pngUrl) {
          throw new Error("No ring image available");
        }

        const fullUrl = pngUrl.startsWith('http') ? pngUrl : `${BACKEND_URL}${pngUrl}`;
        const imageUrlWithCacheBust = `${fullUrl}${fullUrl.includes('?') ? '&' : '?'}t=${Date.now()}`;

        console.log("[RING] Loading image from API:", imageUrlWithCacheBust);

        const img = new Image();
        // Don't use crossOrigin for same-origin images
        // img.crossOrigin = "anonymous";
        img.onload = () => {
          if (cancelled) return;
          ringImgRef.current = img;
          setRingReady(true);
          console.log("[RING] Image loaded successfully from API");
        };
        img.onerror = (e) => {
          console.error("[RING] Image load failed from API, trying fallback:", e);
          // Try fallback image
          const fallbackImg = new Image();
          fallbackImg.onload = () => {
            if (cancelled) return;
            ringImgRef.current = fallbackImg;
            setRingReady(true);
            console.log("[RING] Fallback image loaded");
          };
          fallbackImg.onerror = () => {
            console.error("[RING] Fallback image also failed");
            setMsg("Ring image failed to load. Please try again.");
            // Force enable anyway with dummy image
            setRingReady(true);
          };
          fallbackImg.src = "/luxury/fallback-ring.png";
        };
        img.src = imageUrlWithCacheBust;
      } catch (e) {
        console.error("[RING] Load error:", e);
        if (!cancelled) {
          setMsg(e.message || "Failed to load ring");
        }
      }
    }

    if (ringId) {
      setRingReady(false);
      loadRing();
    }

    return () => {
      cancelled = true;
      clearTimeout(forceEnableTimeout);
    };
  }, [ringId, ringImageUrl]);

  // Cleanup camera stream on unmount
  useEffect(() => {
    return () => {
      // Clean up camera stream
      if (streamRef.current) {
        console.log("[CLEANUP] Stopping camera stream on unmount");
        streamRef.current.getTracks().forEach(t => t.stop());
        streamRef.current = null;
      }

      // Clear video element
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }

      // Stop animation loop
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  // Toast helper for tap feedback
  function safeToast(msg) {
    console.log("[CAPTURE]", msg);
    setToast(msg);
    window.clearTimeout(captureTimeoutRef.current);
    captureTimeoutRef.current = window.setTimeout(() => setToast(""), 1800);
  }

  // Canvas setup with DPR
  function ensureCanvas(canvas, w, h) {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  async function startCamera() {
    try {
      setCameraError("");
      setIsStartingCamera(true);

      // HARD GUARD: video element must exist
      const video = videoRef.current;
      if (!video) {
        console.warn("[CAM] videoRef not ready, retrying...");
        setTimeout(() => startCamera(), 250);
        return;
      }

      // Stop any previous stream cleanly
      if (streamRef.current) {
        console.log("[CAM] Stopping previous stream...");
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }

      // Make sure video is configured for mobile
      video.setAttribute("playsinline", "true");
      video.muted = true;
      video.autoplay = true;

      // Request camera
      const constraints = {
        audio: false,
        video: {
          facingMode: facingMode,
          width: { ideal: 1280 },
          height: { ideal: 720 }
        }
      };

      console.log("[CAM] Requesting getUserMedia...");
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;

      video.srcObject = stream;

      // IMPORTANT: explicitly call play() (Android/iOS reliability)
      const playPromise = video.play?.();
      if (playPromise?.catch) {
        await playPromise.catch((e) => console.warn("[CAM] video.play() blocked:", e));
      }

      // Wait for metadata with a timeout (prevents infinite "stuck")
      const waitForMetadata = new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error("Video metadata timeout")), 3500);

        const done = () => {
          clearTimeout(t);
          resolve(true);
        };

        // If already ready
        if (video.readyState >= 1 && video.videoWidth > 0) return done();

        video.onloadedmetadata = () => done();
      });

      await waitForMetadata;

      console.log("[CAM] Ready:", video.videoWidth, "x", video.videoHeight);

      // Initialize MediaPipe (after video is ready)
      if (!handLandmarkerRef.current) {
        setMsg("Initializing hand tracking...");
        await initMediaPipe();
        console.log("✅ MediaPipe initialized");
      }

      // Mark camera as active
      setStatus("running");
      setIsStartingCamera(false);
      setCameraError("");

      // Start tracking loop
      rafRef.current = requestAnimationFrame(loop);
      console.log("✅ AR tracking started");

    } catch (e) {
      console.error("[CAM] startCamera failed:", e);

      // Cleanup on failure
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (videoRef.current) videoRef.current.srcObject = null;

      setIsStartingCamera(false);
      
      // Provide detailed error messages
      let errorMsg = "Camera access failed. ";
      
      if (e.name === "NotAllowedError") {
        errorMsg += "Camera permission denied. Please allow camera access in your browser settings.";
      } else if (e.name === "NotFoundError") {
        errorMsg += "No camera found on this device.";
      } else if (e.name === "NotReadableError") {
        errorMsg += "Camera is already in use by another application.";
      } else if (e.name === "OverconstrainedError") {
        errorMsg += "Camera does not support the requested settings.";
      } else if (e.name === "SecurityError") {
        errorMsg += "Camera blocked by browser security. This app must run in a secure context (HTTPS).";
      } else if (e.message?.includes("timeout")) {
        errorMsg += "Camera took too long to respond. Please try again.";
      } else {
        errorMsg += e.message || "Unknown error";
      }

      // Add iframe detection warning
      if (window.self !== window.top) {
        errorMsg += "\n\n⚠️ IFRAME DETECTED: Camera access may be blocked by the preview environment.";
      }

      setCameraError(errorMsg);
      setMsg(errorMsg);
      setStatus("error");
    }
  }

  async function initMediaPipe() {
    try {
      const vision = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32/wasm"
      );

      const hl = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
          delegate: "GPU",
        },
        runningMode: "VIDEO",
        numHands: 1,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });

      handLandmarkerRef.current = hl;
    } catch (e) {
      throw new Error("Failed to initialize hand tracking");
    }
  }

  function stopCamera() {
    // Stop animation loop
    cancelAnimationFrame(rafRef.current);
    rafRef.current = null;

    // Stop camera stream using streamRef
    if (streamRef.current) {
      console.log("[CAMERA] Stopping stream...");
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }

    // Clear video element
    const video = videoRef.current;
    if (video) {
      video.srcObject = null;
    }

    setStatus("idle");
  }

  function switchCamera() {
    // Flip mode and restart camera
    const next = facingMode === "environment" ? "user" : "environment";
    setFacingMode(next);
    stopCamera();
    // small delay avoids Android camera race
    setTimeout(() => startCamera(), 250);
  }

  function drawVideo(ctx, video, cw, ch) {
    // Fullscreen cover
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return;

    const scale = Math.max(cw / vw, ch / vh);
    const dw = vw * scale;
    const dh = vh * scale;
    const dx = (cw - dw) / 2;
    const dy = (ch - dh) / 2;

    // Mirror ONLY for front camera
    ctx.save();
    if (isFrontCamera) {
      ctx.translate(cw, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, dx, dy, dw, dh);
    } else {
      ctx.drawImage(video, dx, dy, dw, dh);
    }
    ctx.restore();
  }

  function landmarkToCanvas(landmark, cw, ch) {
    // Convert normalized landmark (0..1) to canvas pixels.
    // If we mirrored video (front camera), mirror x too so overlay matches.
    const x = landmark.x * cw;
    const y = landmark.y * ch;
    if (isFrontCamera) return { x: cw - x, y };
    return { x, y };
  }

  function loop() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const hl = handLandmarkerRef.current;
    const ringImg = ringImgRef.current;

    if (!video || !canvas || !hl || !ringImg || !ringReady) {
      rafRef.current = requestAnimationFrame(loop);
      return;
    }

    const ctx = canvas.getContext("2d", { alpha: true });

    // Use window dimensions for TRUE fullscreen
    const cw = window.innerWidth;
    const ch = window.innerHeight;
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
      if (!LUXURY_MODE) {
        console.log("[CANVAS] Resized to:", cw, "x", ch);
      }
    }

    // Clear + draw camera
    ctx.clearRect(0, 0, cw, ch);
    drawVideo(ctx, video, cw, ch);

    const now = performance.now();
    let hasPose = false;

    try {
      const res = hl.detectForVideo(video, now);

      const landmarks = res?.landmarks?.[0];
      if (landmarks && landmarks.length >= 21) {
        // PRODUCTION TRACKING: Lock to ring finger ONLY (landmarks 13 and 14)
        // Landmark 13: Base of ring finger (MCP joint)
        // Landmark 14: Middle of ring finger (PIP joint)
        const base = landmarks[13];  // Base
        const mid = landmarks[14];   // Middle

        // Convert to canvas coordinates
        const baseCanvas = landmarkToCanvas(base, cw, ch);
        const midCanvas = landmarkToCanvas(mid, cw, ch);

        // 1. POSITION: Shift toward fingertip for better ring centering
        const rawX = baseCanvas.x + (midCanvas.x - baseCanvas.x) * TIP_OFFSET;
        const rawY = baseCanvas.y + (midCanvas.y - baseCanvas.y) * TIP_OFFSET;

        // 2. SCALE: Based on finger length with realistic multiplier
        const dx = midCanvas.x - baseCanvas.x;
        const dy = midCanvas.y - baseCanvas.y;
        const fingerLength = Math.sqrt(dx * dx + dy * dy);
        const rawScale = fingerLength * SCALE_MULTIPLIER;  // 1.4x = realistic jewelry size

        // 3. ROTATION: Angle from finger direction (base → middle)
        let rawAngle = Math.atan2(dy, dx);
        
        // Rotate ring to sit perpendicular to finger axis
        rawAngle += Math.PI / 2;

        // Mirror adjustment for front camera
        if (isFrontCamera) {
          rawAngle = -rawAngle;
        }

        // 4. SMOOTHING: Exponential moving average for stability
        const st = smoothRef.current;

        if (!st.has) {
          // First frame: initialize
          st.has = true;
          st.x = rawX;
          st.y = rawY;
          st.scale = rawScale;
          st.angle = rawAngle;
        } else {
          // Subsequent frames: apply exponential smoothing (0.75)
          st.x = st.x * SMOOTHING + rawX * (1 - SMOOTHING);
          st.y = st.y * SMOOTHING + rawY * (1 - SMOOTHING);
          st.scale = st.scale * SMOOTHING + rawScale * (1 - SMOOTHING);
          
          // Smooth angle with wrap-around handling
          let angleDiff = rawAngle - st.angle;
          while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
          while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
          st.angle = st.angle + angleDiff * (1 - SMOOTHING);
        }

        st.lastSeenTs = now;
        hasPose = true;

        // 5. RENDER: Draw ring with smoothed values
        const w = st.scale;
        const h = st.scale;

        // DEBUG: Draw gold dot at ring center for visibility check (only in dev mode)
        if (!LUXURY_MODE) {
          ctx.fillStyle = "#FFD700";
          ctx.beginPath();
          ctx.arc(st.x, st.y, 8, 0, Math.PI * 2);
          ctx.fill();
          console.log("[DRAW] Ring at:", st.x.toFixed(1), st.y.toFixed(1), "scale:", st.scale.toFixed(1), "angle:", st.angle.toFixed(2));
        }

        // LUXURY PHASE 2: 3D wrapped ring effect with Z-depth awareness
        
        // Calculate Z-depth tilt (finger pointing toward/away from camera)
        const mcp = landmarks[13];
        const pip = landmarks[14];
        const dz = Math.abs(pip.z - mcp.z); // Z-difference for depth cue
        
        // Dynamic tilt based on finger angle in 3D space
        // More Z-difference = more side-on view (less tilt)
        // Less Z-difference = more top-down view (more tilt)
        const dynamicTilt = clamp(0.50 + (dz * 0.55), 0.48, 0.72);
        
        // Diameter with realistic bounds
        const diameterPx = clamp(w * 1.0, 48, 220);
        
        // Thickness scales subtly with ring size (more realistic)
        const thicknessPx = clamp(diameterPx * 0.10, 10, 18);

        drawLuxuryRingWrap({
          ctx,
          cx: st.x,
          cy: st.y,
          angle: st.angle,  // Already perpendicular from tracking
          diameterPx,
          tilt: dynamicTilt,
          thicknessPx,
          shadowStrength: 0.18
        });
      }
    } catch (e) {
      // Ignore frame processing errors
      console.warn("Frame processing error (non-critical):", e.message);
    }

    // HOLD LAST POSE: If hand disappears briefly, keep showing ring (reduces flicker)
    if (!hasPose) {
      const st = smoothRef.current;
      if (st.has && now - st.lastSeenTs < HOLD_MS) {
        const w = st.scale;
        
        // Use default tilt for hold mode (no Z-depth available)
        const diameterPx = clamp(w * 1.0, 48, 220);
        const thicknessPx = clamp(diameterPx * 0.10, 10, 18);
        
        // LUXURY PHASE 2: 3D wrapped ring effect (hold mode)
        drawLuxuryRingWrap({
          ctx,
          cx: st.x,
          cy: st.y,
          angle: st.angle,
          diameterPx,
          tilt: 0.55,  // Default tilt when hand not detected
          thicknessPx,
          shadowStrength: 0.18
        });
      }
    }

    rafRef.current = requestAnimationFrame(loop);
  }

  // Helper: Convert canvas to JPEG blob
  async function canvasToJpegBlob(canvas, quality = 0.82) {
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  }

  // TAP-PROOF CAPTURE HANDLER (Android Chrome safe)
  const handleCapture = async (e) => {
    try {
      e?.preventDefault?.();
      e?.stopPropagation?.();
    } catch {}

    // PROVE tap is firing
    safeToast("Tapped ✅");

    if (isCapturing) {
      safeToast("Busy…");
      return;
    }

    setIsCapturing(true);

    // Fail-safe: never get stuck
    const failSafe = window.setTimeout(() => {
      safeToast("Resetting capture (failsafe)");
      setIsCapturing(false);
    }, 6000);

    try {
      const video = videoRef.current;
      const displayCanvas = canvasRef.current;
      const captureCanvas = captureCanvasRef.current;

      // Validate refs
      if (!video) throw new Error("videoRef missing");
      if (!displayCanvas) throw new Error("canvasRef missing");
      if (!captureCanvas) throw new Error("captureCanvasRef missing");

      // Check video ready state
      if (video.readyState !== 4 || !video.videoWidth || !video.videoHeight) {
        throw new Error("Camera not ready");
      }

      const w = video.videoWidth;
      const h = video.videoHeight;

      safeToast(`Capturing ${w}x${h}`);

      // Set up capture canvas with proper DPR
      const ctx = ensureCanvas(captureCanvas, w, h);
      ctx.clearRect(0, 0, w, h);

      // 1) Draw camera frame
      ctx.drawImage(video, 0, 0, w, h);

      // 2) Draw AR overlay (ring)
      ctx.drawImage(displayCanvas, 0, 0, w, h);

      // 3) Encode to JPEG blob (smaller than PNG, avoids quota)
      const id = ringId || new URLSearchParams(window.location.search).get("ringId") || "";
      if (!id) throw new Error("Missing ring ID");

      const blob = await canvasToJpegBlob(captureCanvas, 0.82);
      if (!blob) throw new Error("Failed to encode capture");

      safeToast("Uploading…");

      // 4) Upload to backend (NO sessionStorage of huge dataURL)
      const form = new FormData();
      form.append("ring_id", id);
      form.append("file", blob, "tryon.jpg");

      const res = await fetch(`${API}/tryon-capture`, {
        method: "POST",
        body: form,
      });

      if (!res.ok) {
        const errorText = await res.text();
        throw new Error(`Upload failed (${res.status}): ${errorText}`);
      }

      const json = await res.json();
      if (!json?.ok) throw new Error("Upload failed (bad response)");

      console.log("[CAPTURE] Upload success:", json);

      // 5) Store ONLY tiny metadata (safe for quota)
      try {
        sessionStorage.setItem(
          `tryon_last_${id}`,
          JSON.stringify({
            url: json.url,
            captureId: json.captureId,
            ts: Date.now()
          })
        );
        sessionStorage.setItem(`tryon_done_${id}`, "1");
      } catch (e) {
        // Even if storage is full, capture still succeeded
        console.warn("Storage write skipped:", e);
      }

      safeToast("Saved ✅ Returning…");

      // Stop camera before navigation
      stopCamera();

      // Navigate back to ring profile with quote panel
      setTimeout(() => {
        window.location.href = `/rings/${id}?captured=1&tab=quote&ts=${Date.now()}`;
      }, 500);

    } catch (err) {
      console.error("[CAPTURE] FAILED:", err);
      safeToast("Capture failed ❌");
      alert(err?.message || "Capture failed");
    } finally {
      window.clearTimeout(failSafe);
      setIsCapturing(false);
    }
  };

  function switchCamera() {
    setFacingMode((prev) => (prev === "user" ? "environment" : "user"));
    stopCamera();
    setTimeout(() => {
      startCamera();
    }, 100);
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#050505] via-[#0B0B0B] to-[#111111]">
      {/* Toast Feedback Overlay */}
      {toast && (
        <div style={{
          position: "fixed",
          left: "50%",
          transform: "translateX(-50%)",
          bottom: "110px",
          zIndex: 20000,
          background: "rgba(0,0,0,0.75)",
          color: "white",
          padding: "10px 14px",
          borderRadius: "14px",
          fontSize: "14px",
          pointerEvents: "none"
        }}>
          {toast}
        </div>
      )}
      
      {/* Hidden capture canvas for final composite */}
      <canvas ref={captureCanvasRef} style={{ display: 'none' }} />
      
      {/* Idle/Start Screen - PHILEON LUXURY BLACK/GOLD */}
      {status === "idle" && (
        <div className="min-h-screen bg-gradient-to-b from-[#050505] via-[#0B0B0B] to-[#111111] flex items-center justify-center px-4">
          <div className="w-full max-w-md rounded-3xl bg-[rgba(10,10,10,0.75)] backdrop-blur-xl border border-[rgba(200,166,75,0.25)] p-8 shadow-[0_20px_60px_rgba(0,0,0,0.9)]">
            
            {/* Back Button */}
            <button
              onClick={() => navigate(`/rings/${ringId}`)}
              className="mb-6 text-sm text-[#A8A8A8] hover:text-[#C8A64B] transition-colors tracking-wide"
            >
              ← Back to Ring
            </button>

            {/* Icon */}
            <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full border border-[rgba(200,166,75,0.3)] bg-[rgba(200,166,75,0.05)]">
              <Camera className="h-7 w-7 text-[#C8A64B]" />
            </div>

            {/* Title */}
            <h1 className="text-center text-2xl font-semibold tracking-wide text-white">
              AR Ring Try-On
            </h1>

            {/* Subtext */}
            <p className="mt-3 text-center text-sm text-[#A8A8A8] leading-relaxed">
              Experience how the ring sits on your hand — in real scale, real time.
            </p>

            {/* Divider */}
            <div className="my-6 h-px w-full bg-gradient-to-r from-transparent via-[rgba(200,166,75,0.3)] to-transparent" />

            {/* Instructions */}
            <div className="space-y-3 text-sm text-[#EAEAEA]">
              <p>• Use natural or well-lit lighting</p>
              <p>• Show the <span className="text-[#C8A64B] font-semibold">back of your hand</span> to the camera</p>
              <p>• Hold steady for precise tracking</p>
            </div>

            {/* CTA */}
            <button
              type="button"
              onClick={() => {
                console.log("[UI] Button clicked! ringReady:", ringReady);
                startCamera();
              }}
              disabled={!ringReady || isStartingCamera}
              className={`mt-8 w-full rounded-full py-3.5 text-sm font-semibold tracking-wide transition-all active:scale-[0.98] ${
                ringReady && !isStartingCamera
                  ? "bg-gradient-to-r from-[#C8A64B] to-[#B08E36] text-black hover:from-[#B08E36] hover:to-[#9A7A2E] shadow-lg shadow-[rgba(200,166,75,0.3)]" 
                  : "bg-[rgba(255,255,255,0.06)] text-[#666] cursor-not-allowed border border-[rgba(200,166,75,0.15)]"
              }`}
              style={{ pointerEvents: "auto" }}
            >
              {isStartingCamera ? "Starting Camera…" : ringReady ? "Start Camera" : "Loading Ring..."}
            </button>

            {/* Error Message */}
            {(msg || cameraError) && (
              <div className="mt-4 rounded-xl bg-red-900/10 border border-red-900/30 px-4 py-3 text-sm text-red-400 whitespace-pre-wrap">
                {cameraError || msg}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Loading State - PHILEON LUXURY */}
      {status === "loading" && (
        <div className="min-h-screen bg-gradient-to-b from-[#050505] via-[#0B0B0B] to-[#111111] flex items-center justify-center px-4">
          <div className="w-full max-w-md rounded-3xl bg-[rgba(10,10,10,0.75)] backdrop-blur-xl border border-[rgba(200,166,75,0.25)] p-8 text-center">
            <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-2 border-[rgba(200,166,75,0.2)] border-t-[#C8A64B]" />
            <p className="text-white text-sm font-semibold tracking-wide">Starting camera...</p>
          </div>
        </div>
      )}

      {/* Error State - PHILEON LUXURY */}
      {status === "error" && (
        <div className="min-h-screen bg-gradient-to-b from-[#050505] via-[#0B0B0B] to-[#111111] flex items-center justify-center px-4">
          <div className="w-full max-w-md rounded-3xl bg-[rgba(10,10,10,0.75)] backdrop-blur-xl border border-[rgba(200,166,75,0.25)] p-8">
            <button
              onClick={() => navigate(`/rings/${ringId}`)}
              className="mb-6 text-sm text-[#A8A8A8] hover:text-[#C8A64B] transition-colors tracking-wide"
            >
              ← Back to Ring
            </button>
            
            <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full border border-red-900/30 bg-red-900/10">
              <Camera className="h-7 w-7 text-red-400" />
            </div>
            
            <h2 className="text-center text-xl font-semibold text-white mb-3 tracking-wide">Camera Access Issue</h2>
            
            {/* Multi-line error message with proper formatting */}
            <div className="text-center text-sm text-[#A8A8A8] mb-6 whitespace-pre-wrap leading-relaxed">
              {msg}
            </div>

            {/* Standalone URL button if in iframe */}
            {window.self !== window.top && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="block w-full mb-3 rounded-full bg-gradient-to-r from-[#C8A64B] to-[#B08E36] py-3.5 px-4 text-center text-sm font-semibold tracking-wide text-black transition-all hover:from-[#B08E36] hover:to-[#9A7A2E] shadow-lg shadow-[rgba(200,166,75,0.3)]"
              >
                🔗 Open in New Tab (Recommended)
              </a>
            )}
            
            <button
              onClick={startCamera}
              className="w-full rounded-full bg-[rgba(255,255,255,0.06)] border border-[rgba(200,166,75,0.22)] py-3.5 text-sm font-semibold tracking-wide text-[#C8A64B] transition-all hover:bg-[rgba(255,255,255,0.1)]"
            >
              Try Again
            </button>
          </div>
        </div>
      )}

      {/* Running State - AR View - PHILEON LUXURY */}
      {status === "running" && (
        <>
          {/* Back Button Overlay */}
          <div className="absolute left-4 top-4 z-20">
            <button
              onClick={() => {
                stopCamera();
                navigate(`/rings/${ringId}`);
              }}
              className="rounded-full bg-[rgba(10,10,10,0.8)] backdrop-blur-md border border-[rgba(200,166,75,0.3)] px-5 py-2.5 text-sm font-semibold text-[#C8A64B] hover:bg-[rgba(20,20,20,0.9)] transition-all shadow-lg"
            >
              ← Back
            </button>
          </div>

          {/* Video + Canvas Fullscreen Container */}
          <div className="fixed inset-0 bg-black overflow-hidden">
            {/* Video element (hidden but needs to be rendered) */}
            <video
              ref={videoRef}
              className="absolute inset-0 w-full h-full object-cover"
              playsInline
              autoPlay
              muted
              style={{ display: 'none' }}
            />
            
            {/* Canvas overlay for AR ring */}
            <canvas
              ref={canvasRef}
              className="absolute inset-0 w-full h-full pointer-events-none"
            />
          </div>

          {/* Controls - Higher z-index to ensure clickability */}
          <div className="fixed bottom-4 left-0 right-0 z-50 px-4 pb-safe pointer-events-none">
            <div className="mx-auto flex max-w-2xl gap-3 pointer-events-auto">
              <button
                type="button"
                onClick={switchCamera}
                onPointerUp={switchCamera}
                onTouchEnd={switchCamera}
                className="flex w-16 items-center justify-center rounded-full bg-[rgba(10,10,10,0.8)] backdrop-blur-md border border-[rgba(200,166,75,0.3)] p-3.5 hover:bg-[rgba(20,20,20,0.9)] transition-all shadow-lg active:scale-95"
                title="Switch camera"
                style={{ position: 'relative', zIndex: 10000 }}
              >
                <span className="text-2xl">🔄</span>
              </button>

              <button
                type="button"
                onClick={handleCapture}
                onPointerUp={handleCapture}
                onTouchEnd={handleCapture}
                disabled={isCapturing}
                className="flex-1 rounded-full bg-gradient-to-r from-[#C8A64B] to-[#B08E36] p-4 text-base font-semibold text-black hover:from-[#B08E36] hover:to-[#9A7A2E] transition-all active:scale-95 shadow-xl shadow-[rgba(200,166,75,0.4)] disabled:opacity-50"
                style={{ position: 'relative', zIndex: 10000 }}
              >
                <span className="text-lg">📸</span> {isCapturing ? "Capturing..." : "Capture & Continue"}
              </button>
            </div>

            <div className="mx-auto mt-3 max-w-2xl text-center pointer-events-none">
              <p className="text-white/60 text-xs tracking-wide">
                Position your hand • Ring finger visible
              </p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
