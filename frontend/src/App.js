import React, { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, useNavigate } from 'react-router-dom';
import axios from 'axios';
import '@/App.css';
import RingList from './components/RingList';
import RingDetail from './components/RingDetail';
import CreateRing from './components/CreateRing';
import UploadImages from './components/UploadImages';
import TryOnWeb from './components/TryOnWeb';
import { Toaster } from './components/ui/sonner';
import { toast } from 'sonner';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
export const API = `${BACKEND_URL}/api`;

// Global session context
export const SessionContext = React.createContext({
  sessionId: null,
  setSessionId: () => {}
});

function App() {
  const [sessionId, setSessionId] = useState(null);

  // Check for existing session in localStorage
  useEffect(() => {
    const storedSessionId = localStorage.getItem('phileon_session_id');
    if (storedSessionId) {
      setSessionId(storedSessionId);
    }
  }, []);

  // Save session to localStorage when it changes
  useEffect(() => {
    if (sessionId) {
      localStorage.setItem('phileon_session_id', sessionId);
    }
  }, [sessionId]);

  return (
    <SessionContext.Provider value={{ sessionId, setSessionId }}>
      <div className="App min-h-screen bg-gray-50">
        <Toaster position="top-right" />
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<RingList />} />
            <Route path="/rings/create" element={<CreateRing />} />
            <Route path="/rings/:ringId" element={<RingDetail />} />
            <Route path="/rings/:ringId/upload-images" element={<UploadImages />} />
            <Route path="/rings/:ringId/try-on" element={<TryOnWeb />} />
          </Routes>
        </BrowserRouter>
      </div>
    </SessionContext.Provider>
  );
}

export default App;
