import React, { useState, useEffect, useRef, useContext } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import { API, BACKEND_URL } from '../config';
import { SessionContext } from '../App';
import { Button } from './ui/button';
import { Card, CardContent } from './ui/card';
import { Badge } from './ui/badge';
import { ArrowLeft, Camera, SwitchCamera, CheckCircle, AlertCircle, Hand } from 'lucide-react';
import { toast } from 'sonner';
import { HandLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

const TryOnWeb = () => {
  const { ringId } = useParams();
  const navigate = useNavigate();
  const { setSessionId } = useContext(SessionContext);
  
  const [ring, setRing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [cameraActive, setCameraActive] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [handDetected, setHandDetected] = useState(false);
  const [noHandTimer, setNoHandTimer] = useState(0);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [facingMode, setFacingMode] = useState('environment'); // Default to rear camera
  const [modelLoading, setModelLoading] = useState(false);
  const [isPalmFacingCamera, setIsPalmFacingCamera] = useState(true);
  
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const overlayCanvasRef = useRef(null);
  const handLandmarkerRef = useRef(null);
  const animationFrameRef = useRef(null);
  const noHandTimerRef = useRef(null);
  const lastVideoTimeRef = useRef(-1);
  
  // Smoothing variables - MUCH stronger smoothing to prevent flicker
  const smoothedPosRef = useRef({ x: 0, y: 0 });
  const smoothedScaleRef = useRef(1);
  const smoothedAngleRef = useRef(0);
  const POS_ALPHA = 0.12;      // Strong position smoothing
  const SCALE_ALPHA = 0.08;    // Very strong scale smoothing
  const ROT_ALPHA = 0.15;      // Moderate rotation smoothing
  
  // Sticky tracking - hold last pose when detection drops
  const lastSeenRef = useRef(Date.now());
  const HOLD_MS = 300;
  
  // Hysteresis for palm/back state
  const palmStateCounterRef = useRef(0);
  const PALM_HYSTERESIS = 6;   // Require 6 stable frames before changing

  useEffect(() => {
    fetchRing();
    initializeHandLandmarker();
    return () => {
      stopCamera();
    };
  }, [ringId]);

  const fetchRing = async () => {
    try {
      setLoading(true);
      const response = await axios.get(`${API}/rings/${ringId}`);
      const ringData = response.data;
      
      // Check if ring has ar_png_url
      const hasArImage = ringData.images?.some(img => img.ar_png_url);
      if (!hasArImage) {
        toast.error('Ring images are still processing. Please wait...');
        setTimeout(() => navigate(`/rings/${ringId}`), 2000);
        return;
      }
      
      setRing(ringData);
    } catch (error) {
      console.error('Error fetching ring:', error);
      toast.error('Failed to load ring');
    } finally {
      setLoading(false);
    }
  };

  const initializeHandLandmarker = async () => {
    try {
      setModelLoading(true);
      const vision = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32/wasm'
      );
      
      const handLandmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
          delegate: 'GPU'
        },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5
      });
      
      handLandmarkerRef.current = handLandmarker;
      console.log('HandLandmarker initialized successfully');
    } catch (error) {
      console.error('Error initializing HandLandmarker:', error);
      toast.error('Failed to load hand tracking model');
    } finally {
      setModelLoading(false);
    }
  };

  const startCamera = async () => {
    try {
      setPermissionDenied(false);
      
      // Request camera with rear camera preferred
      const constraints = {
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        }
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.onloadedmetadata = () => {
          videoRef.current.play();
          setCameraActive(true);
          requestAnimationFrame(detectHands);
          toast.success('Camera started! Position your hand in the frame');
        };
      }
    } catch (error) {
      console.error('Error accessing camera:', error);
      setPermissionDenied(true);
      toast.error('Camera access denied. Please grant permission to use AR try-on.');
    }
  };

  const stopCamera = () => {
    if (videoRef.current && videoRef.current.srcObject) {
      const tracks = videoRef.current.srcObject.getTracks();
      tracks.forEach(track => track.stop());
      videoRef.current.srcObject = null;
    }
    
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
    }
    
    if (noHandTimerRef.current) {
      clearInterval(noHandTimerRef.current);
    }
    
    setCameraActive(false);
    setHandDetected(false);
  };

  const switchCamera = async () => {
    stopCamera();
    setFacingMode(prev => prev === 'environment' ? 'user' : 'environment');
    setTimeout(() => startCamera(), 500);
  };

  const detectHands = async () => {
    if (!handLandmarkerRef.current || !videoRef.current || !canvasRef.current || !overlayCanvasRef.current) {
      animationFrameRef.current = requestAnimationFrame(detectHands);
      return;
    }

    const video = videoRef.current;
    const canvas = canvasRef.current;
    const overlayCanvas = overlayCanvasRef.current;
    const ctx = canvas.getContext('2d');
    const overlayCtx = overlayCanvas.getContext('2d');

    // Set canvas sizes to match video
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      overlayCanvas.width = video.videoWidth;
      overlayCanvas.height = video.videoHeight;
    }

    const currentTime = video.currentTime;
    
    // Only process if video time has changed
    if (currentTime !== lastVideoTimeRef.current && video.videoWidth > 0) {
      lastVideoTimeRef.current = currentTime;
      
      try {
        const results = handLandmarkerRef.current.detectForVideo(video, performance.now());
        
        // Draw video frame on main canvas
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        
        // Clear overlay canvas
        overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

        if (results.landmarks && results.landmarks.length > 0) {
          const landmarks = results.landmarks[0];
          
          // Check palm orientation with HYSTERESIS
          const palmFacingNow = landmarks[0].z < landmarks[9].z;
          
          if (palmFacingNow) {
            palmStateCounterRef.current = Math.min(palmStateCounterRef.current + 1, PALM_HYSTERESIS);
          } else {
            palmStateCounterRef.current = Math.max(palmStateCounterRef.current - 1, -PALM_HYSTERESIS);
          }
          
          // Only change state if counter exceeds threshold
          const isPalm = palmStateCounterRef.current > PALM_HYSTERESIS / 2;
          setIsPalmFacingCamera(isPalm);
          
          if (!isPalm) {
            setHandDetected(true);
            setNoHandTimer(0);
            lastSeenRef.current = Date.now(); // Update last seen time
            
            // Clear no-hand timer
            if (noHandTimerRef.current) {
              clearInterval(noHandTimerRef.current);
              noHandTimerRef.current = null;
            }

            // Draw hand skeleton on main canvas
            drawHandConnections(ctx, landmarks, canvas.width, canvas.height);
            
            // Ring finger positioning: MCP (13) and PIP (14)
            const mcp = landmarks[13];
            const pip = landmarks[14];

            // Position: midpoint between MCP and PIP
            const ringX = ((mcp.x + pip.x) / 2) * canvas.width;
            const ringY = ((mcp.y + pip.y) / 2) * canvas.height;

            // Rotation: angle from MCP -> PIP
            const dx = pip.x - mcp.x;
            const dy = pip.y - mcp.y;
            const angle = Math.atan2(dy, dx);

            // Scale: based on hand size
            const indexMcp = landmarks[5];
            const pinkyMcp = landmarks[17];
            const handWidth = Math.sqrt(
              Math.pow((indexMcp.x - pinkyMcp.x) * canvas.width, 2) +
              Math.pow((indexMcp.y - pinkyMcp.y) * canvas.height, 2)
            );
            const scale = handWidth / 100;

            // Apply STRONG exponential moving average smoothing
            smoothedPosRef.current.x = POS_ALPHA * ringX + (1 - POS_ALPHA) * smoothedPosRef.current.x;
            smoothedPosRef.current.y = POS_ALPHA * ringY + (1 - POS_ALPHA) * smoothedPosRef.current.y;
            smoothedScaleRef.current = SCALE_ALPHA * scale + (1 - SCALE_ALPHA) * smoothedScaleRef.current;
            
            // Smooth rotation with angle wrapping
            let angleDiff = angle - smoothedAngleRef.current;
            if (angleDiff > Math.PI) angleDiff -= 2 * Math.PI;
            if (angleDiff < -Math.PI) angleDiff += 2 * Math.PI;
            smoothedAngleRef.current += ROT_ALPHA * angleDiff;

            // Draw ring overlay on BOTH canvases
            if (ring?.images && ring.images.length > 0 && ring.images[0]?.ar_png_url) {
              drawRingOverlay(
                ctx,
                smoothedPosRef.current.x,
                smoothedPosRef.current.y,
                smoothedScaleRef.current,
                smoothedAngleRef.current
              );
              
              drawRingOverlay(
                overlayCtx,
                smoothedPosRef.current.x,
                smoothedPosRef.current.y,
                smoothedScaleRef.current,
                smoothedAngleRef.current
              );
            }
          } else {
            setHandDetected(false);
          }
        } else {
          // No hand detected - use STICKY TRACKING
          const timeSinceLastSeen = Date.now() - lastSeenRef.current;
          
          if (timeSinceLastSeen < HOLD_MS) {
            // Keep drawing last pose
            setHandDetected(true);
            
            if (ring?.images && ring.images.length > 0 && ring.images[0]?.ar_png_url) {
              drawRingOverlay(
                ctx,
                smoothedPosRef.current.x,
                smoothedPosRef.current.y,
                smoothedScaleRef.current,
                smoothedAngleRef.current
              );
              
              drawRingOverlay(
                overlayCtx,
                smoothedPosRef.current.x,
                smoothedPosRef.current.y,
                smoothedScaleRef.current,
                smoothedAngleRef.current
              );
            }
          } else {
            setHandDetected(false);
            
            // Start no-hand timer
            if (!noHandTimerRef.current) {
              noHandTimerRef.current = setInterval(() => {
                setNoHandTimer(prev => prev + 1);
              }, 1000);
            }
          }
        }
      } catch (error) {
        console.error('Hand detection error:', error);
      }
    }

    animationFrameRef.current = requestAnimationFrame(detectHands);
  };

  const drawHandConnections = (ctx, landmarks, width, height) => {
    // Hand connections
    const connections = [
      [0, 1], [1, 2], [2, 3], [3, 4], // Thumb
      [0, 5], [5, 6], [6, 7], [7, 8], // Index
      [0, 9], [9, 10], [10, 11], [11, 12], // Middle
      [0, 13], [13, 14], [14, 15], [15, 16], // Ring
      [0, 17], [17, 18], [18, 19], [19, 20], // Pinky
      [5, 9], [9, 13], [13, 17] // Palm
    ];

    ctx.strokeStyle = '#00FF00';
    ctx.lineWidth = 2;
    
    connections.forEach(([start, end]) => {
      const startPoint = landmarks[start];
      const endPoint = landmarks[end];
      ctx.beginPath();
      ctx.moveTo(startPoint.x * width, startPoint.y * height);
      ctx.lineTo(endPoint.x * width, endPoint.y * height);
      ctx.stroke();
    });

    // Draw landmarks
    ctx.fillStyle = '#FF0000';
    landmarks.forEach(landmark => {
      ctx.beginPath();
      ctx.arc(landmark.x * width, landmark.y * height, 3, 0, 2 * Math.PI);
      ctx.fill();
    });
  };

  const drawRingOverlay = (ctx, x, y, scale, angle) => {
    // Get AR PNG URL (primary image or first image)
    const arImage = ring.images?.find(img => img.is_primary)?.ar_png_url || ring.images?.[0]?.ar_png_url;
    
    if (!arImage) {
      return; // No AR image available
    }
    
    if (!ring.ringImage) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = `${BACKEND_URL}${arImage}`;
      ring.ringImage = img;
      return;
    }

    if (!ring.ringImage.complete) return;

    ctx.save();
    
    // Enable alpha blending for transparent PNGs
    ctx.globalCompositeOperation = 'source-over';
    
    // Translate to ring position
    ctx.translate(x, y);
    
    // Rotate based on finger angle (MCP -> PIP direction)
    ctx.rotate(angle);
    
    // Scale based on hand size (increased for better visibility)
    const ringWidth = 120 * scale;
    const ringHeight = 120 * scale;
    
    // Draw ring image centered and rotated
    ctx.drawImage(
      ring.ringImage,
      -ringWidth / 2,
      -ringHeight / 2,
      ringWidth,
      ringHeight
    );
    
    ctx.restore();
  };

  const captureScreenshot = async () => {
    if (!videoRef.current || !overlayCanvasRef.current) {
      toast.error('No frame to capture');
      return;
    }

    // Check hand orientation
    if (isPalmFacingCamera) {
      toast.error('Please turn your hand over (show back of hand)');
      return;
    }

    try {
      setCapturing(true);

      // Create composite canvas at video resolution
      const video = videoRef.current;
      const overlayCanvas = overlayCanvasRef.current;
      
      const w = video.videoWidth;
      const h = video.videoHeight;

      const outputCanvas = document.createElement('canvas');
      outputCanvas.width = w;
      outputCanvas.height = h;
      const ctx = outputCanvas.getContext('2d');

      // 1) Draw video frame
      ctx.drawImage(video, 0, 0, w, h);

      // 2) Draw ring overlay on top
      ctx.drawImage(overlayCanvas, 0, 0, w, h);

      // 3) Convert to blob
      const blob = await new Promise(resolve => {
        outputCanvas.toBlob(resolve, 'image/jpeg', 0.92);
      });

      if (!blob) {
        throw new Error('Capture failed: blob is null');
      }

      // 4) Create File with real filename
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const filename = `ring-${ringId}-tryon-${timestamp}.jpg`;
      const file = new File([blob], filename, { type: 'image/jpeg' });

      // 5) Upload to create session
      const formData = new FormData();
      formData.append('screenshot', file, filename);
      formData.append('ring_id', ringId);

      const response = await axios.post(`${API}/sessions`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      // Store session ID
      setSessionId(response.data.id);
      toast.success('Try-on captured! Session created.');
      
      // Stop camera and navigate back
      setTimeout(() => {
        stopCamera();
        navigate(`/rings/${ringId}`);
      }, 1000);

    } catch (error) {
      console.error('Error capturing screenshot:', error);
      toast.error(error.response?.data?.detail || 'Failed to capture try-on');
    } finally {
      setCapturing(false);
    }
  };

  if (loading || modelLoading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-purple-50 to-pink-50 flex items-center justify-center">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-purple-600"></div>
          <p className="mt-4 text-gray-600">{modelLoading ? 'Loading AI model...' : 'Loading...'}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black">
      <div className="absolute top-0 left-0 right-0 z-10 bg-gradient-to-b from-black/80 to-transparent p-4">
        <div className="container mx-auto flex items-center justify-between">
          <Button
            variant="ghost"
            onClick={() => {
              stopCamera();
              navigate(`/rings/${ringId}`);
            }}
            className="text-white hover:bg-white/20"
            data-testid="back-btn"
          >
            <ArrowLeft className="w-5 h-5 mr-2" />
            Back
          </Button>
          <div className="text-white">
            <h2 className="font-semibold">{ring?.name}</h2>
            <p className="text-sm text-gray-300">AR Try-On</p>
          </div>
          <div className="w-20"></div>
        </div>
      </div>

      <div className="relative w-full h-screen flex items-center justify-center">
        <div className="relative w-full h-full">
          <video
            ref={videoRef}
            className="hidden"
            playsInline
            autoPlay
          />
          <canvas
            ref={canvasRef}
            className="w-full h-full object-cover"
            data-testid="try-on-canvas"
          />
          {/* Hidden overlay canvas for compositing during capture */}
          <canvas
            ref={overlayCanvasRef}
            className="hidden"
          />

          {!cameraActive && !permissionDenied && (
            <div className="absolute inset-0 flex items-center justify-center bg-gray-900">
              <Card className="max-w-md mx-4">
                <CardContent className="p-6 text-center space-y-4">
                  <Camera className="w-16 h-16 mx-auto text-purple-600" />
                  <h3 className="text-xl font-semibold">Start AR Try-On</h3>
                  <p className="text-gray-600">
                    Position your hand in front of the camera to see how the ring looks on your finger
                  </p>
                  <div className="bg-purple-50 border border-purple-200 rounded-lg p-3 text-sm text-left">
                    <p className="font-semibold text-purple-900 mb-1">Best Results:</p>
                    <ul className="text-purple-700 space-y-1 list-disc list-inside">
                      <li>Use good lighting</li>
                      <li>Show <strong>back of hand</strong> facing camera</li>
                      <li>Keep fingers relaxed and slightly spread</li>
                    </ul>
                  </div>
                  <Button
                    onClick={startCamera}
                    className="w-full bg-purple-600 hover:bg-purple-700"
                    data-testid="start-camera-btn"
                  >
                    <Camera className="w-4 h-4 mr-2" />
                    Start Camera
                  </Button>
                </CardContent>
              </Card>
            </div>
          )}

          {permissionDenied && (
            <div className="absolute inset-0 flex items-center justify-center bg-gray-900">
              <Card className="max-w-md mx-4 border-red-500">
                <CardContent className="p-6 text-center space-y-4">
                  <AlertCircle className="w-16 h-16 mx-auto text-red-500" />
                  <h3 className="text-xl font-semibold text-red-600">Camera Access Required</h3>
                  <p className="text-gray-600">
                    Please grant camera permission in your browser settings to use the AR try-on feature.
                  </p>
                  <Button onClick={startCamera} variant="outline" className="w-full">
                    Try Again
                  </Button>
                </CardContent>
              </Card>
            </div>
          )}

          {cameraActive && (
            <div className="absolute top-4 left-4 right-4 flex justify-between items-start z-20">
              <Badge
                className={handDetected && !isPalmFacingCamera ? 'bg-green-600' : 'bg-red-600'}
                data-testid="hand-detection-status"
              >
                <Hand className="w-4 h-4 mr-2" />
                {handDetected && !isPalmFacingCamera ? 'Hand Detected' : isPalmFacingCamera ? 'Turn Hand Over' : 'No Hand Detected'}
              </Badge>
            </div>
          )}

          {/* Hand Orientation Warning */}
          {cameraActive && handDetected && isPalmFacingCamera && (
            <div className="absolute inset-x-4 top-20 z-20">
              <Card className="bg-orange-500/90 text-white border-orange-600">
                <CardContent className="p-4 text-center">
                  <p className="font-semibold">Turn your hand over</p>
                  <p className="text-sm">Show the back of your hand facing the camera</p>
                  <p className="text-sm">Keep fingers relaxed and slightly spread</p>
                </CardContent>
              </Card>
            </div>
          )}

          {/* No Hand Warning */}
          {cameraActive && !handDetected && noHandTimer > 2 && (
            <div className="absolute inset-x-4 top-20 z-20">
              <Card className="bg-yellow-500/90 text-yellow-900 border-yellow-600">
                <CardContent className="p-4 text-center">
                  <p className="font-semibold">Move your hand into frame</p>
                  <p className="text-sm">Show the back of your hand with palm facing away</p>
                  <p className="text-sm">Keep fingers relaxed and slightly spread</p>
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      </div>

      {cameraActive && (
        <div className="absolute bottom-0 left-0 right-0 z-10 bg-gradient-to-t from-black/80 to-transparent p-6">
          <div className="container mx-auto flex items-center justify-center gap-4">
            <Button
              onClick={switchCamera}
              variant="outline"
              className="bg-white/20 text-white border-white/30 hover:bg-white/30"
              data-testid="switch-camera-btn"
            >
              <SwitchCamera className="w-5 h-5" />
            </Button>
            
            <Button
              onClick={captureScreenshot}
              disabled={!handDetected || capturing}
              className="bg-purple-600 hover:bg-purple-700 text-white px-8 py-6 text-lg"
              data-testid="capture-btn"
            >
              {capturing ? (
                <>
                  <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-2"></div>
                  Capturing...
                </>
              ) : (
                <>
                  <CheckCircle className="w-5 h-5 mr-2" />
                  Capture & Continue
                </>
              )}
            </Button>
          </div>
          
          {!handDetected && (
            <p className="text-center text-white/70 text-sm mt-2">
              Show back of hand • Fingers relaxed and slightly spread
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default TryOnWeb;
