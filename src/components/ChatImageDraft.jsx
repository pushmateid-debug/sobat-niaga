import React, { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import TrengdiIcon from './TrengdiIcons';

export function useChatImageDraft() {
  const [file, setFile] = useState(null);
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!file) { setUrl(''); return undefined; }
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  const clear = useCallback(() => setFile(null), []);
  return { file, url, select: setFile, clear };
}

export function ChatImagePreview({ draft, disabled = false }) {
  if (!draft.url) return null;
  return (
    <div className="relative mb-2 w-fit rounded-xl border border-sky-500/40 bg-sky-500/5 p-1">
      <img src={draft.url} alt="Pratinjau foto sebelum dikirim" className="h-20 w-20 rounded-lg object-cover" />
      <button type="button" disabled={disabled} onClick={draft.clear} aria-label="Batalkan foto"
        className="absolute -right-2 -top-2 rounded-full bg-slate-800 p-1 text-white shadow">
        <X size={14} />
      </button>
    </div>
  );
}

export function ChatSendIcon({ size = 20 }) {
  return <TrengdiIcon name="share" size={size} />;
}
