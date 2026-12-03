import React, { useState } from 'react';
import { Bot, Send, ShieldCheck, User } from 'lucide-react';
import { auth, db } from '../config/firebase';
import { get, ref, update } from 'firebase/database';

const SecurityAssistant = ({ isDarkMode }) => {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const shell = isDarkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-gray-200 text-slate-800';

  const send = async (event) => {
    event.preventDefault();
    const message = input.trim();
    if (!message || loading) return;
    const next = [...messages, { role: 'user', text: message }];
    setMessages(next);
    setInput('');
    setLoading(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Sesi admin sudah berakhir. Silakan masuk kembali.');
      const uid = auth.currentUser.uid;
      const [settings, privateKey] = await Promise.all([
        get(ref(db, `users/${uid}/aiSettings`)).catch(() => null),
        get(ref(db, `private_ai_keys/${uid}`)).catch(() => null),
      ]);
      const legacyKey = settings?.val()?.apiKey || '';
      const apiKey = (privateKey?.val()?.apiKey || localStorage.getItem(`sobatniaga_gemini_${uid}`) || legacyKey || '').trim();
      if (legacyKey) {
        await update(ref(db, `private_ai_keys/${uid}`), { apiKey }).catch(() => {});
        await update(ref(db, `users/${uid}/aiSettings`), { apiKey: null }).catch(() => {});
      }
      const response = await fetch('/api/security-chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          message,
          apiKey,
          history: messages
            .filter((item) => !item.isError)
            .slice(-12)
            .map(({ role, text }) => ({ role: role === 'assistant' ? 'model' : 'user', text })),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'AI keamanan belum dapat menjawab.');
      setMessages([...next, { role: 'assistant', text: data.reply }]);
    } catch (error) {
      setMessages([...next, { role: 'assistant', isError: true, text: error.message || 'AI keamanan belum dapat menjawab.' }]);
    } finally { setLoading(false); }
  };

  return <section className={`h-[calc(100dvh-100px)] max-w-5xl mx-auto rounded-2xl border flex flex-col overflow-hidden ${shell}`}>
    <header className={`p-5 border-b flex gap-3 items-center ${isDarkMode ? 'border-slate-700' : 'border-gray-100'}`}>
      <span className="p-3 rounded-xl bg-emerald-600 text-white"><ShieldCheck size={22} /></span>
      <div><h2 className="font-black">SobatNiaga Security Assistant</h2><p className="text-xs opacity-60">Analisis dan saran keamanan untuk admin</p></div>
    </header>
    <div className="px-5 py-3 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs">AI memberi rekomendasi saja. Ia tidak dapat memindai sistem atau menerapkan perbaikan otomatis; tinjau dan uji perubahan sebelum rilis.</div>
    <div className="flex-1 overflow-y-auto p-5 space-y-3">
      {!messages.length && <div className="h-full min-h-48 flex flex-col items-center justify-center text-center opacity-60"><Bot size={42} className="mb-3" /><p className="font-semibold">Tanyakan cara menilai risiko atau menangani insiden.</p><p className="text-xs mt-1">Jangan kirim API key, kata sandi, token, atau data pelanggan.</p></div>}
      {messages.map((item, index) => <div key={index} className={`flex ${item.role === 'user' ? 'justify-end' : 'justify-start'}`}><div className={`max-w-[85%] flex gap-2 rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap ${item.role === 'user' ? 'bg-sky-600 text-white' : (isDarkMode ? 'bg-slate-900' : 'bg-gray-100')}`}>
        {item.role === 'assistant' ? <Bot size={16} className="mt-0.5 shrink-0" /> : <User size={16} className="mt-0.5 shrink-0" />}<span>{item.text}</span>
      </div></div>)}
      {loading && <p className="text-xs opacity-60 animate-pulse">Sedang menyiapkan saran...</p>}
    </div>
    <form onSubmit={send} className={`p-4 border-t flex gap-2 ${isDarkMode ? 'border-slate-700' : 'border-gray-100'}`}>
      <input value={input} onChange={(event) => setInput(event.target.value)} maxLength={4000} placeholder="Tanyakan tentang keamanan situs..." className={`flex-1 rounded-full border px-4 py-3 outline-none text-sm ${isDarkMode ? 'bg-slate-900 border-slate-700' : 'bg-gray-50 border-gray-200'}`} />
      <button disabled={!input.trim() || loading} className="p-3 rounded-full bg-emerald-600 text-white disabled:opacity-40" aria-label="Kirim"><Send size={18} /></button>
    </form>
  </section>;
};

export default SecurityAssistant;
