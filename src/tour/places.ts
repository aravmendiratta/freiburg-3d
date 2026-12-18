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
      kicker: 'Upper Rhine Basin · 278 m ASL',
      title: 'Freiburg im Breisgau',
      text:
        'Founded by the Zähringen dukes in 1120 where the Dreisam valley opens into the Rhine plain, Freiburg catches warm Black Forest thermals—locally called the Höllentäler—after sunset. Roam the basin freely, or select a landmark, university quarter, or SWFR Mensa.',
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
      label: 'Münster',
      pinLabel: 'Freiburger Münster',
      category: 'landmarks',
      kicker: 'Münsterplatz · Plate I',
      title: 'Freiburger Münster',
      text:
        'Carved from warm Kaiserstuhl and Black Forest red sandstone, the 116-meter West Tower is the only Gothic spire in Germany completed in the Middle Ages. Its pierced stone filigree rises above the daily farmers’ market on Münsterplatz.',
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
      kicker: 'Altstadt · Hydrological Spine',
      title: 'Freiburg Bächle',
      text:
        'First recorded in 1220, 15.9 kilometers of porphyry-lined gutters channel clear Dreisam water along the cobbles—once for firefighting and livestock, now for cooling summer air. Local lore warns that anyone who accidentally steps in must marry a Freiburger.',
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
      kicker: 'Stühlinger · Transit Threshold',
      title: 'Freiburg Hauptbahnhof',
      text:
        'Where Rhine-valley ICE tracks meet the steep Höllentalbahn climbing into the Black Forest, the Stühlingerbrücke spans the rails as a steel tram deck. Four VAG lines cross overhead, linking the station concourse directly to the Old Town.',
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
      kicker: 'West Altstadt · 1996',
      title: 'Konzerthaus Freiburg',
      text:
        'Designed by Dietrich Bangert just south of the tracks, this stepped stone-and-glass volume wraps a 1,744-seat timber concert hall in a cantilevered arcade. Its sober limestone facade marks the civic threshold between railway infrastructure and the medieval core.',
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
      kicker: 'Colombipark · 1861',
      title: 'Colombischlössle',
      text:
        'Built as a Tudor-Gothic summer villa for Countess Zea Bermúdez de Colombi atop a former Vauban bastion, the sandstone manor overlooks terraced chestnut lawns. Today its vaulted rooms house Freiburg’s Archaeological Museum.',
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
      kicker: 'Bertoldstraße · Civic Stage',
      title: 'Theater Freiburg',
      text:
        'Rebuilt from the 1910 Neo-Baroque shell after 1949, the municipal theater anchors Bertoldstraße across from the dark-glass University Library. Four stages host opera, chamber drama, and contemporary dance beneath its sandstone portico.',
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
      kicker: 'Kaiser-Joseph-Straße · 1202',
      title: 'Martinstor & Bertoldsbrunnen',
      text:
        'Beside Bertoldsbrunnen—the stone crossroads where all five VAG tram lines converge—the 1202 Martinstor still straddles Kaiser-Joseph-Straße. Architect Carl Schäfer raised its steep hipped roof and 66-meter turret in 1901.',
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
      kicker: 'Oberlinden · Eastern Gate',
      title: 'Schwabentor',
      text:
        'Guarding the old salt road down from Swabia since 1250, this stout sandstone gatehouse sits hard against the Schlossberg’s vineyard foot. Its crow-stepped gable and copper onion cupola date to the turn-of-the-century romantic restoration.',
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
      kicker: 'Schlossberg Ridge · 456 m ASL',
      title: 'Schlossberg & Lookout',
      text:
        'Once crowned by Vauban’s star fortresses, the wooded porphyry spur rises directly behind the Old Town’s eastern rooftops. Climbing the 153 steel spiral treads of the 35-meter tower opens sightlines from the Münster spire to the Kaiserstuhl.',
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
      kicker: 'Albert-Ludwigs-Universität · Est. 1457',
      title: 'University of Freiburg',
      text:
        'Woven into the city center since 1457, the university pairs the 1911 sandstone Kollegiengebäude I with Degelo’s faceted, solar-reflective glass-and-concrete UB library. Cyclists stream across the steel Wiwilíbrücke between lectures and the Dreisam.',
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
      kicker: 'Northwest Basin · ICAO EDTF',
      title: 'Flugplatz Freiburg',
      text:
        'Laid out in 1908 beside the Dreisam plain, the 1,400-meter grass-and-asphalt strip of Runway 16/34 still handles gliders and light aircraft. Its open horizon borders the Messe exhibition halls and the engineering campus.',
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
      kicker: 'Campus Flugplatz · Est. 1995',
      title: 'Technical Faculty',
      text:
        'Freiburg’s youngest faculty occupies a gridded research park of cleanrooms, timber-clad labs, and solar testbeds beside the airfield. Computer Science, Microsystems (IMTEK), and Sustainable Systems (INATECH) share the Line 4 tram spine.',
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
      kicker: 'Seepark · Studentensiedlung',
      title: 'StuSie Student Village',
      text:
        'Set along Sundgauallee beside the artificial Flückigersee, Freiburg’s largest SWFR student quarter houses over 2,000 residents in concrete-and-timber blocks. Summer evenings spill onto the lakeside lawns before the Line 1 tram or FR1 bikeway.',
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
      kicker: 'Southern Quarter · Solar Urbanism',
      title: 'Vauban & Studentendorf',
      text:
        'Converted from a French military barracks in the 1990s, Vauban replaces through-traffic with car-free Spielstraßen, passive timber rows, and plus-energy solar roofs. Studentendorf and self-governed SUSI dorms line the grassy Line 3 tramway.',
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
        'At Rempartstraße 18, the modernist concrete dining hall feeds thousands between lectures at KG I and the UB—with MensaBar and Café Cube sharing the same concrete frame. Lunchtime trays spill onto the terrace steps whenever the sun clears.',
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
      kicker: 'SWFR Canteen · Institutsviertel',
      title: 'Mensa Institutsviertel',
      text:
        'Serving the Natural Sciences and Mathematics along Stefan-Meier-Straße, this low-slung canteen bridges the 1960s lab blocks north of the Old Town. Next door, the Institutscafé keeps espresso flowing between chemistry and physics practicals.',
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
      kicker: 'SWFR Canteen · Engineering',
      title: 'Mensa Flugplatz',
      text:
        'Anchored on Georges-Köhler-Allee, the glazed dining pavilion serves the Technical Faculty with daily lunches overlooking the open airfield meadows. Café Flugplatz extends the hall into an informal study room for coders and lab teams.',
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
        'Out in eastern Littenweiler where the Black Forest foothills close in on the Dreisam valley, this canteen serves the University of Education (PH Freiburg). Student teachers gather at the Pädagogik-Café a short walk from the Line 1 Römerhof stop.',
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
      title: 'MusiKantine',
      text:
        'Set inside the Freiburg University of Music along Schwarzwaldstraße in Oberau, this intimate SWFR canteen sits steps from the Dreisam riverfront bikeway. Practice-room scales drift across the courtyard between rehearsals.',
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
