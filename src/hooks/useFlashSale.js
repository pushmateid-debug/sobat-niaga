import { useEffect, useState } from 'react';
import { onValue, ref } from 'firebase/database';
import { db } from '../config/firebase';

export function useFlashSale() {
  const [event, setEvent] = useState(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const unsubscribe = onValue(ref(db, 'admin/flashDeal'), snapshot => setEvent(snapshot.val()));
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => { unsubscribe(); clearInterval(timer); };
  }, []);
  return { event, now };
}
