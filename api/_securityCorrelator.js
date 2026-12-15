const THREAT_FAMILIES = [
  {
    family: 'Injection / Active Payload Probe',
    match: /xss|script|html|inject|unsafe_input|sql|nosql|ssti|php|eval/i,
    nextTargets: ['/api/ai-chat', '/api/product-share', 'SearchPage / Input Produk'],
  },
  {
    family: 'Authentication & Privilege Escalation Probe',
    match: /auth|token|forbidden|admin|privilege|role|401|403|credential|brute/i,
    nextTargets: ['/api/security-chat', '/api/cloudinary-signature', 'AdminDashboard / RTDB admin'],
  },
  {
    family: 'API Abuse / Rate Burst',
    match: /rate|burst|quota|429|flood|oversize|payload/i,
    nextTargets: ['/api/ai-chat', '/api/image-upload', '/api/cloudinary-signature'],
  },
  {
    family: 'Upload / Malware Screening Event',
    match: /upload|malware|clamav|sharp|mime|file|traversal/i,
    nextTargets: ['/api/image-upload', '/api/cloudinary-signature', 'Storage niagago_chats'],
  },
  {
    family: 'E-Commerce / Transaction Tampering',
    match: /price|harga|stock|stok|order|payment|pembayaran|refund|ongkir|driver/i,
    nextTargets: ['RTDB products', 'Firestore ojek_orders', 'Cloud Function settleOrder'],
  },
];

const classifyThreatFamily = (event) => {
  const combined = `${event?.type || ''} ${event?.evidence || ''} ${event?.endpoint || ''}`;
  for (const item of THREAT_FAMILIES) {
    if (item.match.test(combined)) return item;
  }
  return {
    family: 'Anomali / Validasi Input',
    nextTargets: [event?.endpoint || '/api'],
  };
};

const severityWeight = (sev) => (
  sev === 'Critical' ? 4 : sev === 'High' ? 3 : sev === 'Medium' ? 2 : 1
);

