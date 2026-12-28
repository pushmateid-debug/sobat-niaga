import React, { useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import TrengdiIcon from './TrengdiIcons';

export default function ChatAttachmentMenu({ onFile, disabled = false, dark = false }) {
  const [open, setOpen] = useState(false);
  const camera = useRef(null);
  const gallery = useRef(null);
  const selected = event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) onFile(file);
  };
  return (
    <div className="relative shrink-0" onKeyDown={event => { if (event.key === 'Escape') setOpen(false); }}>
      <input ref={camera} type="file" accept="image/*" capture="environment" onChange={selected} className="hidden" />
      <input ref={gallery} type="file" accept="image/jpeg,image/png,image/webp" onChange={selected} className="hidden" />
      <button type="button" disabled={disabled} aria-label="Lampiran" aria-expanded={open}
        onClick={() => setOpen(value => !value)} className="rounded-full p-2 text-sky-500 disabled:opacity-50">
        <Plus size={20} />
      </button>
      {open && <div className={`absolute bottom-full left-0 z-50 mb-2 min-w-32 rounded-xl border p-1 shadow-lg ${dark ? 'border-slate-700 bg-slate-800 text-white' : 'border-gray-200 bg-white text-gray-800'}`}>
        {[['camera', 'Camera', camera], ['gallery', 'Galeri', gallery]].map(([icon, label, input]) =>
          <button key={icon} type="button" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-sky-500/10"
            onClick={() => { setOpen(false); input.current?.click(); }}>
            <TrengdiIcon name={icon} size={20} />{label}
          </button>)}
      </div>}
    </div>
  );
}
