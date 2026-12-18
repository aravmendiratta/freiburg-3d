import type { TerrainSampler, TourStop } from '../types/city';

/**
 * Curated architectural, transit, campus, student housing, and SWFR Mensa viewpoints
 * across Freiburg im Breisgau, with live terrain elevation lookup.
 */
export function buildTourStops(heightAt: TerrainSampler): TourStop[] {
  const hOverview = heightAt(40, 80);
  const hMinster = heightAt(0.6, 39.1);
  const hBaechle = heightAt(125, 175);
  const hMartinstor = heightAt(-242.7, 242.8);
  const hBertold = heightAt(-215, 195);
  const hSchwaben = heightAt(95, 305);
  const hSchwabentor = heightAt(142.6, 331.9);
  const hSchloss = heightAt(726.3, 95.7);
  const hHbf = heightAt(-743.8, -231.9);
  const hKonzerthaus = heightAt(-735.8, 22.0);
  const hColombi = heightAt(-452.5, -205.6);
  const hTheater = heightAt(-542.8, 76.8);
  const hUni = heightAt(-539.6, 179.7);
  const hFlugplatz = heightAt(-1325.0, -2740.0);
  const hTechFak = heightAt(-1280.4, -1862.7);
  const hStuSie = heightAt(-2475.9, -1359.1);
  const hVauban = heightAt(-1911.3, 2223.5);
  const hMensaRempart = heightAt(-428.3, 352.2);
  const hMensaInstitut = heightAt(-238.3, -733.3);
  const hMensaFlugplatz = heightAt(-1407.9, -1913.2);
  const hMensaLittenweiler = heightAt(3113.0, 1657.9);
  const hMusiKantine = heightAt(1551.9, 804.4);

  return [
    {
      id: 'overview',
      label: 'Overview',
      category: 'landmarks',
      kicker: 'Black Forest Gate · 278 m',
      title: 'Freiburg im Breisgau',
      text:
        'A sunny university city nestled between the Upper Rhine Plain and the wooded slopes of the Schlossberg and Black Forest. Drag freely across the map, scroll out for a basin-wide view, or pick any landmark, campus, or SWFR Mensa.',
      facts: [
        ['Population', '237,000'],
        ['Old Town Alt.', '278 m'],
        ['Founded', '1120 (Zähringen)'],
      ],
      eye: [-980, heightAt(-980, 1080) + 520, 1080],
      target: [40, hOverview + 30, 80],
    },
    {
      id: 'minster',
      label: 'Minster',
      pinLabel: 'Freiburg Minster',
      category: 'landmarks',
      kicker: 'Münsterplatz · Landmark',
      title: 'Freiburg Minster',
      text:
        'The red-sandstone Gothic cathedral whose 116-meter filigree spire dominates every skyline view across the city basin—celebrated for its open-stonework West Tower and lively daily farmers market.',
      facts: [
        ['Spire Height', '116 m'],
        ['Built', 'c. 1200–1513'],
        ['Stone', 'Local Red Sandstone'],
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
      category: 'landmarks',
      kicker: 'Historic Waterways',
      title: 'Freiburg Bächle',
      text:
        'Over nine kilometers of medieval stone-lined water channels fed by the River Dreisam flow beside cobbled Altstadt alleys, naturally cooling summer streets. Toggle "Highlight Bächle" to trace the whole network.',
      facts: [
        ['Total Length', '15.9 km (9.4 km open)'],
        ['First Mention', '1220'],
        ['Water Source', 'River Dreisam'],
      ],
      eye: [55, heightAt(55, 255) + 92, 255],
      target: [125, hBaechle + 4, 175],
      tag: [125, hBaechle + 28, 175],
    },
    {
      id: 'hauptbahnhof',
      label: 'Hauptbahnhof',
      pinLabel: 'Hauptbahnhof (Central Station)',
      category: 'landmarks',
      kicker: 'Rail & Tram Hub · Stühlinger',
      title: 'Freiburg Hauptbahnhof',
      text:
        'Freiburg’s central railway station links Rhine-valley ICE high-speed and Black Forest regional trains with the Stühlingerbrücke tram overpass—where four VAG lines fan out across the entire city.',
      facts: [
        ['Rail Lines', 'Rheintal & Höllentalbahn'],
        ['Tram Overpass', 'Stühlingerbrücke'],
        ['Daily Riders', '~70,000'],
      ],
      eye: [-935, heightAt(-935, -35) + 140, -35],
      target: [-743.8, hHbf + 16, -225],
      tag: [-743.8, hHbf + 38, -231.9],
    },
    {
      id: 'konzerthaus',
      label: 'Konzerthaus',
      pinLabel: 'Konzerthaus',
      category: 'landmarks',
      kicker: 'Concert & Congress Hall · West Altstadt',
      title: 'Konzerthaus Freiburg',
      text:
        'Rising right south of the Hauptbahnhof, Dietrich Bangert’s stepped stone-and-glass hall seats over 1,700 listeners in acoustic excellence and anchors civic concerts and congresses.',
      facts: [
        ['Opened', '1996'],
        ['Main Hall', '1,744 seats'],
        ['Quarter', 'Station / Altstadt Edge'],
      ],
      eye: [-930, heightAt(-930, 155) + 102, 155],
      target: [-735.8, hKonzerthaus + 14, 22.0],
      tag: [-735.8, hKonzerthaus + 32, 22.0],
    },
    {
      id: 'colombi',
      label: 'Colombischlössle',
      pinLabel: 'Colombischlössle',
      category: 'landmarks',
      kicker: 'Colombi Park · Archaeological Museum',
      title: 'Colombischlössle & Park',
      text:
        'Tucked inside a leafy terraced park halfway between the Hauptbahnhof and Old Town, this 1861 Neo-Gothic villa now houses Freiburg’s Archaeological Museum.',
      facts: [
        ['Built', '1859–1861'],
        ['Style', 'Neo-Gothic Villa'],
        ['Museum', 'Archaeology / Colombi'],
      ],
      eye: [-585, heightAt(-585, -75) + 90, -75],
      target: [-452.5, hColombi + 10, -205.6],
      tag: [-452.5, hColombi + 28, -205.6],
    },
    {
      id: 'theater',
      label: 'Stadttheater',
      pinLabel: 'Stadttheater',
      category: 'landmarks',
      kicker: 'Opera, Drama & Dance · Bertoldstraße',
      title: 'Theater Freiburg',
      text:
        'Standing opposite the University Library on Bertoldstraße, Freiburg’s historic municipal theater brings opera, drama, ballet, and symphony performances to four stages.',
      facts: [
        ['Built', '1910 (rebuilt 1949)'],
        ['Stages', '4 performance halls'],
        ['Neighbor', 'University Library'],
      ],
      eye: [-710, heightAt(-710, 210) + 96, 210],
      target: [-542.8, hTheater + 14, 76.8],
      tag: [-542.8, hTheater + 34, 76.8],
    },
    {
      id: 'bertoldsbrunnen',
      label: 'Martinstor',
      pinLabel: 'Martinstor',
      category: 'landmarks',
      kicker: 'Medieval Gate & Transit Hub',
      title: 'Martinstor & Bertoldsbrunnen',
      text:
        'Just steps from Bertoldsbrunnen—where every Freiburg tram line intersects—the 1202 Martinstor rises above Kaiser-Joseph-Straße with its stepped gable and 66-meter turret.',
      facts: [
        ['Tower Height', '66 m'],
        ['Original Core', '1202'],
        ['Transit', 'All 5 VAG Tram Lines'],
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
      category: 'landmarks',
      kicker: 'Eastern Old Town Gate',
      title: 'Schwabentor',
      text:
        'Guarding the salt-trade approach into the Old Town beneath the Schlossberg slopes since the 13th century, crowned with a steep tiled crow-stepped roof and onion cupola.',
      facts: [
        ['Tower Height', '46 m'],
        ['Built', 'c. 1250 (altered 1901)'],
        ['District', 'Oberlinden'],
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
      category: 'landmarks',
      kicker: 'Lookout Ridge · Black Forest',
      title: 'Schlossberg & Lookout',
      text:
        'Rising right above the Old Town’s eastern flank, Schlossberg’s 35-meter steel lookout tower rewards hikers with a sweeping panorama from the Minster spire west to the Kaiserstuhl vineyards.',
      facts: [
        ['Ridge Elevation', '~456 m ASL'],
        ['Tower Height', '35 m'],
        ['Steps', '153 spiral treads'],
      ],
      eye: [965, Math.max(heightAt(965, 210), hSchloss) + 74, 210],
      target: [726.3, hSchloss + 18, 95.7],
      tag: [726.3, hSchloss + 48, 95.7],
      landmarkId: 5,
    },
    {
      id: 'university',
      label: 'University',
      pinLabel: 'University of Freiburg (Central)',
      category: 'campus',
      kicker: 'Albert-Ludwigs-Universität · Central Campus',
      title: 'University of Freiburg',
      text:
        'Founded in 1457, the University anchors Freiburg’s historic center around Kollegiengebäude I–IV, the faceted dark-glass University Library, and the iconic Wiwilíbrücke cycling bridge.',
      facts: [
        ['Founded', '1457'],
        ['Students', '~24,500'],
        ['Faculties', '11 (across 3 campuses)'],
      ],
      eye: [-410, heightAt(-410, 290) + 120, 290],
      target: [-539.6, hUni + 18, 179.7],
      tag: [-539.6, hUni + 46, 179.7],
      landmarkId: 6,
    },
    {
      id: 'flugplatz',
      label: 'Airport',
      pinLabel: 'Flugplatz Freiburg (Airport)',
      category: 'landmarks',
      kicker: 'Airfield · Runway 16/34 (EDTF)',
      title: 'Flugplatz Freiburg',
      text:
        'Historic regional airfield in northwest Freiburg beside Messe and the Faculty of Engineering, serving general aviation, business flights, and Black Forest aerial sightseeing.',
      facts: [
        ['ICAO Code', 'EDTF'],
        ['Runway', '16/34 (1,400 m)'],
        ['Neighbor', 'Technical Faculty & Messe'],
      ],
      eye: [-1105, heightAt(-1105, -2620) + 115, -2620],
      target: [-1365, hFlugplatz + 8, -2735],
      tag: [-1315, hFlugplatz + 28, -2760],
    },
    {
      id: 'techfak',
      label: 'Tech. Faculty',
      pinLabel: 'Technical Faculty (Engineering)',
      category: 'campus',
      kicker: 'Faculty of Engineering · Campus Flugplatz',
      title: 'Technical Faculty (Engineering)',
      text:
        'On Freiburg’s northwest Flugplatz campus alongside the airfield and Messe, the Faculty of Engineering unites Computer Science (IIF), Microsystems (IMTEK), and Sustainable Systems (INATECH).',
      facts: [
        ['Founded', '1995 (Youngest Faculty)'],
        ['Institutes', 'Computer Sci · IMTEK · INATECH'],
        ['Tram Link', 'Line 4 · Technische Fakultät'],
      ],
      eye: [-1520, heightAt(-1520, -1635) + 150, -1635],
      target: [-1280.4, hTechFak + 16, -1862.7],
      tag: [-1280.4, hTechFak + 40, -1862.7],
    },
    {
      id: 'stusie',
      label: 'StuSie',
      pinLabel: 'StuSie Student Village',
      category: 'campus',
      kicker: 'Student Housing · Seepark',
      title: 'StuSie (Studentensiedlung)',
      text:
        'Freiburg’s largest student residential village sits right beside Seepark and Flückigersee along Sundgauallee—home to thousands of students, bike paths, and Line 1 tram access to campus.',
      facts: [
        ['Operator', 'SWFR Freiburg'],
        ['Location', 'Sundgauallee · Seepark'],
        ['Transit', 'Tram Line 1 · FR1 Cycleway'],
      ],
      eye: [-2715, heightAt(-2715, -1155) + 148, -1155],
      target: [-2475.9, hStuSie + 14, -1359.1],
      tag: [-2475.9, hStuSie + 36, -1359.1],
    },
    {
      id: 'vauban',
      label: 'Vauban',
      pinLabel: 'Vauban & Student Dorms',
      category: 'campus',
      kicker: 'Solar Eco-District & Studentendorf',
      title: 'Vauban & Student Dorms',
      text:
        'Built on a former garrison in southern Freiburg, Vauban pairs plus-energy timber housing and Studentendorf / SUSI student dorms along a grassy Line 3 tram boulevard.',
      facts: [
        ['Student Dorms', 'Studentendorf & SUSI'],
        ['Tram Spine', 'VAG Line 3 Green Track'],
        ['Solar Rooftops', 'Solarsiedlung Schlierberg'],
      ],
      eye: [-2175, heightAt(-2175, 2495) + 142, 2495],
      target: [-1911.3, hVauban + 12, 2223.5],
      tag: [-1911.3, hVauban + 44, 2223.5],
    },
    {
      id: 'mensa-rempart',
      label: 'Mensa Rempartstr.',
      pinLabel: 'Mensa Rempartstraße',
      category: 'mensa',
      isMensa: true,
      kicker: 'SWFR Canteen · Central Campus',
      title: 'Mensa Rempartstraße',
      text:
        'Studierendenwerk Freiburg’s flagship central dining hall at Rempartstraße 18 serves thousands of daily meals beside KG I and the University Library—also home to MensaBar and Café Cube.',
      facts: [
        ['Address', 'Rempartstraße 18'],
        ['District', 'Old Town / Central Uni'],
        ['Also Here', 'MensaBar & Café Cube'],
      ],
      eye: [-605, heightAt(-605, 495) + 112, 495],
      target: [-428.3, hMensaRempart + 14, 352.2],
      tag: [-428.3, hMensaRempart + 48, 352.2],
    },
    {
      id: 'mensa-institut',
      label: 'Mensa Institutsv.',
      pinLabel: 'Mensa Institutsviertel',
      category: 'mensa',
      isMensa: true,
      kicker: 'SWFR Canteen · Natural Sciences',
      title: 'Mensa Institutsviertel',
      text:
        'Serving Biology, Chemistry, Physics, and Mathematics buildings north of the Old Town along Stefan-Meier-Straße—paired with the popular Institutscafé for quick espresso between labs.',
      facts: [
        ['Address', 'Stefan-Meier-Straße 28'],
        ['Campus', 'Institutsviertel Sciences'],
        ['Café Link', 'Institutscafé'],
      ],
      eye: [-435, heightAt(-435, -555) + 114, -555],
      target: [-238.3, hMensaInstitut + 14, -733.3],
      tag: [-238.3, hMensaInstitut + 48, -733.3],
    },
    {
      id: 'mensa-flugplatz',
      label: 'Mensa Flugplatz',
      pinLabel: 'Mensa Flugplatz',
      category: 'mensa',
      isMensa: true,
      kicker: 'SWFR Canteen · Faculty of Engineering',
      title: 'Mensa Flugplatz (Tech. Faculty)',
      text:
        'Directly serving the Technical Faculty / Faculty of Engineering on Georges-Köhler-Allee with freshly cooked lunches and Café Flugplatz overlooking the campus green.',
      facts: [
        ['Address', 'Georges-Köhler-Allee 82'],
        ['Campus', 'Technical Faculty / Flugplatz'],
        ['Café Link', 'Café Flugplatz'],
      ],
      eye: [-1620, heightAt(-1620, -1720) + 118, -1720],
      target: [-1407.9, hMensaFlugplatz + 14, -1913.2],
      tag: [-1407.9, hMensaFlugplatz + 48, -1913.2],
    },
    {
      id: 'mensa-littenweiler',
      label: 'Mensa Littenweiler',
      pinLabel: 'Mensa Littenweiler',
      category: 'mensa',
      isMensa: true,
      kicker: 'SWFR Canteen · PH Campus East',
      title: 'Mensa Littenweiler',
      text:
        'Located in leafy eastern Freiburg at the University of Education (PH Freiburg), serving student teachers and Dreisamtal campuses alongside the Pädagogik-Café.',
      facts: [
        ['Address', 'Kunzenweg 29'],
        ['Campus', 'PH Freiburg · Littenweiler'],
        ['Tram Link', 'Line 1 · Römerhof / PH'],
      ],
      eye: [2865, heightAt(2865, 1885) + 132, 1885],
      target: [3113.0, hMensaLittenweiler + 14, 1657.9],
      tag: [3113.0, hMensaLittenweiler + 48, 1657.9],
    },
    {
      id: 'mensa-musikantine',
      label: 'MusiKantine',
      pinLabel: 'MusiKantine',
      category: 'mensa',
      isMensa: true,
      kicker: 'SWFR Canteen · Musikhochschule',
      title: 'MusiKantine (SWFR)',
      text:
        'Intimate SWFR Mensa inside the Freiburg University of Music along Schwarzwaldstraße in Oberau—just steps from the Dreisam riverfront bikeway.',
      facts: [
        ['Location', 'Mendelssohn-Bartholdy-Platz 1'],
        ['Campus', 'Musikhochschule Freiburg'],
        ['District', 'Oberau / Waldsee'],
      ],
      eye: [1345, heightAt(1345, 995) + 114, 995],
      target: [1551.9, hMusiKantine + 14, 804.4],
      tag: [1551.9, hMusiKantine + 48, 804.4],
    },
  ];
}
