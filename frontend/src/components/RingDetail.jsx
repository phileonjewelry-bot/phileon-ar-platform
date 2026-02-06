import React, { useState, useEffect, useContext } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import { API, BACKEND_URL } from '../config';
import { SessionContext } from '../App';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Badge } from './ui/badge';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from './ui/alert-dialog';
import { ArrowLeft, Edit, Save, Trash2, Camera, Mail, Share2, Heart, Lock } from 'lucide-react';
import { toast } from 'sonner';

const RingDetail = () => {
  const { ringId } = useParams();
  const navigate = useNavigate();
  const { sessionId } = useContext(SessionContext);
  const [ring, setRing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [formData, setFormData] = useState({});
  const [quoteEmail, setQuoteEmail] = useState('');
  const [quoteNotes, setQuoteNotes] = useState('');

  // Quote form state - auto-open after capture
  const params = new URLSearchParams(window.location.search);
  const autoOpenQuote = params.get("tab") === "quote" || params.get("captured") === "1";
  const [showQuote, setShowQuote] = useState(autoOpenQuote);
  const [clientName, setClientName] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [quoteDone, setQuoteDone] = useState(false);

  // Compute latest try-on capture
  const tryonGallery = ring?.tryon_gallery || [];
  const latestCapture = tryonGallery.length ? tryonGallery[tryonGallery.length - 1] : null;
  const latestCaptureUrl = latestCapture?.url ? `${BACKEND_URL}${latestCapture.url}` : null;

  useEffect(() => {
    fetchRing();
  }, [ringId]);

  const fetchRing = async () => {
    try {
      setLoading(true);
      const response = await axios.get(`${API}/rings/${ringId}`);
      setRing(response.data);
      setFormData(response.data);
    } catch (error) {
      console.error('Error fetching ring:', error);
      toast.error('Failed to load ring');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdate = async () => {
    try {
      await axios.put(`${API}/rings/${ringId}`, {
        name: formData.name,
        description: formData.description,
        base_price: parseFloat(formData.base_price),
        currency: formData.currency,
        status: formData.status
      });
      toast.success('Ring updated successfully!');
      setEditing(false);
      fetchRing();
    } catch (error) {
      console.error('Error updating ring:', error);
      toast.error('Failed to update ring');
    }
  };

  const handleDelete = async () => {
    try {
      await axios.delete(`${API}/rings/${ringId}`);
      toast.success('Ring deleted successfully!');
      navigate('/');
    } catch (error) {
      console.error('Error deleting ring:', error);
      toast.error('Failed to delete ring');
    }
  };

  const handlePublish = async () => {
    try {
      await axios.put(`${API}/rings/${ringId}`, { status: 'active' });
      toast.success('Ring published successfully!');
      fetchRing();
    } catch (error) {
      console.error('Error publishing ring:', error);
      toast.error('Failed to publish ring');
    }
  };

  const handleArchive = async () => {
    try {
      await axios.put(`${API}/rings/${ringId}`, { status: 'archived' });
      toast.success('Ring archived successfully!');
      fetchRing();
    } catch (error) {
      console.error('Error archiving ring:', error);
      toast.error('Failed to archive ring');
    }
  };

  const handleRequestQuote = async () => {
    if (!sessionId) {
      toast.error('Please complete the try-on experience first!');
      return;
    }

    if (!quoteEmail) {
      toast.error('Please enter your email');
      return;
    }

    try {
      await axios.post(`${API}/quotes`, {
        ring_id: ringId,
        session_id: sessionId,
        email: quoteEmail,
        notes: quoteNotes
      });
      toast.success('Quote request submitted!');
      setQuoteEmail('');
      setQuoteNotes('');
    } catch (error) {
      console.error('Error requesting quote:', error);
      if (error.response?.status === 403) {
        toast.error('Valid session required. Please complete try-on first.');
      } else {
        toast.error('Failed to request quote');
      }
    }
  };

  const handleSave = async () => {
    if (!sessionId) {
      toast.error('Please complete the try-on experience first!');
      return;
    }

    try {
      await axios.post(`${API}/save`, {
        ring_id: ringId,
        session_id: sessionId
      });
      toast.success('Ring saved to favorites!');
    } catch (error) {
      console.error('Error saving ring:', error);
      if (error.response?.status === 403) {
        toast.error('Valid session required. Please complete try-on first.');
      } else {
        toast.error('Failed to save ring');
      }
    }
  };

  const handleShare = async (method) => {
    if (!sessionId) {
      toast.error('Please complete the try-on experience first!');
      return;
    }

    try {
      await axios.post(`${API}/share`, {
        ring_id: ringId,
        session_id: sessionId,
        share_method: method
      });
      toast.success(`Ring shared via ${method}!`);
    } catch (error) {
      console.error('Error sharing ring:', error);
      if (error.response?.status === 403) {
        toast.error('Valid session required. Please complete try-on first.');
      } else {
        toast.error('Failed to share ring');
      }
    }
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'draft':
        return 'bg-yellow-100 text-yellow-800';
      case 'active':
        return 'bg-green-100 text-green-800';
      case 'archived':
        return 'bg-gray-100 text-gray-800';
      default:
        return 'bg-gray-100 text-gray-800';
    }
  };

  // NEW: Auto-attach capture quote submission
  const submitQuote = async () => {
    if (!clientEmail) {
      toast.error("Email required");
      return;
    }
    if (!ring?.id && !ring?._id) {
      toast.error("Ring not loaded");
      return;
    }
    if (!latestCapture?.url) {
      toast.error("Please complete Try-On capture first");
      return;
    }

    setSubmitting(true);
    try {
      const currentRingId = ring.id || ring._id;
      const payload = {
        ring_id: currentRingId,
        client_email: clientEmail,
        client_name: clientName || null,
        client_phone: clientPhone || null,
        notes: notes || null,
        capture_url: latestCapture.url
      };

      const res = await fetch(`${API}/quote-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const t = await res.text();
        throw new Error(t || "Quote request failed");
      }

      setQuoteDone(true);
      toast.success("Quote request submitted!");
    } catch (e) {
      console.error(e);
      toast.error("Could not submit. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-[#050505] via-[#0B0B0B] to-[#111111] flex items-center justify-center">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-2 border-[rgba(200,166,75,0.2)] border-t-[#C8A64B]"></div>
          <p className="mt-4 text-[#A8A8A8]">Loading...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#050505] via-[#0B0B0B] to-[#111111] py-8">
      <div className="container mx-auto px-4 max-w-6xl">
        <Button
          variant="ghost"
          onClick={() => navigate('/')}
          className="mb-6"
          data-testid="back-to-list-btn"
        >
          <ArrowLeft className="w-4 h-4 mr-2" />
          Back to Rings
        </Button>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Left Column - Images */}
          <div className="space-y-4">
            <Card>
              <CardContent className="p-6">
                {ring?.images && ring.images.length > 0 && ring.images[0].ar_png_url ? (
                  <div className="space-y-4">
                    <img
                      src={`${BACKEND_URL}${ring.images[0].ar_png_url}`}
                      alt={ring.name}
                      className="w-full h-96 object-cover rounded-lg"
                      data-testid="ring-main-image"
                    />
                    {ring.images.length > 1 && (
                      <div className="grid grid-cols-4 gap-2">
                        {ring.images.slice(1).map((img, index) => (
                          img.ar_png_url && (
                            <img
                              key={index}
                              src={`${BACKEND_URL}${img.ar_png_url}`}
                              alt={`${ring.name} ${index + 2}`}
                              className="w-full h-20 object-cover rounded cursor-pointer hover:opacity-75"
                            />
                          )
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="h-96 bg-gradient-to-br from-purple-100 to-pink-100 rounded-lg flex items-center justify-center">
                    <p className="text-gray-500">No images uploaded</p>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Try-On Button - PHILEON LUXURY BLACK/GOLD */}
            <Button
              onClick={() => {
                const currentRingId = ring?._id || ring?.id || ringId;
                
                // Get ANY available image URL (don't block if PNG not ready)
                const tryonImageUrlRaw = 
                  ring?.images?.[0]?.ar_png_url ||
                  ring?.tryon_png_url || 
                  ring?.transparent_png_url || 
                  ring?.processed_image_url || 
                  ring?.images?.[0]?.original_url ||
                  ring?.image_url || 
                  ring?.imageUrl;

                if (!currentRingId) {
                  toast.error("Missing ring ID");
                  console.error("[TRY-ON] No ring ID found", { ring, ringId });
                  return;
                }
                
                if (!tryonImageUrlRaw) {
                  toast.error("No ring image available for try-on");
                  console.error("[TRY-ON] No image URL found", { ring });
                  return;
                }

                // Build full URL
                const fullImageUrl = tryonImageUrlRaw.startsWith('http') 
                  ? tryonImageUrlRaw 
                  : `${BACKEND_URL}${tryonImageUrlRaw}`;
                
                // Add cache-bust to prevent stale images
                const tryonImageUrl = `${fullImageUrl}${fullImageUrl.includes('?') ? '&' : '?'}t=${Date.now()}`;

                console.log("[TRY-ON] Preparing navigation:", { 
                  ringId: currentRingId, 
                  imageUrl: tryonImageUrl,
                  rawUrl: tryonImageUrlRaw
                });

                // Clear any stale try-on data
                sessionStorage.removeItem("phileon_tryon_capture");
                sessionStorage.removeItem("phileon_tryon_ringId");
                sessionStorage.removeItem("phileon_tryon_ringImageUrl");

                // Store new try-on data
                sessionStorage.setItem("phileon_tryon_ringId", currentRingId);
                sessionStorage.setItem("phileon_tryon_ringImageUrl", tryonImageUrl);

                // Navigate with explicit params
                const targetUrl = `/rings/${currentRingId}/try-on?ringId=${encodeURIComponent(currentRingId)}&ringImageUrl=${encodeURIComponent(tryonImageUrl)}`;
                console.log("[TRY-ON] Navigating to:", targetUrl);
                
                window.location.href = targetUrl;
              }}
              className="w-full rounded-2xl bg-gradient-to-r from-[#C8A64B] to-[#B08E36] hover:from-[#B08E36] hover:to-[#9A7A2E] text-black font-semibold text-lg py-6 shadow-lg shadow-[rgba(200,166,75,0.3)] transition-all active:scale-[0.98]"
              data-testid="try-on-btn"
            >
              <Camera className="w-5 h-5 mr-2" />
              Try On with AR
            </Button>
          </div>

          {/* Right Column - Details */}
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    {editing ? (
                      <Input
                        value={formData.name}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        className="text-2xl font-bold mb-2"
                        data-testid="edit-name-input"
                      />
                    ) : (
                      <CardTitle className="text-3xl">{ring?.name}</CardTitle>
                    )}
                  </div>
                  <Badge className={getStatusColor(ring?.status)}>
                    {ring?.status}
                  </Badge>
                </div>
                <div className="text-3xl font-bold text-purple-600 mt-2">
                  {editing ? (
                    <div className="flex gap-2">
                      <Input
                        type="number"
                        step="0.01"
                        value={formData.base_price}
                        onChange={(e) => setFormData({ ...formData, base_price: e.target.value })}
                        className="w-32"
                        data-testid="edit-price-input"
                      />
                      <Select
                        value={formData.currency}
                        onValueChange={(value) => setFormData({ ...formData, currency: value })}
                      >
                        <SelectTrigger className="w-24">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="USD">USD</SelectItem>
                          <SelectItem value="CAD">CAD</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  ) : (
                    `${ring?.currency === 'USD' ? '$' : 'CA$'}${ring?.base_price?.toFixed(2)}`
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <Label className="text-lg font-semibold">Description</Label>
                  {editing ? (
                    <Textarea
                      value={formData.description}
                      onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                      rows={4}
                      className="mt-2"
                      data-testid="edit-description-input"
                    />
                  ) : (
                    <p className="text-gray-700 mt-2">{ring?.description}</p>
                  )}
                </div>

                {editing && (
                  <div>
                    <Label>Status</Label>
                    <Select
                      value={formData.status}
                      onValueChange={(value) => setFormData({ ...formData, status: value })}
                    >
                      <SelectTrigger data-testid="edit-status-select">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="draft">Draft</SelectItem>
                        <SelectItem value="active">Active</SelectItem>
                        <SelectItem value="archived">Archived</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {/* Admin Actions */}
                <div className="space-y-2 pt-4 border-t">
                  {editing ? (
                    <div className="flex gap-2">
                      <Button
                        onClick={handleUpdate}
                        className="flex-1 bg-purple-600"
                        data-testid="save-changes-btn"
                      >
                        <Save className="w-4 h-4 mr-2" />
                        Save Changes
                      </Button>
                      <Button
                        onClick={() => {
                          setEditing(false);
                          setFormData(ring);
                        }}
                        variant="outline"
                        className="flex-1"
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex gap-2">
                        <Button
                          onClick={() => setEditing(true)}
                          variant="outline"
                          className="flex-1"
                          data-testid="edit-ring-btn"
                        >
                          <Edit className="w-4 h-4 mr-2" />
                          Edit
                        </Button>
                        <Button
                          onClick={() => navigate(`/rings/${ringId}/upload-images`)}
                          variant="outline"
                          className="flex-1"
                          data-testid="manage-images-btn"
                        >
                          Manage Images
                        </Button>
                      </div>
                      
                      {ring?.status === 'draft' && (
                        <Button
                          onClick={handlePublish}
                          className="w-full bg-green-600 hover:bg-green-700"
                          data-testid="publish-ring-btn"
                        >
                          Publish Ring (Step 3/3)
                        </Button>
                      )}
                      
                      {ring?.status === 'active' && (
                        <Button
                          onClick={handleArchive}
                          variant="outline"
                          className="w-full"
                          data-testid="archive-ring-btn"
                        >
                          Archive Ring
                        </Button>
                      )}

                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button variant="destructive" className="w-full" data-testid="delete-ring-btn">
                            <Trash2 className="w-4 h-4 mr-2" />
                            Delete Ring
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Delete Ring?</AlertDialogTitle>
                            <AlertDialogDescription>
                              This action cannot be undone. This will permanently delete the ring and all associated images.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction onClick={handleDelete} className="bg-red-600">
                              Delete
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Gated Actions */}
            <Card>
              <CardHeader>
                <CardTitle>Actions</CardTitle>
                {!sessionId && (
                  <CardDescription className="flex items-center gap-2 text-yellow-700">
                    <Lock className="w-4 h-4" />
                    Complete try-on to unlock these features
                  </CardDescription>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Save to Favorites */}
                <Button
                  onClick={handleSave}
                  disabled={!sessionId}
                  variant="outline"
                  className="w-full"
                  data-testid="save-favorite-btn"
                >
                  <Heart className="w-4 h-4 mr-2" />
                  Save to Favorites
                  {!sessionId && <Lock className="w-4 h-4 ml-2" />}
                </Button>

                {/* Share */}
                <Button
                  onClick={() => handleShare('link')}
                  disabled={!sessionId}
                  variant="outline"
                  className="w-full"
                  data-testid="share-btn"
                >
                  <Share2 className="w-4 h-4 mr-2" />
                  Share
                  {!sessionId && <Lock className="w-4 h-4 ml-2" />}
                </Button>

                {/* Request Quote */}
                <div className="space-y-2 pt-4 border-t">
                  <Label>Request a Quote</Label>
                  <Input
                    type="email"
                    placeholder="Your email"
                    value={quoteEmail}
                    onChange={(e) => setQuoteEmail(e.target.value)}
                    disabled={!sessionId}
                    data-testid="quote-email-input"
                  />
                  <Textarea
                    placeholder="Additional notes (optional)"
                    value={quoteNotes}
                    onChange={(e) => setQuoteNotes(e.target.value)}
                    disabled={!sessionId}
                    rows={2}
                    data-testid="quote-notes-input"
                  />
                  <Button
                    onClick={handleRequestQuote}
                    disabled={!sessionId}
                    className="w-full bg-purple-600"
                    data-testid="request-quote-btn"
                  >
                    <Mail className="w-4 h-4 mr-2" />
                    Request Quote
                    {!sessionId && <Lock className="w-4 h-4 ml-2" />}
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Try-On Gallery Section - BLACK/GOLD */}
            <Card className="bg-[#101013] border border-white/10">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-white">Try-On Gallery</CardTitle>
                  <Button
                    onClick={() => {
                      const currentRingId = ring?._id || ring?.id || ringId;
                      const tryonImageUrlRaw = 
                        ring?.images?.[0]?.ar_png_url ||
                        ring?.tryon_png_url || 
                        ring?.transparent_png_url || 
                        ring?.processed_image_url || 
                        ring?.images?.[0]?.original_url ||
                        ring?.image_url || 
                        ring?.imageUrl;

                      if (!tryonImageUrlRaw) {
                        toast.error("No ring image available for try-on");
                        return;
                      }

                      const fullImageUrl = tryonImageUrlRaw.startsWith('http') 
                        ? tryonImageUrlRaw 
                        : `${BACKEND_URL}${tryonImageUrlRaw}`;
                      
                      const tryonImageUrl = `${fullImageUrl}${fullImageUrl.includes('?') ? '&' : '?'}t=${Date.now()}`;

                      sessionStorage.removeItem("phileon_tryon_capture");
                      sessionStorage.removeItem("phileon_tryon_ringId");
                      sessionStorage.removeItem("phileon_tryon_ringImageUrl");

                      sessionStorage.setItem("phileon_tryon_ringId", currentRingId);
                      sessionStorage.setItem("phileon_tryon_ringImageUrl", tryonImageUrl);

                      window.location.href = `/rings/${currentRingId}/try-on?ringId=${encodeURIComponent(currentRingId)}&ringImageUrl=${encodeURIComponent(tryonImageUrl)}`;
                    }}
                    className="bg-[#C9A227] hover:bg-[#B08E36] text-black"
                  >
                    <Camera className="w-4 h-4 mr-2" />
                    Try On
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {latestCaptureUrl ? (
                  <div className="space-y-4">
                    <div className="bg-black/40 border border-white/10 rounded-2xl p-3">
                      <div className="text-sm text-white/70 mb-2">Latest capture</div>
                      <img
                        src={latestCaptureUrl}
                        alt="Try-on capture"
                        className="w-full rounded-xl border border-white/10"
                      />
                    </div>

                    {tryonGallery.length > 1 && (
                      <div className="flex gap-3 overflow-x-auto pb-2">
                        {tryonGallery.slice().reverse().map((c) => (
                          <img
                            key={c.id}
                            src={`${BACKEND_URL}${c.url}`}
                            className="h-20 w-20 rounded-xl border border-white/10 object-cover flex-shrink-0"
                            alt="capture"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="bg-black/40 border border-white/10 rounded-2xl p-4 text-white/70 text-center">
                    No try-on captures yet. Tap <span className="text-[#C9A227] font-semibold">Try On</span> to start.
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Quote Panel - BLACK/GOLD */}
            {showQuote && (
              <Card className="bg-[#101013] border border-white/10">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-[#C9A227] font-semibold tracking-[.15em] text-xs">PHILEON</div>
                      <CardTitle className="text-white mt-1">Request a Quote</CardTitle>
                      <CardDescription className="text-white/70">
                        We'll email you a receipt and follow up fast.
                      </CardDescription>
                    </div>
                    <Button
                      variant="outline"
                      onClick={() => setShowQuote(false)}
                      className="border-white/15 text-white/80"
                    >
                      Close
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  {quoteDone ? (
                    <div className="bg-black/40 border border-[#C9A227]/30 rounded-2xl p-4">
                      <div className="text-[#C9A227] font-semibold">Submitted ✅</div>
                      <div className="text-white/80 mt-1 text-sm">
                        Receipt sent to the client. Lead sent to Phileon inbox.
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid md:grid-cols-2 gap-3">
                        <Input
                          className="bg-black/40 border-white/10 text-white"
                          placeholder="Client name (optional)"
                          value={clientName}
                          onChange={(e) => setClientName(e.target.value)}
                        />
                        <Input
                          type="email"
                          className="bg-black/40 border-white/10 text-white"
                          placeholder="Client email (required)"
                          value={clientEmail}
                          onChange={(e) => setClientEmail(e.target.value)}
                        />
                      </div>

                      <Input
                        className="bg-black/40 border-white/10 text-white"
                        placeholder="Phone (optional)"
                        value={clientPhone}
                        onChange={(e) => setClientPhone(e.target.value)}
                      />

                      <Textarea
                        className="bg-black/40 border-white/10 text-white min-h-[110px]"
                        placeholder="Notes (optional) — size changes, budget, timeline, anything."
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                      />

                      <Button
                        onClick={submitQuote}
                        disabled={submitting}
                        className="w-full bg-[#C9A227] hover:bg-[#B08E36] text-black font-semibold"
                      >
                        {submitting ? "Submitting…" : "Submit Quote Request"}
                      </Button>

                      {!latestCapture?.url && (
                        <div className="text-xs text-white/60 text-center">
                          Tip: Capture a Try-On first so the request includes the photo.
                        </div>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {!showQuote && (
              <Button
                onClick={() => setShowQuote(true)}
                className="w-full bg-[#C9A227] hover:bg-[#B08E36] text-black font-semibold"
              >
                Request a Quote
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default RingDetail;