const correlateSecurityEvents = (rawEvents = [], intelHistory = []) => {
  const events = (Array.isArray(rawEvents) ? rawEvents : [])
    .filter((ev) => ev && ev.timestamp)
    .map((ev) => {
      const classification = classifyThreatFamily(ev);
      return {
        ...ev,
        family: classification.family,
        candidateNextTargets: classification.nextTargets,
      };
    })
    .sort((a, b) => a.timestamp - b.timestamp);

  if (events.length === 0) {
    return {
      analyzedAt: Date.now(),
      totalEvents: 0,
      clusters: [],
      timeline: [],
      behavioralShifts: [],
      intelMatches: [],
      likelyNextTargets: [],
      alertsSummary: { critical: 0, high: 0, medium: 0, low: 0 },
      conclusion: 'Belum ada event keamanan yang tercatat. Tidak ada indikasi serangan aktif pada data yang tersedia.',
    };
  }

  const byActor = new Map();
  for (const ev of events) {
    const actorKey = ev.actorUid || ev.sourceIpHash || ev.actorLabel || 'anon';
    if (!byActor.has(actorKey)) byActor.set(actorKey, []);
    byActor.get(actorKey).push(ev);
  }

  const clusters = [];
  const behavioralShifts = [];
  const nextTargetScores = new Map();

  for (const [actorKey, actorEvents] of byActor.entries()) {
    const families = [...new Set(actorEvents.map((e) => e.family))];
    const endpoints = [...new Set(actorEvents.map((e) => e.endpoint).filter(Boolean))];
    const firstTs = actorEvents[0].timestamp;
    const lastTs = actorEvents[actorEvents.length - 1].timestamp;
    const windowMs = Math.max(1000, lastTs - firstTs);
    const maxWeight = Math.max(...actorEvents.map((e) => severityWeight(e.severity)));
    const isMultiVector = families.length >= 2 || endpoints.length >= 2;
    const isBurst = actorEvents.length >= 4 && windowMs <= 5 * 60 * 1000;

    let clusterRisk = maxWeight === 4 ? 'Critical' : maxWeight === 3 ? 'High' : maxWeight === 2 ? 'Medium' : 'Low';
    if ((isMultiVector || isBurst) && clusterRisk === 'Medium') clusterRisk = 'High';
    if (isMultiVector && isBurst && maxWeight >= 3) clusterRisk = 'Critical';

    const reasons = [];
    if (isBurst) reasons.push(`${actorEvents.length} event dalam ${Math.round(windowMs / 1000)} detik (pola burst)`);
    if (isMultiVector) reasons.push(`menyentuh ${families.length} kategori ancaman di ${endpoints.length} endpoint`);
    if (!isBurst && !isMultiVector) reasons.push(`${actorEvents.length} event pada ${endpoints[0] || 'endpoint aplikasi'}`);

    const lastFamily = actorEvents[actorEvents.length - 1].family;
    const lastCandidates = actorEvents[actorEvents.length - 1].candidateNextTargets || [];
    for (const target of lastCandidates) {
      if (!endpoints.includes(target)) {
        nextTargetScores.set(target, (nextTargetScores.get(target) || 0) + (isMultiVector ? 2 : 1));
      }
    }

    if (families.length >= 2) {
      behavioralShifts.push({
        actorKey,
        actorLabel: actorEvents[0].actorLabel || actorKey,
        progression: families.join(' -> '),
        detail: `Perubahan perilaku teramati dari ${actorEvents[0].family} ke ${lastFamily} pada ${endpoints.join(', ')}.`,
      });
    }

    clusters.push({
      id: `cluster-${actorKey}-${lastTs}`,
      actorKey,
      actorLabel: actorEvents[0].actorLabel || actorKey,
      actorUid: actorEvents.find((e) => e.actorUid)?.actorUid || null,
      sourceIpMasked: actorEvents.find((e) => e.sourceIpMasked && e.sourceIpMasked !== 'tidak tersedia')?.sourceIpMasked || 'tidak tersedia',
      riskLevel: clusterRisk,
      eventCount: actorEvents.length,
      families,
      endpoints,
      firstSeen: firstTs,
      lastSeen: lastTs,
      likelyIntent: families.includes('Authentication & Privilege Escalation Probe')
        ? 'Kemungkinan mencoba akses tidak sah / eskalasi hak akses admin.'
        : families.includes('Injection / Active Payload Probe')
          ? 'Kemungkinan menguji celah injeksi skrip atau prompt/input berbahaya.'
          : families.includes('E-Commerce / Transaction Tampering')
            ? 'Kemungkinan menguji manipulasi data produk, tarif, atau pesanan.'
            : 'Kemungkinan probing berulang atau penyalahgunaan kuota API.',
      evidenceReasoning: `Dinilai mencurigakan karena: ${reasons.join('; ')}.`,
      sampleEvidences: actorEvents.slice(-3).map((e) => e.evidence).filter(Boolean),
    });
  }

  clusters.sort((a, b) => severityWeight(b.riskLevel) - severityWeight(a.riskLevel) || b.lastSeen - a.lastSeen);

  const intelMatches = [];
  const verifiedIntel = (Array.isArray(intelHistory) ? intelHistory : []).filter((item) => item && (item.signature || item.pattern));
  for (const intel of verifiedIntel) {
    const sig = String(intel.signature || intel.pattern || '').toLowerCase();
    if (!sig) continue;
    const matchingEvents = events.filter((e) => (
      `${e.type} ${e.family} ${e.endpoint} ${e.evidence}`.toLowerCase().includes(sig)
    ));
    if (matchingEvents.length > 0) {
      intelMatches.push({
        intelId: intel.id || sig,
        title: intel.title || intel.signature,
        verified: Boolean(intel.verifiedByAdmin),
        matchedCount: matchingEvents.length,
        similarityNote: `Cocok dengan riwayat signature "${intel.signature}" pada ${[...new Set(matchingEvents.map((m) => m.endpoint))].join(', ')}.`,
        differenceNote: matchingEvents.some((m) => intel.endpoint && m.endpoint !== intel.endpoint)
          ? `Perbedaan: kini menyasar endpoint baru (${[...new Set(matchingEvents.map((m) => m.endpoint))].join(', ')}) dibanding insiden awal (${intel.endpoint}).`
          : 'Menyasar endpoint yang sama seperti insiden sebelumnya.',
        previousSolution: intel.solution || 'Belum ada solusi terdokumentasi.',
      });
    }
  }

  const timeline = events.slice(-25).map((e) => ({
    id: e.id,
    timestamp: e.timestamp,
    severity: e.severity,
    family: e.family,
    endpoint: e.endpoint,
    actorLabel: e.actorLabel || e.actorUid || 'anon',
    evidence: e.evidence,
    actionTaken: e.actionTaken || 'Dicatat',
  }));

  const likelyNextTargets = [...nextTargetScores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([target, score]) => ({
      target,
      basis: `Berdasarkan pola progresi ancaman terbaru (skor korelasi ${score}; bersifat indikatif, bukan prediksi mutlak).`,
    }));

  const autoResponses = clusters
    .filter((cluster) => cluster.actorUid && (cluster.riskLevel === 'Critical' || cluster.riskLevel === 'High'))
    .map((cluster) => ({
      type: 'blocklist',
      actorUid: cluster.actorUid,
      actorLabel: cluster.actorLabel,
      riskLevel: cluster.riskLevel,
      reason: `Korelasi otomatis: ${cluster.evidenceReasoning}`,
      ttlHours: cluster.riskLevel === 'Critical' ? 72 : 24,
      requiresAdminApply: true,
    }));

  const attackedAreaMap = new Map();
  for (const ev of events) {
    const key = ev.endpoint || 'tidak diketahui';
    const cur = attackedAreaMap.get(key) || { endpoint: key, count: 0, maxSeverity: 'Low', families: new Set() };
    cur.count += 1;
    if (severityWeight(ev.severity) > severityWeight(cur.maxSeverity)) cur.maxSeverity = ev.severity;
    if (ev.family) cur.families.add(ev.family);
    attackedAreaMap.set(key, cur);
  }
  const attackedAreas = [...attackedAreaMap.values()]
    .map((area) => ({ endpoint: area.endpoint, count: area.count, maxSeverity: area.maxSeverity, families: [...area.families] }))
    .sort((a, b) => severityWeight(b.maxSeverity) - severityWeight(a.maxSeverity) || b.count - a.count);

  return {
    analyzedAt: Date.now(),
    totalEvents: events.length,
    clusters,
    timeline,
    behavioralShifts,
    intelMatches,
    likelyNextTargets,
    autoResponses,
    attackedAreas,
    alertsSummary: {
      critical: clusters.filter((c) => c.riskLevel === 'Critical').length,
      high: clusters.filter((c) => c.riskLevel === 'High').length,
      medium: clusters.filter((c) => c.riskLevel === 'Medium').length,
      low: clusters.filter((c) => c.riskLevel === 'Low').length,
    },
    conclusion: `Menganalisis ${events.length} event keamanan nyata menjadi ${clusters.length} kelompok aktivitas. Perubahan perilaku terdeteksi: ${behavioralShifts.length}. Kecocokan Threat Intel: ${intelMatches.length}.`,
  };
};

module.exports = {
  correlateSecurityEvents,
};
