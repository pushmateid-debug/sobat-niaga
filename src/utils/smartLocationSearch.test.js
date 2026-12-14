import {
  GOOGLE_MAPS_API_KEY,
  MAP_PROVIDERS,
  calculateDistanceMeters,
  formatDistanceLabel,
  getSavedMapProvider,
  saveMapProvider
} from './googleMaps';
import {
  buildAreaKeywordChips,
  buildTypingKeywordSuggestions,
  getNearbyRecommendations,
  reverseGeocodeArea,
  searchSmartLocations
} from './smartLocationSearch';

describe('googleMaps config and helpers', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test('provides configured Google Maps API key and persists map provider mode', () => {
    expect(GOOGLE_MAPS_API_KEY).toBe('AIzaSyCE_d5j3PUbOxuOhqvaaJ90Zm7Qk_eXlIY');
    expect(getSavedMapProvider()).toBe(MAP_PROVIDERS.OSM);

    saveMapProvider(MAP_PROVIDERS.GOOGLE);
    expect(getSavedMapProvider()).toBe(MAP_PROVIDERS.GOOGLE);

    saveMapProvider(MAP_PROVIDERS.OSM);
    expect(getSavedMapProvider()).toBe(MAP_PROVIDERS.OSM);
  });

  test('calculates distance and formats meters/kilometers', () => {
    const dist = calculateDistanceMeters({ lat: -8.172, lng: 113.7 }, { lat: -8.172, lng: 113.705 });
    expect(dist).toBeGreaterThan(400);
    expect(dist).toBeLessThan(700);
    expect(formatDistanceLabel(350)).toBe('350 m');
    expect(formatDistanceLabel(1460)).toBe('1.5 km');
  });
});

describe('smartLocationSearch', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = jest.fn();
  });

  afterEach(() => {
    if (originalFetch) global.fetch = originalFetch;
    else delete global.fetch;
  });

  test('extracts local area keywords and builds chips from reverse geocode', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        display_name: 'Jalan Kalimantan, Sumbersari, Jember, Jawa Timur',
        address: {
          suburb: 'Sumbersari',
          city_district: 'Sumbersari',
          city: 'Kabupaten Jember',
          state: 'Jawa Timur'
        }
      })
    });

    const area = await reverseGeocodeArea(-8.165, 113.716);
    expect(area.areaLabel).toBe('Sumbersari, Jember');

    const chips = buildAreaKeywordChips(area);
    expect(chips[0].label).toContain('Sumbersari');

    const typingHints = buildTypingKeywordSuggestions('warung', area);
    expect(typingHints.map((h) => h.label)).toEqual([
      'warung di Sumbersari',
      'warung area Jember'
    ]);
  });

  test('biases search results toward current user location and sorts nearest first', async () => {
    global.fetch.mockImplementation(async (url) => {
      if (String(url).includes('Sumbersari')) {
        return {
          ok: true,
          json: async () => ([
            {
              place_id: 2,
              name: 'Kampus Dekat',
              display_name: 'Kampus Dekat, Sumbersari, Jember',
              lat: '-8.1660',
              lon: '113.7170'
            }
          ])
        };
      }
      return {
        ok: true,
        json: async () => ([
          {
            place_id: 1,
            name: 'Kampus Jauh',
            display_name: 'Kampus Jauh, Surabaya, Jawa Timur',
            lat: '-7.2575',
            lon: '112.7521'
          }
        ])
      };
    });

    const results = await searchSmartLocations({
      query: 'kampus',
      userPos: { lat: -8.165, lng: 113.716 },
      areaContext: { subDistrict: 'Sumbersari', district: 'Sumbersari', city: 'Jember', areaLabel: 'Sumbersari, Jember' },
      preferGooglePlaces: false
    });

    expect(results.length).toBe(2);
    expect(results[0].name).toBe('Kampus Dekat');
    expect(results[0].distanceMeters).toBeLessThan(results[1].distanceMeters);
  });

  test('fetches nearby recommendations for current coordinates', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      json: async () => ([
        {
          place_id: 10,
          name: 'Jalan Mastrip',
          display_name: 'Jalan Mastrip, Sumbersari, Jember',
          lat: '-8.1680',
          lon: '113.7150'
        }
      ])
    });

    const recs = await getNearbyRecommendations(-8.167, 113.715, {
      subDistrict: 'Sumbersari',
      city: 'Jember',
      areaLabel: 'Sumbersari, Jember'
    });

    expect(recs.length).toBe(1);
    expect(recs[0].name).toBe('Jalan Mastrip');
    expect(recs[0].distanceLabel).toMatch(/m|km/);
  });
});
