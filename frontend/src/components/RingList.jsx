import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { API } from '../config';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './ui/card';
import { Badge } from './ui/badge';
import { Plus, Eye, Gem } from 'lucide-react';
import { toast } from 'sonner';
import { BACKEND_URL } from '../config';

const RingList = () => {
  const [rings, setRings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const navigate = useNavigate();

  useEffect(() => {
    fetchRings();
  }, [filter]);

  const fetchRings = async () => {
    try {
      setLoading(true);
      const params = filter !== 'all' ? { status: filter } : {};
      const response = await axios.get(`${API}/rings`, { params });
      setRings(response.data);
    } catch (error) {
      console.error('Error fetching rings:', error);
      toast.error('Failed to load rings');
    } finally {
      setLoading(false);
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

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-50 to-pink-50">
      {/* Header */}
      <div className="bg-white shadow-sm border-b">
        <div className="container mx-auto px-4 py-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Gem className="w-8 h-8 text-purple-600" />
              <div>
                <h1 className="text-3xl font-bold text-gray-900">Phileon Rings</h1>
                <p className="text-gray-600">Virtual Try-On Experience</p>
              </div>
            </div>
            <Button
              data-testid="create-ring-btn"
              onClick={() => navigate('/rings/create')}
              className="bg-purple-600 hover:bg-purple-700"
            >
              <Plus className="w-4 h-4 mr-2" />
              Create Ring
            </Button>
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="container mx-auto px-4 py-6">
        <div className="flex gap-2 mb-6">
          {['all', 'draft', 'active', 'archived'].map((status) => (
            <Button
              key={status}
              variant={filter === status ? 'default' : 'outline'}
              onClick={() => setFilter(status)}
              data-testid={`filter-${status}-btn`}
              className={filter === status ? 'bg-purple-600' : ''}
            >
              {status.charAt(0).toUpperCase() + status.slice(1)}
            </Button>
          ))}
        </div>

        {/* Ring Grid */}
        {loading ? (
          <div className="text-center py-12">
            <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-purple-600"></div>
            <p className="mt-4 text-gray-600">Loading rings...</p>
          </div>
        ) : rings.length === 0 ? (
          <div className="text-center py-12" data-testid="no-rings-message">
            <Gem className="w-16 h-16 mx-auto text-gray-300 mb-4" />
            <h3 className="text-xl font-semibold text-gray-700 mb-2">No rings found</h3>
            <p className="text-gray-500 mb-6">Create your first ring to get started</p>
            <Button
              onClick={() => navigate('/rings/create')}
              className="bg-purple-600 hover:bg-purple-700"
            >
              <Plus className="w-4 h-4 mr-2" />
              Create Ring
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {rings.map((ring) => (
              <Card
                key={ring.id}
                className="overflow-hidden hover:shadow-lg transition-shadow cursor-pointer"
                data-testid={`ring-card-${ring.id}`}
              >
                <div
                  className="h-48 bg-gradient-to-br from-purple-100 to-pink-100 flex items-center justify-center"
                  onClick={() => navigate(`/rings/${ring.id}`)}
                >
                  {ring.images && ring.images.length > 0 && ring.images[0].ar_png_url ? (
                    <img
                      src={`${BACKEND_URL}${ring.images[0].ar_png_url}`}
                      alt={ring.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Gem className="w-20 h-20 text-purple-300" />
                  )}
                </div>
                <CardHeader onClick={() => navigate(`/rings/${ring.id}`)}>
                  <div className="flex items-start justify-between">
                    <CardTitle className="text-lg">{ring.name}</CardTitle>
                    <Badge className={getStatusColor(ring.status)}>
                      {ring.status}
                    </Badge>
                  </div>
                  <CardDescription className="line-clamp-2">
                    {ring.description}
                  </CardDescription>
                </CardHeader>
                <CardContent onClick={() => navigate(`/rings/${ring.id}`)}>
                  <p className="text-2xl font-bold text-purple-600">
                    {ring.currency === 'USD' ? '$' : 'CA$'}{ring.base_price.toFixed(2)}
                  </p>
                </CardContent>
                <CardFooter className="flex gap-2">
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={() => navigate(`/rings/${ring.id}`)}
                    data-testid={`view-ring-${ring.id}-btn`}
                  >
                    <Eye className="w-4 h-4 mr-2" />
                    View
                  </Button>
                </CardFooter>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default RingList;
