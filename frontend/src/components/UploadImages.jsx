import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { API } from '../config';

export default function UploadImages() {
  const { ringId } = useParams();
  const navigate = useNavigate();

  const [files, setFiles] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  const handleSelect = (e) => {
    setFiles(Array.from(e.target.files || []));
    setError("");
  };

  const handleUpload = async () => {
    if (!files.length) {
      setError("Please select at least one image.");
      return;
    }

    setUploading(true);
    setError("");

    try {
      const formData = new FormData();
      files.forEach((file) => formData.append("files", file));

      const res = await fetch(`${API}/rings/${ringId}/images`, {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const txt = await res.text();
        throw new Error(txt || "Upload failed");
      }

      // Success - navigate to ring detail
      navigate(`/rings/${ringId}`);
    } catch (err) {
      setError(err.message || "Upload error");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-50 to-pink-50 flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-lg">
        <button
          onClick={() => navigate(`/rings/${ringId}`)}
          className="mb-4 text-sm text-gray-600 hover:text-gray-900"
        >
          ← Back to Ring
        </button>

        <h1 className="mb-2 text-xl font-bold">Upload Ring Images</h1>

        <p className="mb-4 text-sm text-gray-600">
          Upload any ring photo. Backgrounds are removed automatically using AI.
        </p>

        <div className="mb-4 rounded-lg bg-blue-50 p-3">
          <p className="text-sm font-semibold text-blue-900">✨ Automatic Processing:</p>
          <ul className="mt-1 text-sm text-blue-800 list-disc list-inside">
            <li>Accepts JPG, PNG, HEIC, WebP</li>
            <li>AI removes backgrounds automatically</li>
            <li>Ready for AR try-on in seconds</li>
          </ul>
        </div>

        <input
          type="file"
          accept="image/*"
          multiple
          onChange={handleSelect}
          className="mb-4 w-full rounded-lg border border-gray-300 p-2"
        />

        {files.length > 0 && (
          <p className="mb-3 text-sm text-gray-600">
            {files.length} file(s) selected
          </p>
        )}

        {error && (
          <div className="mb-3 rounded-lg bg-red-100 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <button
          onClick={handleUpload}
          disabled={uploading || files.length === 0}
          className={`w-full rounded-xl px-4 py-3 text-white font-semibold transition-colors ${
            uploading || files.length === 0
              ? "bg-purple-300 cursor-not-allowed"
              : "bg-purple-600 hover:bg-purple-700"
          }`}
        >
          {uploading ? "Processing & Removing Backgrounds…" : "Upload & Continue"}
        </button>

        <p className="mt-3 text-xs text-gray-500 text-center">
          Processing takes 2-5 seconds per image
        </p>
      </div>
    </div>
  );
}
