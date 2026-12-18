import type { TerrainSampler, TourStop } from '../types/city';

export function buildTourStops(heightAt: TerrainSampler): TourStop[] {
  const hOverview = heightAt(0, 0);
  const hMinster = heightAt(53.0, 38.9);
  const hBaechle = heightAt(164.2, 177.9);
  const hBertold = heightAt(-210, 200);
  const hMartinstor = heightAt(-246.3, 251.3);
  const hSchwaben = heightAt(95, 305);
  const hSchwabentor = heightAt(158.2, 334.7);
  const hSchloss = heightAt(712.7, 92.2);
  const hUni = heightAt(-620, 55);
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
      eye: [-145, heightAt(-145, 235) + 128, 235],
      target: [53.0, hMinster + 46, 38.9],
      tag: [53.0, hMinster + 124, 38.9],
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
      eye: [45, heightAt(45, 295) + 64, 295],
      target: [164.2, hBaechle + 6, 177.9],
      tag: [164.2, hBaechle + 28, 177.9],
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
      eye: [-395, heightAt(-395, 80) + 102, 80],
      target: [-210, hBertold + 16, 200],
      tag: [-246.3, hMartinstor + 65, 251.3],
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
      eye: [-80, heightAt(-80, 445) + 92, 445],
      target: [95, hSchwaben + 14, 305],
      tag: [158.2, hSchwabentor + 52, 334.7],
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
      eye: [960, Math.max(heightAt(960, 210), hSchloss) + 76, 210],
      target: [712.7, hSchloss + 18, 92.2],
      tag: [712.7, hSchloss + 48, 92.2],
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
      eye: [-435, heightAt(-435, 240) + 112, 240],
      target: [-620, hUni + 14, 55],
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
