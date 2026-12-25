import { US_CITIES, type Bounds, type City, type MapView } from '@models/map';
import atlanta from './atlanta/census.json';
import atlantaRoads from './atlanta/overture.json';
import dallas from './dallas/census.json';
import dallasRoads from './dallas/overture.json';
import losAngeles from './los-angeles/census.json';
import losAngelesRoads from './los-angeles/overture.json';
import stLouis from './st-louis/census.json';
import stLouisRoads from './st-louis/overture.json';

function metro(name: string, census: typeof atlanta, data: typeof atlantaRoads) {
  const center = { ...data.center, name, national: true };
  const { x, y } = center;
  return {
    name, center, bounds: census.bounds as Bounds,
    city: [x - 12500, y - 10000, x + 12500, y + 10000] as Bounds,
    suburbs: census.suburbs, neighborhoods: data.neighborhoods,
    urban: census.rings.join(''), roads: data.highways.join(''), belt: data.perimeter.join(''),
  };
}

export const metros = [
  metro('Atlanta', atlanta, atlantaRoads),
  metro('Dallas', dallas, dallasRoads),
  metro('Los Angeles', losAngeles, losAngelesRoads),
  metro('St. Louis', stLouis, stLouisRoads),
];

export const anchors = metros.map(m => m.center);
export const otherCities = US_CITIES.filter(c => !anchors.some(a => a.name === c.name));

export function inView(view: MapView, [l, b, r, t]: Bounds) {
  const [x0, y0, x1, y1] = view.bounds;
  return l <= x1 && b <= y1 && r >= x0 && t >= y0;
}

// Reserve room for the highest-priority places, then fill gaps at each scale.
// Rank once per metro so panning does not reshuffle the candidate list.
function ranked(places: City[], center: City, priority = 0) {
  const placed = [center, ...places.slice(0, priority)];
  places = places.slice(priority);
  const result = [];
  for (const gap of [32, 20, 12, 7, 4, 2, 0]) {
    const next: City[] = [];
    for (const p of places) {
      if (placed.some(a => Math.hypot(p.x - a.x, p.y - a.y) < gap * 1000)) next.push(p);
      else placed.push(p);
    }
    places = next;
    result.push(placed.slice(1));
  }
  return result;
}

export const details = metros.map(m => ({
  towns: ranked(m.suburbs, m.center, 4),
  local: ranked(m.neighborhoods, m.center),
}));
