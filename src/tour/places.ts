import type { TerrainSampler, TourStop } from '../types/city';

export function buildTourStops(heightAt: TerrainSampler): TourStop[] {
  const hOverview = heightAt(0, 0);
  const hMinster = heightAt(51.6, 39.1);
  const hBaechle = heightAt(125, 175);
  const hBertold = heightAt(-215, 195);
  const hMartinstor = heightAt(-242.7, 242.8);
  const hSchwaben = heightAt(95, 305);
  const hSchwabentor = heightAt(142.6, 331.9);
  const hSchloss = heightAt(726.3, 95.7);
  const hUni = heightAt(-580, 120);
  const hWiwili = heightAt(-753.8, -49.0);
  const hVauban = heightAt(-1911.3, 2223.5);

  return [
    {
      id: 'overview',
      label: 'Overview',
      kicker: 'City & Landscape',
      title: 'Overview: Freiburg & the Dreisam Valley',
      text: 'Nestled where the Dreisam River emerges from the Black Forest onto the Upper Rhine Plain, Freiburg pairs a medieval Old Town of red sandstone with leafy residential quarters and forested ridges.',
      facts: [
        ['Elevation', '278 m ASL (Old Town)'],
        ['Population', '~236,000'],
        ['Sunshine', '~1,800 hrs / year'],
        ['Founded', '1120 by the Zähringer'],
      ],
      eye: [-980, heightAt(-980, 1080) + 520, 1080],
      target: [40, hOverview + 30, 80],
    },
    {
      id: 'minster',
      label: 'Minster',
      pinLabel: 'Freiburg Minster',
      kicker: 'Gothic Landmark · 1200–1513',
      title: 'Freiburg Minster & Münsterplatz',
      text: 'The 116-meter filigree sandstone spire of Freiburg Minster survived the 1944 air raid unscathed. Surrounding Münsterplatz hosts the daily farmers’ market alongside the late-Gothic Historisches Kaufhaus.',
      facts: [
        ['Spire Height', '116 m'],
        ['Stone', 'Local red sandstone'],
        ['Bells', '19 (Hosanna, 1258)'],
        ['Square', 'Münsterplatz'],
      ],
      eye: [-125, heightAt(-125, -62) + 114, -62],
      target: [28.0, hMinster + 34, 48.0],
      tag: [0.6, hMinster + 124, 39.1],
      landmarkId: 1,
    },
    {
      id: 'baechle',
      label: 'Bächle',
      pinLabel: 'Old Town Bächle',
      kicker: 'Medieval Waterways',
      title: 'Old Town Bächle & Konviktstraße',
      text: 'Fed by the Dreisam via the Gewerbekanal, shallow stone-lined Bächle streams run beside cobbled alleys like Konviktstraße and Gerberau—historically built for fire protection and livestock, now cooling summer streets.',
      facts: [
        ['Total Length', '15.5 km (9.4 km open)'],
        ['First Mention', '1220'],
        ['Source', 'Dreisam / Gewerbekanal'],
        ['Slope', 'Natural gravity flow'],
      ],
      eye: [55, heightAt(55, 255) + 92, 255],
      target: [125, hBaechle + 4, 175],
      tag: [125, hBaechle + 28, 175],
    },
    {
      id: 'bertoldsbrunnen',
      label: 'Martinstor',
      pinLabel: 'Martinstor',
      kicker: 'Civic Heart & City Gate',
      title: 'Bertoldsbrunnen & Martinstor',
      text: 'Where Kaiser-Joseph-Straße meets Salzstraße and Bertoldstraße, four VAG tram lines converge at Bertoldsbrunnen just steps north of Martinstor—the older of Freiburg’s two surviving medieval city gates.',
      facts: [
        ['Gate Built', 'Early 13th century'],
        ['Raised To', '66 m (1901)'],
        ['Transit Hub', '4 VAG tram lines'],
        ['Axis', 'Kaiser-Joseph-Straße'],
      ],
      eye: [-385, heightAt(-385, 85) + 98, 85],
      target: [-215, hBertold + 16, 195],
      tag: [-242.7, hMartinstor + 65, 242.8],
      landmarkId: 3,
    },
    {
      id: 'schwabentor',
      label: 'Schwabentor',
      pinLabel: 'Schwabentor',
      kicker: 'Eastern Gate & Crafts Quarter',
      title: 'Augustinerplatz & Schwabentor',
      text: 'Guarding the historic salt road toward Swabia and Lake Constance, the mid-13th-century Schwabentor anchors the eastern edge of the Old Town above lively Augustinerplatz and the artisan alleys of Insel.',
      facts: [
        ['Gate Built', 'c. 1250'],
        ['Height', '65 m'],
        ['Square', 'Augustinerplatz'],
        ['District', 'Schneckenvorstadt / Insel'],
      ],
      eye: [-75, heightAt(-75, 445) + 92, 445],
      target: [95, hSchwaben + 14, 305],
      tag: [142.6, hSchwabentor + 52, 331.9],
      landmarkId: 4,
    },
    {
      id: 'schlossberg',
      label: 'Schlossberg',
      pinLabel: 'Schlossbergturm',
      kicker: 'Black Forest Foothill',
      title: 'Schlossberg & Lookout Tower',
      text: 'Rising immediately east of the Old Town spires, the forested Schlossberg once carried Vauban’s fortifications. Today its hillside vineyards and 33-meter Douglas-fir lookout tower frame sweeping views across the Rhine to the Vosges.',
      facts: [
        ['Summit', '456 m ASL'],
        ['Tower Height', '33 m (2002)'],
        ['Timber', 'Local Douglas fir'],
        ['Access', 'Schlossbergbahn & trails'],
      ],
      eye: [965, Math.max(heightAt(965, 210), hSchloss) + 74, 210],
      target: [726.3, hSchloss + 18, 95.7],
      tag: [726.3, hSchloss + 48, 95.7],
      landmarkId: 5,
    },
    {
      id: 'university',
      label: 'University',
      pinLabel: 'Wiwilí Bridge & UB',
      kicker: 'Academic & Cycling Spine',
      title: 'University Quarter & Wiwilí Bridge',
      text: 'Linking the Old Town with the Stühlinger district, the blue steel arches of the 1886 Wiwilíbrücke carry thousands of cyclists daily past the faceted glass facade of Freiburg’s University Library.',
      facts: [
        ['University Founded', '1457'],
        ['Library Reopened', '2015 (Degelo)'],
        ['Bridge Built', '1886 (pedestrian/cycle)'],
        ['Daily Cyclists', '~12,000+ crossings'],
      ],
      eye: [-410, heightAt(-410, 290) + 118, 290],
      target: [-580, hUni + 14, 120],
      tag: [-753.8, hWiwili + 24, -49.0],
      landmarkId: 6,
    },
    {
      id: 'vauban',
      label: 'Vauban',
      pinLabel: 'Vauban Eco-District',
      kicker: 'Solar Urbanism · Since 1998',
      title: 'Vauban Solar Eco-District',
      text: 'Built on a former French barracks south of the Dreisam, Vauban is an international model for car-reduced living, passive-house blocks, district cogeneration, and the photovoltaic-crowned Sonnenschiff.',
      facts: [
        ['Area', '38 hectares'],
        ['Residents', '~5,600'],
        ['Energy', 'Plus-energy & solar PV'],
        ['Mobility', 'Tram-linked, car-reduced'],
      ],
      eye: [-2175, heightAt(-2175, 2495) + 142, 2495],
      target: [-1911.3, hVauban + 12, 2223.5],
      tag: [-1911.3, hVauban + 44, 2223.5],
    },
  ];
}
