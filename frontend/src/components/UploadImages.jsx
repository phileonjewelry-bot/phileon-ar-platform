import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import { API, BACKEND_URL } from '../config';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Label } from './ui/label';
import { ArrowLeft, Upload, X, CheckCircle, Image as ImageIcon, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

const UploadImages = () => {
  const { ringId } = useParams();
  const navigate = useNavigate();
  const [ring, setRing] = useState(null);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [previewUrls, setPreviewUrls] = useState([]);

  useEffect(() => {
    fetchRing();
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

  const handleFileSelect = (e) => {
    const files = Array.from(e.target.files);
    setSelectedFiles(files);

    // Create preview URLs
    const urls = files.map(file => URL.createObjectURL(file));
    setPreviewUrls(urls);
  };

  const handleUpload = async () => {
    if (selectedFiles.length === 0) {
      toast.error('Please select at least one image');
      return;
    }

    try {
      setUploading(true);
      const formData = new FormData();
      selectedFiles.forEach(file => {
        formData.append('files', file);
      });

      toast.info('Uploading & processing images...', { duration: Infinity });

      const response = await axios.post(`${API}/rings/${ringId}/images`, formData, {
        headers: {
          'Content-Type': 'multipart/form-data'
        }
      });

      // Check response
      if (response.status === 200 && response.data.images) {
        toast.dismiss();
        toast.success(`✅ Processed ${response.data.images.length} image(s) - backgrounds removed automatically!`);
        setSelectedFiles([]);
        setPreviewUrls([]);
        // Force refresh ring data to update UI
        await fetchRing();
      } else {
        throw new Error('Upload response invalid');
      }
    } catch (error) {
      console.error('Error uploading images:', error);
      toast.dismiss();
      toast.error(error.response?.data?.detail || 'Failed to upload images');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteImage = async (imageOrder) => {
    try {
      await axios.delete(`${API}/rings/${ringId}/images/${imageOrder}`);
      toast.success('Image deleted');
      fetchRing();
    } catch (error) {
      console.error('Error deleting image:', error);
      toast.error('Failed to delete image');
    }
  };

  const handleContinue = () => {
    if (!ring?.images || ring.images.length === 0) {
      toast.error('Please upload at least one image before continuing');
      return;
    }
    
    // Check if all images have ar_png_url
    const processing = ring.images.some(img => !img.ar_png_url);
    if (processing) {
      toast.error('Images are still processing. Please wait a moment...');
      return;
    }
    
    navigate(`/rings/${ringId}`);
  };

  if (loading) {
    return (
      <div className=\"min-h-screen bg-gradient-to-br from-purple-50 to-pink-50 flex items-center justify-center\">
        <div className=\"text-center\">
          <div className=\"inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-purple-600\"></div>
          <p className=\"mt-4 text-gray-600\">Loading...</p>
        </div>
      </div>
    );
  }

  const processingCount = ring?.images?.filter(img => !img.ar_png_url).length || 0;

  return (
    <div className=\"min-h-screen bg-gradient-to-br from-purple-50 to-pink-50 py-8\">
      <div className=\"container mx-auto px-4 max-w-4xl\">
        <Button
          variant=\"ghost\"
          onClick={() => navigate(`/rings/${ringId}`)}
          className=\"mb-6\"
          data-testid=\"back-btn\"
        >
          <ArrowLeft className=\"w-4 h-4 mr-2\" />
          Back to Ring
        </Button>

        <Card>
          <CardHeader>
            <CardTitle className=\"text-2xl\">Upload Ring Images</CardTitle>
            <CardDescription>
              Step 2 of 3: Add images for {ring?.name}
              <br />
              <span className=\"text-purple-600 font-medium\">✨ Upload any image - backgrounds removed automatically!</span>
              <br />
              <span className=\"text-green-600 font-medium text-sm\">✅ Supports JPG, PNG, HEIC, WebP - all converted to transparent PNG for AR</span>
            </CardDescription>
          </CardHeader>
          <CardContent className=\"space-y-6\">
            {/* File Input */}
            <div className=\"space-y-2\">
              <Label htmlFor=\"images\">Select Images (any format)</Label>
              <div className=\"bg-blue-50 border border-blue-200 rounded-lg p-3 mb-3\">
                <p className=\"text-sm font-semibold text-blue-900\">🤖 Automatic Processing:</p>
                <ul className=\"text-sm text-blue-800 list-disc list-inside mt-1\">
                  <li>Upload JPG, PNG, HEIC, or WebP</li>
                  <li>Background removed automatically (AI-powered)</li>
                  <li>Converted to transparent PNG for AR try-on</li>
                  <li>No manual editing required!</li>
                </ul>
              </div>
              <div className=\"flex items-center gap-4\">
                <input
                  id=\"images\"
                  data-testid=\"image-upload-input\"
                  type=\"file\"
                  accept=\"image/*\"
                  multiple
                  onChange={handleFileSelect}
                  className=\"hidden\"
                />
                <Button
                  type=\"button\"
                  variant=\"outline\"
                  onClick={() => document.getElementById('images').click()}
                  data-testid=\"select-images-btn\"
                >
                  <Upload className=\"w-4 h-4 mr-2\" />
                  Select Images
                </Button>
                {selectedFiles.length > 0 && (
                  <span className=\"text-sm text-gray-600\">
                    {selectedFiles.length} file(s) selected
                  </span>
                )}
              </div>
            </div>

            {/* Preview Selected Files */}
            {previewUrls.length > 0 && (
              <div className=\"space-y-2\">
                <Label>Preview</Label>
                <div className=\"grid grid-cols-2 md:grid-cols-4 gap-4\">
                  {previewUrls.map((url, index) => (
                    <div key={index} className=\"relative\">
                      <img
                        src={url}
                        alt={`Preview ${index + 1}`}
                        className=\"w-full h-32 object-cover rounded-lg border\"
                      />
                    </div>
                  ))}
                </div>
                <Button
                  onClick={handleUpload}
                  disabled={uploading}
                  className=\"w-full bg-purple-600 hover:bg-purple-700 mt-4\"
                  data-testid=\"upload-images-btn\"
                >
                  {uploading ? (
                    <>
                      <Loader2 className=\"animate-spin h-4 w-4 mr-2\" />
                      Uploading & Processing (removing backgrounds)...
                    </>
                  ) : (
                    <>
                      <Upload className=\"w-4 h-4 mr-2\" />
                      Upload & Process
                    </>
                  )}
                </Button>
              </div>
            )}

            {/* Uploaded Images */}
            {ring?.images && ring.images.length > 0 && (
              <div className=\"space-y-2\">
                <div className=\"flex items-center justify-between\">
                  <Label>Uploaded Images ({ring.images.length})</Label>
                  {processingCount > 0 ? (
                    <Badge className=\"bg-yellow-100 text-yellow-800\">
                      <Loader2 className=\"w-3 h-3 mr-1 animate-spin\" />
                      {processingCount} processing...
                    </Badge>
                  ) : (
                    <CheckCircle className=\"w-5 h-5 text-green-600\" />
                  )}
                </div>
                <div className=\"grid grid-cols-2 md:grid-cols-4 gap-4\">
                  {ring.images.map((img, index) => (
                    <div key={index} className=\"relative group\">
                      <img
                        src={`${BACKEND_URL}${img.ar_png_url || img.original_url}`}
                        alt={`Ring ${index + 1}`}
                        className=\"w-full h-32 object-cover rounded-lg border\"
                      />
                      {!img.ar_png_url && (
                        <div className=\"absolute inset-0 bg-black/50 flex items-center justify-center rounded-lg\">
                          <Loader2 className=\"w-6 h-6 text-white animate-spin\" />
                        </div>
                      )}
                      {img.is_primary && (
                        <Badge className=\"absolute top-2 left-2 bg-purple-600\">Primary</Badge>
                      )}
                      <button
                        onClick={() => handleDeleteImage(img.order)}
                        className=\"absolute top-2 right-2 bg-red-500 text-white p-1 rounded-full opacity-0 group-hover:opacity-100 transition-opacity\"
                        data-testid={`delete-image-${index}-btn`}
                      >
                        <X className=\"w-4 h-4\" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Actions */}
            <div className=\"flex gap-3 pt-4\">
              <Button
                variant=\"outline\"
                onClick={() => navigate('/')}
                className=\"flex-1\"
              >
                Save for Later
              </Button>
              <Button
                onClick={handleContinue}
                className=\"flex-1 bg-purple-600 hover:bg-purple-700\"
                data-testid=\"continue-btn\"
                disabled={!ring?.images || ring.images.length === 0 || processingCount > 0}
              >
                {processingCount > 0 ? (
                  <>
                    <Loader2 className=\"w-4 h-4 mr-2 animate-spin\" />
                    Processing...
                  </>
                ) : (
                  'Continue to Ring Details'
                )}
              </Button>
            </div>

            {(!ring?.images || ring.images.length === 0) && (
              <div className=\"bg-yellow-50 border border-yellow-200 rounded-lg p-4 flex items-start gap-3\">
                <ImageIcon className=\"w-5 h-5 text-yellow-600 mt-0.5\" />
                <div>
                  <p className=\"text-sm font-medium text-yellow-900\">Images Required</p>
                  <p className=\"text-sm text-yellow-700\">Please upload at least one image to continue</p>
                </div>
              </div>
            )}

            {processingCount > 0 && (
              <div className=\"bg-blue-50 border border-blue-200 rounded-lg p-4 flex items-start gap-3\">
                <Loader2 className=\"w-5 h-5 text-blue-600 mt-0.5 animate-spin\" />
                <div>
                  <p className=\"text-sm font-medium text-blue-900\">Processing Images</p>
                  <p className=\"text-sm text-blue-700\">AI is removing backgrounds... This may take a few moments.</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default UploadImages;

  useEffect(() => {
    fetchRing();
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

  const handleFileSelect = (e) => {
    const files = Array.from(e.target.files);
    
    // Validate file types - reject JPG, require PNG
    const invalidFiles = files.filter(file => {
      const type = file.type.toLowerCase();
      return type === 'image/jpeg' || type === 'image/jpg';
    });
    
    if (invalidFiles.length > 0) {
      toast.error('JPG not supported for AR try-on. Please upload transparent PNG images.');
      return;
    }
    
    // Check for PNG files
    const pngFiles = files.filter(file => file.type === 'image/png');
    if (pngFiles.length === 0) {
      toast.error('Please upload PNG images for best AR try-on results.');
      return;
    }
    
    // Validate PNG has alpha channel
    pngFiles.forEach(file => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.onload = () => {
          // Create canvas to check alpha channel
          const canvas = document.createElement('canvas');
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0);
          
          try {
            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const data = imageData.data;
            
            // Check if any pixel has alpha < 255 (transparent)
            let hasTransparency = false;
            for (let i = 3; i < data.length; i += 4) {
              if (data[i] < 255) {
                hasTransparency = true;
                break;
              }
            }
            
            if (!hasTransparency) {
              toast.warning(`${file.name}: No transparency detected. For best AR results, use PNG with transparent background.`);
            }
          } catch (error) {
            console.error('Error checking transparency:', error);
          }
        };
        img.src = event.target.result;
      };
      reader.readAsDataURL(file);
    });
    
    setSelectedFiles(pngFiles);

    // Create preview URLs
    const urls = pngFiles.map(file => URL.createObjectURL(file));
    setPreviewUrls(urls);
  };

  const handleUpload = async () => {
    if (selectedFiles.length === 0) {
      toast.error('Please select at least one image');
      return;
    }

    try {
      setUploading(true);
      const formData = new FormData();
      selectedFiles.forEach(file => {
        formData.append('files', file);
      });

      const response = await axios.post(`${API}/rings/${ringId}/images`, formData, {
        headers: {
          'Content-Type': 'multipart/form-data'
        }
      });

      // Check response
      if (response.status === 200 && response.data.image_urls) {
        toast.success(`Uploaded ${response.data.image_urls.length} image(s) successfully!`);
        setSelectedFiles([]);
        setPreviewUrls([]);
        // Force refresh ring data to update UI
        await fetchRing();
      } else {
        throw new Error('Upload response invalid');
      }
    } catch (error) {
      console.error('Error uploading images:', error);
      toast.error(error.response?.data?.detail || 'Failed to upload images');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteImage = async (imageUrl) => {
    try {
      await axios.delete(`${API}/rings/${ringId}/images`, {
        params: { image_url: imageUrl }
      });
      toast.success('Image deleted');
      fetchRing();
    } catch (error) {
      console.error('Error deleting image:', error);
      toast.error('Failed to delete image');
    }
  };

  const handleContinue = () => {
    if (!ring?.image_urls || ring.image_urls.length === 0) {
      toast.error('Please upload at least one image before continuing');
      return;
    }
    navigate(`/rings/${ringId}`);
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
    <div className="min-h-screen bg-gradient-to-br from-purple-50 to-pink-50 py-8">
      <div className="container mx-auto px-4 max-w-4xl">
        <Button
          variant="ghost"
          onClick={() => navigate(`/rings/${ringId}`)}
          className="mb-6"
          data-testid="back-btn"
        >
          <ArrowLeft className="w-4 h-4 mr-2" />
          Back to Ring
        </Button>

        <Card>
          <CardHeader>
            <CardTitle className="text-2xl">Upload Ring Images</CardTitle>
            <CardDescription>
              Step 2 of 3: Add images for {ring?.name}
              <br />
              <span className="text-purple-600 font-medium">💡 Required: PNG images with transparent backgrounds</span>
              <br />
              <span className="text-red-600 font-medium text-sm">⚠️ JPG not supported for AR try-on (no transparency)</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {/* File Input */}
            <div className="space-y-2">
              <Label htmlFor="images">Select PNG Images (with transparent background)</Label>
              <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 mb-3">
                <p className="text-sm font-semibold text-yellow-900">Image Requirements:</p>
                <ul className="text-sm text-yellow-800 list-disc list-inside mt-1">
                  <li>PNG format only (JPG not supported)</li>
                  <li>Transparent background (no white box)</li>
                  <li>Tightly cropped around ring</li>
                  <li>Use Remove.bg or Photopea to remove background</li>
                </ul>
              </div>
              <div className="flex items-center gap-4">
                <input
                  id="images"
                  data-testid="image-upload-input"
                  type="file"
                  accept="image/png"
                  multiple
                  onChange={handleFileSelect}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => document.getElementById('images').click()}
                  data-testid="select-images-btn"
                >
                  <Upload className="w-4 h-4 mr-2" />
                  Select PNG Images
                </Button>
                {selectedFiles.length > 0 && (
                  <span className="text-sm text-gray-600">
                    {selectedFiles.length} file(s) selected
                  </span>
                )}
              </div>
            </div>

            {/* Preview Selected Files */}
            {previewUrls.length > 0 && (
              <div className="space-y-2">
                <Label>Preview</Label>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  {previewUrls.map((url, index) => (
                    <div key={index} className="relative">
                      <img
                        src={url}
                        alt={`Preview ${index + 1}`}
                        className="w-full h-32 object-cover rounded-lg border"
                      />
                    </div>
                  ))}
                </div>
                <Button
                  onClick={handleUpload}
                  disabled={uploading}
                  className="w-full bg-purple-600 hover:bg-purple-700 mt-4"
                  data-testid="upload-images-btn"
                >
                  {uploading ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                      Uploading...
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4 mr-2" />
                      Upload Images
                    </>
                  )}
                </Button>
              </div>
            )}

            {/* Uploaded Images */}
            {ring?.image_urls && ring.image_urls.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Uploaded Images ({ring.image_urls.length})</Label>
                  <CheckCircle className="w-5 h-5 text-green-600" />
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  {ring.image_urls.map((url, index) => (
                    <div key={index} className="relative group">
                      <img
                        src={`${BACKEND_URL}${url}`}
                        alt={`Ring ${index + 1}`}
                        className="w-full h-32 object-cover rounded-lg border"
                      />
                      <button
                        onClick={() => handleDeleteImage(url)}
                        className="absolute top-2 right-2 bg-red-500 text-white p-1 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
                        data-testid={`delete-image-${index}-btn`}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="flex gap-3 pt-4">
              <Button
                variant="outline"
                onClick={() => navigate('/')}
                className="flex-1"
              >
                Save for Later
              </Button>
              <Button
                onClick={handleContinue}
                className="flex-1 bg-purple-600 hover:bg-purple-700"
                data-testid="continue-btn"
                disabled={!ring?.image_urls || ring.image_urls.length === 0}
              >
                Continue to Ring Details
              </Button>
            </div>

            {(!ring?.image_urls || ring.image_urls.length === 0) && (
              <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 flex items-start gap-3">
                <ImageIcon className="w-5 h-5 text-yellow-600 mt-0.5" />
                <div>
                  <p className="text-sm font-medium text-yellow-900">Images Required</p>
                  <p className="text-sm text-yellow-700">Please upload at least one image to continue</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default UploadImages;
