// Definisi tunggal pin NiagaGo (merah = lokasi GPS saat ini, biru = titik
// pilihan eksplisit pada map picker).
//
// SVG digambar dalam kanvas 40x40 dengan ujung runcing tepat di (20, 40):
// bottom-center gambar. Karena itu satu anchor yang sama berlaku di semua
// renderer dan ujung pin selalu menempel persis pada koordinat (lat, lng)
// marker geografisnya — bukan menempel pada pusat layar:
//   - Google Maps : anchor: new google.maps.Point(width / 2, height)
//   - Leaflet/OSM : iconAnchor: [width / 2, height]

export const RED_PIN_WIDTH = 40;
export const RED_PIN_HEIGHT = 40;

const buildPinSvg = (fill) =>
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40">' +
  `<path d="M20 40C12.5 31.5 7 24.2 7 15a13 13 0 1 1 26 0c0 9.2-5.5 16.5-13 25Z" fill="${fill}"/>` +
  '<circle cx="20" cy="15" r="5.5" fill="#ffffff"/>' +
  '</svg>';

const toPinDataUrl = (fill) =>
  `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(buildPinSvg(fill))}`;

export const RED_PIN_ICON_URL = toPinDataUrl('#dc2626');
export const SELECTED_PIN_ICON_URL = toPinDataUrl('#2563eb');

// [width / 2, height] — bottom-center, tepat di ujung runcing pin.
export const RED_PIN_ANCHOR = [RED_PIN_WIDTH / 2, RED_PIN_HEIGHT];

export const getRedPinGoogleIcon = (gMaps) => ({
  url: RED_PIN_ICON_URL,
  scaledSize: new gMaps.Size(RED_PIN_WIDTH, RED_PIN_HEIGHT),
  anchor: new gMaps.Point(RED_PIN_WIDTH / 2, RED_PIN_HEIGHT)
});

export const getSelectedPinGoogleIcon = (gMaps) => ({
  url: SELECTED_PIN_ICON_URL,
  scaledSize: new gMaps.Size(RED_PIN_WIDTH, RED_PIN_HEIGHT),
  anchor: new gMaps.Point(RED_PIN_WIDTH / 2, RED_PIN_HEIGHT)
});
