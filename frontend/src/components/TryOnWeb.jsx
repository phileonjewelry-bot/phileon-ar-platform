import React, { useState, useEffect, useRef, useContext } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import { API, SessionContext } from '../App';
import { Button } from './ui/button';
import { Card, CardContent } from './ui/card';
import { Badge } from './ui/badge';
import { ArrowLeft, Camera, SwitchCamera, CheckCircle, AlertCircle, Hand } from 'lucide-react';
import { toast } from 'sonner';
import { Hands, HAND_CONNECTIONS } from '@mediapipe/hands';
import { Camera as MediaPipeCamera } from '@mediapipe/camera_utils';
import { drawConnectors, drawLandmarks } from '@mediapipe/drawing_utils';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;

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
  const [facingMode, setFacingMode] = useState('user'); // 'user' or 'environment'
  
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const handsRef = useRef(null);
  const cameraRef = useRef(null);
  const animationFrameRef = useRef(null);
  const noHandTimerRef = useRef(null);
  
  // Smoothing variables
  const smoothedPosRef = useRef({ x: 0, y: 0 });
  const smoothedScaleRef = useRef(1);
  const smoothedAngleRef = useRef(0);
  const SMOOTHING_ALPHA = 0.3; // Exponential moving average factor

  useEffect(() => {
    fetchRing();
    return () => {
      stopCamera();
    };
  }, [ringId]);

  const fetchRing = async () => {
    try {
      setLoading(true);
      const response = await axios.get(`${API}/rings/${ringId}`);
      setRing(response.data);
    } catch (error) {
      console.error('Error fetching ring:', error);
      toast.error('Failed to load ring');
    } finally {
      setLoading(false);
    }
  };

  const initializeMediaPipe = () => {
    const hands = new Hands({
      locateFile: (file) => {
        return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
      }
    });

    hands.setOptions({
      maxNumHands: 1,
      modelComplexity: 1,
      minDetectionConfidence: 0.7,
      minTrackingConfidence: 0.5
    });

    hands.onResults(onHandsResults);
    handsRef.current = hands;
  };

  const startCamera = async () => {
    try {
      setPermissionDenied(false);
      
      // Request camera permission
      const constraints = {
        video: {
          facingMode: facingMode,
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
          
          // Initialize MediaPipe
          initializeMediaPipe();
          
          // Start camera processing
          const camera = new MediaPipeCamera(videoRef.current, {
            onFrame: async () => {
              if (handsRef.current && videoRef.current) {
                await handsRef.current.send({ image: videoRef.current });
              }
            },
            width: 1280,
            height: 720
          });
          camera.start();
          cameraRef.current = camera;
          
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
    if (cameraRef.current) {
      cameraRef.current.stop();
    }
    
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
    setFacingMode(prev => prev === 'user' ? 'environment' : 'user');
    setTimeout(() => startCamera(), 500);
  };

  const onHandsResults = (results) => {
    if (!canvasRef.current || !videoRef.current) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    
    // Set canvas size to match video
    canvas.width = videoRef.current.videoWidth;
    canvas.height = videoRef.current.videoHeight;

    // Draw video frame
    ctx.save();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);

    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
      setHandDetected(true);
      setNoHandTimer(0);

      const landmarks = results.multiHandLandmarks[0];
      
      // Draw hand skeleton
      drawConnectors(ctx, landmarks, HAND_CONNECTIONS, { color: '#00FF00', lineWidth: 2 });
      drawLandmarks(ctx, landmarks, { color: '#FF0000', lineWidth: 1, radius: 3 });

      // Ring finger landmarks
      // 13: MCP (base), 14: PIP, 15: DIP, 16: TIP
      const mcp = landmarks[13];
      const pip = landmarks[14];
      const dip = landmarks[15];
      const tip = landmarks[16];

      // Position: midpoint between PIP and DIP
      const ringX = ((pip.x + dip.x) / 2) * canvas.width;
      const ringY = ((pip.y + dip.y) / 2) * canvas.height;

      // Rotation: angle of PIP->DIP vector
      const dx = dip.x - pip.x;
      const dy = dip.y - pip.y;
      const angle = Math.atan2(dy, dx);

      // Scale: based on hand size (distance between index MCP and pinky MCP)
      const indexMcp = landmarks[5];
      const pinkyMcp = landmarks[17];
      const handWidth = Math.sqrt(
        Math.pow((indexMcp.x - pinkyMcp.x) * canvas.width, 2) +
        Math.pow((indexMcp.y - pinkyMcp.y) * canvas.height, 2)
      );
      const scale = handWidth / 100; // Normalize scale

      // Apply exponential moving average smoothing
      smoothedPosRef.current.x = SMOOTHING_ALPHA * ringX + (1 - SMOOTHING_ALPHA) * smoothedPosRef.current.x;
      smoothedPosRef.current.y = SMOOTHING_ALPHA * ringY + (1 - SMOOTHING_ALPHA) * smoothedPosRef.current.y;
      smoothedScaleRef.current = SMOOTHING_ALPHA * scale + (1 - SMOOTHING_ALPHA) * smoothedScaleRef.current;
      smoothedAngleRef.current = SMOOTHING_ALPHA * angle + (1 - SMOOTHING_ALPHA) * smoothedAngleRef.current;

      // Draw ring overlay
      if (ring?.image_urls && ring.image_urls.length > 0) {
        drawRingOverlay(
          ctx,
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

    // Clear timer if hand is detected
    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0 && noHandTimerRef.current) {
      clearInterval(noHandTimerRef.current);
      noHandTimerRef.current = null;
    }

    ctx.restore();
  };

  const drawRingOverlay = (ctx, x, y, scale, angle) => {
    // Create a temporary image if not already loaded
    if (!ring.ringImage) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = `${BACKEND_URL}${ring.image_urls[0]}`;
      ring.ringImage = img;
      
      img.onload = () => {
        // Image loaded, will be drawn in next frame
      };
      return;
    }

    if (!ring.ringImage.complete) return;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    
    const ringWidth = 100 * scale;
    const ringHeight = 100 * scale;
    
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
    if (!canvasRef.current) {
      toast.error('No frame to capture');
      return;
    }

    try {
      setCapturing(true);

      // Convert canvas to blob
      const blob = await new Promise(resolve => {
        canvasRef.current.toBlob(resolve, 'image/jpeg', 0.9);
      });

      // Create FormData
      const formData = new FormData();
      formData.append('screenshot', blob, 'try-on.jpg');
      formData.append('ring_id', ringId);

      // Upload to create session
      const response = await axios.post(`${API}/sessions`, formData, {
        headers: {
          'Content-Type': 'multipart/form-data'
        }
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
      toast.error('Failed to capture try-on');
    } finally {
      setCapturing(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-purple-50 to-pink-50 flex items-center justify-center">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-purple-600"></div>
          <p className="mt-4 text-gray-600">Loading...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black">
      {/* Header */}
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

      {/* Main Content */}
      <div className="relative w-full h-screen flex items-center justify-center">
        {/* Video and Canvas */}
        <div className="relative w-full max-w-4xl aspect-video">
          <video
            ref={videoRef}
            className="hidden"
            playsInline
            autoPlay
          />
          <canvas
            ref={canvasRef}
            className="w-full h-full object-contain"
            data-testid="try-on-canvas"
          />

          {/* Overlays */}
          {!cameraActive && !permissionDenied && (
            <div className="absolute inset-0 flex items-center justify-center bg-gray-900">
              <Card className="max-w-md mx-4">
                <CardContent className="p-6 text-center space-y-4">
                  <Camera className="w-16 h-16 mx-auto text-purple-600" />
                  <h3 className="text-xl font-semibold">Start AR Try-On</h3>
                  <p className="text-gray-600">
                    Position your hand in front of the camera to see how the ring looks on your finger
                  </p>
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
                  <div className="space-y-2">
                    <p className="text-sm text-gray-500">
                      1. Click the camera icon in your browser's address bar
                    </p>
                    <p className="text-sm text-gray-500">
                      2. Select "Allow" for camera access
                    </p>
                    <p className="text-sm text-gray-500">
                      3. Refresh this page
                    </p>
                  </div>
                  <Button
                    onClick={startCamera}
                    variant="outline"
                    className="w-full"
                  >
                    Try Again
                  </Button>
                </CardContent>
              </Card>
            </div>
          )}

          {/* Hand Detection Status */}
          {cameraActive && (
            <div className="absolute top-4 left-4 right-4 flex justify-between items-start z-20">
              <Badge
                className={handDetected ? 'bg-green-600' : 'bg-red-600'}
                data-testid="hand-detection-status"
              >
                <Hand className="w-4 h-4 mr-2" />
                {handDetected ? 'Hand Detected' : 'No Hand Detected'}
              </Badge>
            </div>
          )}

          {/* No Hand Warning */}
          {cameraActive && !handDetected && noHandTimer > 2 && (
            <div className="absolute inset-x-4 top-20 z-20">
              <Card className="bg-yellow-500/90 text-yellow-900 border-yellow-600">
                <CardContent className="p-4 text-center">
                  <p className="font-semibold">Move your hand into frame</p>
                  <p className="text-sm">Show your hand with palm facing the camera</p>
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Controls */}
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
              Position your hand to enable capture
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default TryOnWeb;
