import {
  bearingDegrees,
  buildTravelPath,
  createRoutePath,
  haversineMeters,
  lerpAngle,
  pointAtDistance,
  snapToRoute
} from './driverMovement';

describe('bearingDegrees', () => {
  test('north is 0, east is 90, south is 180, west is 270', () => {
    const origin = { lat: 0, lng: 0 };
    expect(bearingDegrees(origin, { lat: 1, lng: 0 })).toBeCloseTo(0, 5);
    expect(bearingDegrees(origin, { lat: 0, lng: 1 })).toBeCloseTo(90, 5);
    expect(bearingDegrees(origin, { lat: -1, lng: 0 })).toBeCloseTo(180, 5);
    expect(bearingDegrees(origin, { lat: 0, lng: -1 })).toBeCloseTo(270, 5);
  });
});

describe('lerpAngle', () => {
  test('takes the shortest path across 0 degrees', () => {
    expect(lerpAngle(350, 10, 0.5)).toBeCloseTo(0, 5);
    expect(lerpAngle(10, 350, 0.5)).toBeCloseTo(0, 5);
  });
});

describe('createRoutePath + pointAtDistance', () => {
  // L-shaped road: 0.01 deg east (~1112 m), then 0.01 deg north (~1112 m).
  const route = createRoutePath([
    { lat: 0, lng: 0 },
    { lat: 0, lng: 0.01 },
    { lat: 0.01, lng: 0.01 }
  ]);

  test('accumulates haversine length and interpolates along the path', () => {
    expect(route.totalLength).toBeCloseTo(2224, -1);
    const corner = pointAtDistance(route, haversineMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 0.01 }));
    expect(corner.lat).toBeCloseTo(0, 6);
    expect(corner.lng).toBeCloseTo(0.01, 6);
    expect(corner.heading).toBeCloseTo(90, 5); // still on eastbound segment
    const afterCorner = pointAtDistance(route, route.totalLength);
    expect(afterCorner.lat).toBeCloseTo(0.01, 6);
    expect(afterCorner.heading).toBeCloseTo(0, 5); // northbound segment
  });
});

describe('snapToRoute', () => {
  const route = createRoutePath([
    { lat: 0, lng: 0 },
    { lat: 0, lng: 0.01 }
  ]);

  test('projects an off-road point onto the nearest segment', () => {
    const snap = snapToRoute(route, { lat: 0.001, lng: 0.005 });
    expect(snap.lat).toBeCloseTo(0, 6);
    expect(snap.lng).toBeCloseTo(0.005, 6);
    expect(snap.snapDistanceMeters).toBeCloseTo(111, 0);
    expect(snap.heading).toBeCloseTo(90, 5);
  });
});

describe('buildTravelPath (snap-to-road)', () => {
  const routePoints = [
    { lat: 0, lng: 0 },
    { lat: 0, lng: 0.01 },
    { lat: 0.01, lng: 0.01 }
  ];

  test('routes around the corner through intermediate road vertices', () => {
    const travel = buildTravelPath(
      { lat: 0, lng: 0.002 },
      { lat: 0.004, lng: 0.01 },
      routePoints
    );
    expect(travel.snapped).toBe(true);
    // Corner vertex must be part of the travel path (not a straight cut).
    expect(travel.points.some((p) => Math.abs(p.lat) < 1e-9 && Math.abs(p.lng - 0.01) < 1e-9)).toBe(true);
    const path = createRoutePath(travel.points);
    const end = pointAtDistance(path, path.totalLength);
    expect(end.heading).toBeCloseTo(0, 5); // final leg heads north
  });

  test('falls back to a straight line when both fixes are far from the route', () => {
    const travel = buildTravelPath(
      { lat: 0.05, lng: 0.002 },
      { lat: 0.054, lng: 0.01 },
      routePoints
    );
    expect(travel.snapped).toBe(false);
    expect(travel.points).toHaveLength(2);
  });
});
