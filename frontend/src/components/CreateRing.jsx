import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { API } from '../config';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { ArrowLeft, Save } from 'lucide-react';
import { toast } from 'sonner';

const CreateRing = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  
  // LocalStorage helpers
  const safeLSGet = (k, fallback) => {
    try { return localStorage.getItem(k) ?? fallback; } catch { return fallback; }
  };
  const safeLSSet = (k, v) => {
    try { localStorage.setItem(k, v); } catch {}
  };

  const [formData, setFormData] = useState({
    name: '',
    description: '',
    base_price: '',
    currency: 'USD',
    // AR Try-On Defaults
    default_hand: safeLSGet("phileon_hand", "right"),
    default_finger: safeLSGet("phileon_finger", "ring"),
    default_ring_size_us: parseFloat(safeLSGet("phileon_ring_size_us", "10")),
    default_finetune_pct: parseFloat(safeLSGet("phileon_ring_finetune", "0"))
  });

  const HANDS = ["left", "right"];
  const FINGERS = ["thumb", "index", "middle", "ring", "pinky"];
  const SIZE_OPTIONS = [4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12, 12.5, 13, 13.5, 14];

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    if (!formData.name || !formData.description || !formData.base_price) {
      toast.error('Please fill in all required fields');
      return;
    }

    try {
      setLoading(true);
      
      // Save AR defaults to localStorage
      safeLSSet("phileon_hand", formData.default_hand);
      safeLSSet("phileon_finger", formData.default_finger);
      safeLSSet("phileon_ring_size_us", String(formData.default_ring_size_us));
      safeLSSet("phileon_ring_finetune", String(formData.default_finetune_pct));
      
      const response = await axios.post(`${API}/rings`, {
        ...formData,
        base_price: parseFloat(formData.base_price)
      });
      
      toast.success('Ring created successfully!');
      // Redirect to upload images
      navigate(`/rings/${response.data.id}/upload-images`);
    } catch (error) {
      console.error('Error creating ring:', error);
      toast.error('Failed to create ring');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-50 to-pink-50 py-8">
      <div className="container mx-auto px-4 max-w-2xl">
        <Button
          variant="ghost"
          onClick={() => navigate('/')}
          className="mb-6"
          data-testid="back-to-list-btn"
        >
          <ArrowLeft className="w-4 h-4 mr-2" />
          Back to Rings
        </Button>

        <Card>
          <CardHeader>
            <CardTitle className="text-2xl">Create New Ring</CardTitle>
            <CardDescription>
              Step 1 of 3: Enter ring details (Draft status)
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-6">
              {/* Basic Info */}
              <div className="space-y-2">
                <Label htmlFor="name" className="text-gray-900 font-medium">Ring Name *</Label>
                <Input
                  id="name"
                  data-testid="ring-name-input"
                  placeholder="e.g., Diamond Solitaire"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="text-gray-900 placeholder:text-gray-400"
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="description" className="text-gray-900 font-medium">Description *</Label>
                <Textarea
                  id="description"
                  data-testid="ring-description-input"
                  placeholder="Describe the ring design, materials, features..."
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  rows={4}
                  className="text-gray-900 placeholder:text-gray-400"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="price" className="text-gray-900 font-medium">Base Price *</Label>
                  <Input
                    id="price"
                    data-testid="ring-price-input"
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={formData.base_price}
                    onChange={(e) => setFormData({ ...formData, base_price: e.target.value })}
                    className="text-gray-900 placeholder:text-gray-400"
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="currency" className="text-gray-900 font-medium">Currency *</Label>
                  <Select
                    value={formData.currency}
                    onValueChange={(value) => setFormData({ ...formData, currency: value })}
                  >
                    <SelectTrigger data-testid="ring-currency-select" className="text-gray-900">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="USD">USD ($)</SelectItem>
                      <SelectItem value="CAD">CAD (CA$)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* AR Try-On Defaults */}
              <div className="mt-6 pt-6 border-t border-gray-200">
                <div className="mb-4">
                  <h3 className="text-lg font-semibold text-gray-900">AR Try-On Defaults</h3>
                  <p className="text-sm text-gray-600 mt-1">
                    Set default hand, finger, and sizing for the AR experience
                  </p>
                </div>

                {/* Hand */}
                <div className="space-y-2 mb-4">
                  <Label className="text-gray-900 font-medium">Default Hand</Label>
                  <div className="grid grid-cols-2 gap-2">
                    {HANDS.map(h => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => setFormData({ ...formData, default_hand: h })}
                        className={`rounded-lg px-4 py-3 font-medium transition ${
                          formData.default_hand === h
                            ? "bg-purple-600 text-white"
                            : "bg-gray-100 text-gray-900 hover:bg-gray-200"
                        }`}
                      >
                        {h === "left" ? "👈 Left" : "Right 👉"}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Finger */}
                <div className="space-y-2 mb-4">
                  <Label className="text-gray-900 font-medium">Default Finger</Label>
                  <div className="grid grid-cols-3 gap-2">
                    {FINGERS.map(f => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setFormData({ ...formData, default_finger: f })}
                        className={`rounded-lg px-3 py-2 text-sm font-medium capitalize transition ${
                          formData.default_finger === f
                            ? "bg-purple-600 text-white"
                            : "bg-gray-100 text-gray-900 hover:bg-gray-200"
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Ring Size */}
                <div className="space-y-2 mb-4">
                  <Label htmlFor="default_ring_size" className="text-gray-900 font-medium">Default US Ring Size</Label>
                  <Select
                    value={String(formData.default_ring_size_us)}
                    onValueChange={(value) => setFormData({ ...formData, default_ring_size_us: parseFloat(value) })}
                  >
                    <SelectTrigger className="text-gray-900">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SIZE_OPTIONS.map(s => (
                        <SelectItem key={s} value={String(s)}>
                          US {s}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Fine Tune */}
                <div className="space-y-2">
                  <Label className="text-gray-900 font-medium">
                    Default Fine-tune: <span className="text-purple-600">{formData.default_finetune_pct}%</span>
                  </Label>
                  <input
                    type="range"
                    min={-20}
                    max={20}
                    step={1}
                    value={formData.default_finetune_pct}
                    onChange={(e) => setFormData({ ...formData, default_finetune_pct: parseFloat(e.target.value) })}
                    className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-purple-600"
                  />
                  <div className="flex justify-between text-xs text-gray-500">
                    <span>Tighter</span>
                    <span>Looser</span>
                  </div>
                </div>
              </div>

              <div className="flex gap-3 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => navigate('/')}
                  className="flex-1"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={loading}
                  className="flex-1 bg-purple-600 hover:bg-purple-700 text-white"
                  data-testid="create-ring-submit-btn"
                >
                  {loading ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                      Creating...
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4 mr-2" />
                      Create Ring
                    </>
                  )}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default CreateRing;
