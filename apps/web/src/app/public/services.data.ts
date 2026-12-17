// Contenu des services repris du site officiel saintcamillebf.net (page « Nos services »).
// Le slug correspond au service de la base de données utilisé pour la prise de rendez-vous.

export interface HospitalService {
  slug: string;
  name: string;
  category: 'Médecine' | 'Chirurgie' | 'Mère et enfant' | 'Plateau technique' | 'Accompagnement';
  summary: string;
  image?: string;
  description: string[];
  specialties?: string[];
  chief?: { name: string; note?: string };
  hours?: string[];
  team?: string[];
  /** Prise de rendez-vous en ligne possible (sinon : sans rendez-vous ou par téléphone) */
  bookable: boolean;
  bookingNote?: string;
}

export const HOSPITAL_SERVICES: HospitalService[] = [
  {
    slug: 'medecine-generale', name: 'Médecine générale', category: 'Médecine', image: 'dsc22.jpg', bookable: true,
    summary: 'Consultations et hospitalisations, 7 jours sur 7, par neuf médecins généralistes.',
    description: [
      '« Le malade est la pupille de Dieu » (saint Camille) : c’est la devise du service.',
      'Le département est principalement dédié aux consultations et aux hospitalisations, avec une capacité de 18 lits.',
      'Les patients hospitalisés proviennent de la consultation générale, des consultations spécialisées, du service de drépanocytose, du suivi PV/VIH et des références d’autres structures de santé, publiques comme privées.',
    ],
    chief: { name: 'Dr William OUEDRAOGO' },
    hours: ['Consultations assurées par neuf médecins généralistes selon un programme mensuel.', 'Fonctionnement 7 jours sur 7, sans interruption de service.'],
  },
  {
    slug: 'medecine-specialisee-1', name: 'Médecine spécialisée I', category: 'Médecine', bookable: true,
    summary: 'Douze spécialités : cardiologie, neurologie, diabétologie, dermatologie, pneumologie…',
    description: ['Le département de médecine spécialisée section I regroupe douze services de consultation spécialisée.'],
    specialties: ['Cardiologie', 'Dermatologie', 'Gériatrie', 'Hématologie', 'Maladies infectieuses', 'Médecine interne (diabétologie)', 'Neurologie', 'Néphrologie', 'Pneumologie', 'Psychiatrie', 'Psychologie', 'Rhumatologie'],
    chief: { name: 'Dr Théodore BORO' },
  },
  {
    slug: 'medecine-specialisee-2', name: 'Médecine spécialisée II', category: 'Médecine', bookable: true,
    summary: 'Hépato-gastroentérologie (avec endoscopie digestive) et ophtalmologie.',
    description: [
      'Le département est logé dans le bâtiment qui abrite l’administration.',
      'Le service d’hépato-gastroentérologie prend en charge les maladies du tube digestif, du foie, du pancréas et des voies biliaires. Il regroupe une unité de consultations externes et un plateau technique d’endoscopies digestives.',
      'Le service d’ophtalmologie prend en charge toutes les pathologies de l’œil : consultations, examens complémentaires et actes de chirurgie.',
    ],
    specialties: ['Hépato-gastroentérologie', 'Endoscopie digestive', 'Ophtalmologie'],
    chief: { name: 'Dr Rose IDO' },
    hours: ['Consultation de gastro-entérologie continue du lundi au vendredi.', 'Unité d’endoscopie : du lundi au samedi.'],
    team: ['Hépato-gastroentérologie : 5 médecins (2 permanents, 3 vacataires), 2 infirmiers', 'Ophtalmologie : 3 médecins (1 permanent, 2 vacataires), 7 attachés de santé, 2 infirmiers'],
  },
  {
    slug: 'pediatrie', name: 'Pédiatrie', category: 'Mère et enfant', bookable: true,
    summary: 'Enfants de 0 à 14 ans, urgences et consultations 24h/24.',
    description: [
      'Le département prend en charge les enfants de 0 à 14 ans, 24h/24, en quatre unités : urgences pédiatriques et consultation externe, hospitalisation, pédiatrie préventive, suivi des pathologies chroniques.',
      'Prestations : consultation tous les jours avec tri des enfants les plus urgents ; visite médicale quotidienne des enfants hospitalisés ; prise en charge de la malnutrition ; suivi des maladies chroniques (VIH, drépanocytose, asthme, épilepsie, maladies rénales, rhumatisme articulaire aigu…) ; suivi de la croissance et vaccination de routine.',
      'Horaires de visite : 12h00–14h30 et 18h00–20h30.',
    ],
    chief: { name: 'Dr SAMPEBRE/KANZYOMO P. Lolita O.' },
    hours: ['Service fonctionnel 24h/24.', 'Consultations avec les pédiatres du lundi au vendredi, en matinée.'],
  },
  {
    slug: 'neonatologie', name: 'Néonatologie', category: 'Mère et enfant', bookable: true,
    summary: 'Nouveau-nés prématurés ou malades : 30 berceaux, 8 couveuses, unité kangourou.',
    description: [
      'Le service prend en charge les nouveau-nés prématurés et/ou malades, en hospitalisation ou en ambulatoire. Le nouveau local a ouvert en 2017.',
      'Une unité de consultation externe (matinées des jours ouvrables), une unité d’hospitalisation 24h/24 (30 berceaux, 8 couveuses) et une unité de soins maternels kangourou (8 lits).',
    ],
    chief: { name: 'Dr Renaud Nicaise ZAGRE', note: 'Pédiatre — lundi, mercredi, vendredi de 7h30 à 14h30' },
    team: ['Dr KERE Laïla Elvira, médecin généraliste — jours ouvrables de 7h30 à 14h30', 'Sr Martine OUATTARA, attachée de santé', '14 infirmiers d’État en 5 équipes de roulement', '16 filles de salle'],
  },
  {
    slug: 'gynecologie-obstetrique', name: 'Gynécologie-obstétrique', category: 'Mère et enfant', image: 'dsc_0078.jpg', bookable: true,
    summary: 'Maternité de niveau 2A, gynécologue et anesthésiste de garde 24h/24.',
    description: [
      'Accouchements physiologiques et par césarienne (programmée ou en urgence), grossesses pathologiques, pathologies gynécologiques médicales et chirurgicales.',
      'Un gynécologue-obstétricien et un anesthésiste sont de garde sur place 24h/24. Le bloc obstétrical accueille jour et nuit, 7 jours sur 7. La néonatologie est à proximité.',
      'Horaires de visite : 12h00–14h30 et 18h00–20h30.',
    ],
    chief: { name: 'Dr TRAORE Wilfried' },
    hours: ['Consultations et échographies : lundi au vendredi de 8h à 17h, samedi de 8h à 12h.', 'Accouchements et urgences chirurgicales : 24h/24.'],
    team: ['Dr N’DIAYE Abdoulaye', 'Dr ILBOUDO Safiatou', 'Dr TRAORE Wilfried', 'Dr BIKIENGA Mady', 'Dr KANE Victoire'],
  },
  {
    slug: 'pole-chirurgical', name: 'Pôle chirurgical', category: 'Chirurgie', image: 'dsc_0159.jpg', bookable: true,
    summary: 'Orthopédie-traumatologie, urologie, chirurgie générale, pédiatrique, ORL, maxillo-faciale…',
    description: [
      'Pôle pluridisciplinaire composé du grand bloc (44 lits, 14 chambres) et du petit bloc (50 lits dont 38 en obstétrique et 12 pour les fistules).',
      'Centre de référence en orthopédie-traumatologie, chirurgie générale, urologie, chirurgie obstétricale et réparation des fistules. Expertise en prothèses totales de hanche et de genou, arthroscopie du genou et laser pour les lithiases urinaires.',
      'Suivi post-opératoire assuré par six médecins généralistes, 22 infirmiers diplômés d’État et des techniciens d’hygiène hospitalière, avec les chirurgiens et les anesthésistes-réanimateurs.',
    ],
    specialties: ['Traumatologie et orthopédie', 'Urologie-andrologie', 'Chirurgie générale', 'Neurochirurgie', 'Chirurgie pédiatrique', 'Oto-rhino-laryngologie', 'Chirurgie maxillo-faciale', 'Chirurgie gynécologique et obstétricale'],
    chief: { name: 'Dr Mwinyanne Narcisse DABIRE', note: 'Chirurgien en orthopédie-traumatologie' },
  },
  {
    slug: 'kinesitherapie', name: 'Kinésithérapie', category: 'Médecine', bookable: true,
    summary: 'Médecine physique et réadaptation, environ 30 séances de rééducation par jour.',
    description: [
      'Créé le 8 avril 2008, le département reçoit les malades hospitalisés et tout patient ayant besoin de rééducation, d’abord en consultation puis en séances programmées.',
      'Consultations de médecine physique et réadaptation (environ 600 par an) et rééducation (environ 30 séances par jour).',
      'Pathologies prises en charge : neurologie centrale et périphérique (adulte et enfant), rhumatologie, orthopédie pédiatrique, traumatologie, pneumologie, périnéologie.',
    ],
    chief: { name: 'Benjamin NIKIEMA', note: 'Diplôme d’État de kinésithérapie (Cotonou, 2008)' },
    hours: ['Du lundi au vendredi, de 8h à 14h.'],
    team: ['MPR : Dr TOE Romaric', 'Kinésithérapeute : NIKIEMA Benjamin', 'Aides-kinésithérapeutes : SORGHO L. Rose, DIALLO Haoua'],
  },
  {
    slug: 'odonto-stomatologie', name: 'Odonto-stomatologie', category: 'Médecine', bookable: true,
    summary: 'Soins dentaires et prothèses, trois cabinets de consultation.',
    description: ['Ouvert en 1998, le service comprend une salle d’attente, trois cabinets de consultation et de soins, une salle de prothèses dentaires et un espace de stérilisation du matériel.'],
    chief: { name: 'Dr YELEMKOURE K. Joseph', note: 'Consulte mardi, mercredi et samedi ; rendez-vous lundi, jeudi et vendredi' },
    hours: ['Lundi au vendredi de 7h à 15h, samedi de 8h à 12h.', 'Vacataires : lundi au vendredi de 15h à 19h.'],
    team: ['Dr NIKIEMA Tibila Hermann (prothèses) — consulte lundi, jeudi et vendredi'],
  },
  {
    slug: 'drepanocytose', name: 'Suivi de la drépanocytose', category: 'Médecine', bookable: true,
    summary: 'Consultations et urgences 24h/24, 23 lits d’hospitalisation, depuis 2000.',
    description: [
      'Situé près de l’entrée, entre l’imagerie médicale et le parking, en face de la chapelle. Le service partage ses locaux avec la médecine générale PV/VIH-PTME.',
      'Salle de consultation, salle d’urgence-soins et trois salles d’hospitalisation (23 lits au total).',
    ],
    chief: { name: 'Dr Catherine COULIBALY', note: 'Consultation tous les matins' },
    hours: ['Consultations et urgences 24h/24, 7 jours sur 7.'],
    team: ['Dr SANOU Fabienne, hématologue — deux vacations par semaine', 'Dr SANOGO Korotimi, radiologue — écho-doppler transcrânien le lundi', 'Dr Sandhouidi Stéphanie — saignées et échanges transfusionnels'],
  },
  {
    slug: 'imagerie-medicale', name: 'Imagerie médicale', category: 'Plateau technique', image: 'dsc_0088.jpg', bookable: true,
    summary: 'Échographie, radiographie, mammographie, scanner, IRM, radiologie interventionnelle.',
    description: ['Unité médicotechnique située du côté nord de l’hôpital, après la médecine générale.'],
    specialties: ['Échographie', 'Radiographie os-poumon', 'Mammographie', 'Panoramique dentaire', 'Scanner', 'IRM', 'Imagerie interventionnelle'],
    chief: { name: 'Dr Korotimi SANOGO' },
  },
  {
    slug: 'laboratoire', name: 'Laboratoire', category: 'Plateau technique', image: 'dsc_0035.jpg', bookable: false,
    bookingNote: 'Ouvert au public 24h/24, 7 jours sur 7, sans rendez-vous — y compris pour les ordonnances de votre médecin traitant.',
    summary: 'Analyses médicales, anatomopathologie, biologie moléculaire — 24h/24 sans rendez-vous.',
    description: [
      'Plateforme de diagnostic en trois secteurs : analyses médicales et biologiques, anatomie et cytologie pathologiques, biologie moléculaire.',
      'Le laboratoire n’est pas réservé aux patients de l’hôpital : il accueille aussi les ordonnances des médecins traitants.',
    ],
    specialties: ['Hématologie', 'Immunohématologie', 'Hémostase', 'Cytologie', 'Biochimie', 'Hormonologie', 'Immuno-sérologie', 'Virologie', 'Bactériologie', 'Parasitologie', 'Mycologie', 'Anatomie pathologique', 'Biologie moléculaire'],
    chief: { name: 'Père Marius BELEMYEGRE' },
    hours: ['7 jours sur 7, 24h/24, sans rendez-vous.'],
  },
  {
    slug: 'pharmacie-hospitaliere', name: 'Pharmacie hospitalière', category: 'Plateau technique', image: 'dsc_0022.jpg', bookable: false,
    bookingNote: 'Salle de rétrocession ouverte 24h/24, 7 jours sur 7.',
    summary: 'Médicaments essentiels sur place, dispensation 24h/24.',
    description: [
      'Créé le 1er juin 2016, le département assure la gestion des médicaments et produits de santé, la dispensation, la préparation des solutions (eau de Javel, solution hydroalcoolique…) et la confection des kits opératoires.',
    ],
    specialties: ['Gestion des stocks', 'Dispensation des médicaments', 'Préparation de solutions'],
    chief: { name: 'Père Luc ZONGO' },
    hours: ['Salle de rétrocession : 24h/24 et 7j/7 (équipes 7h–13h30, 13h30–18h30, 18h30–7h).', 'Magasin : lundi au vendredi 7h30–16h, samedi 7h30–11h30.'],
  },
  {
    slug: 'service-social', name: 'Service social', category: 'Accompagnement', bookable: false,
    bookingNote: 'Présentez-vous au service, à droite après l’entrée principale.',
    summary: 'Accompagnement psychosocial des personnes vulnérables.',
    description: ['Le service social met en application la politique sociale du gouvernement envers les malades et prend en compte toute personne vulnérable.', 'Il est situé à droite après l’entrée principale, côté est, en face du mur du parking.'],
    chief: { name: 'Mme Claudine FARAMA/SANON' },
  },
  {
    slug: 'aumonerie', name: 'Aumônerie', category: 'Accompagnement', image: 'dsc63.jpg', bookable: false,
    bookingNote: 'Aumônerie joignable 24h/24 au (00226) 01 01 07 71.',
    summary: 'Culte, accompagnement spirituel et moral des malades et des familles.',
    description: [
      'Présence de l’Église catholique au sein de l’hôpital : célébrations, communion et onction des malades, baptêmes, accompagnement des familles et du personnel.',
      'Le secrétariat et le bureau de l’aumônier prolongent la chapelle, côté sud, face à la maternité.',
    ],
    chief: { name: 'Père Lazare YELYAORE' },
    hours: ['Messes : lundi, mercredi, jeudi, samedi à 6h ; mardi à 6h et 12h30 ; vendredi à 12h30 ; dimanche et fêtes à 8h.', 'Chapelle ouverte tous les jours de 5h à 21h.', 'Bureau : 8h–12h15 et 15h–17h.'],
  },
];

export const serviceBySlug = (slug: string) => HOSPITAL_SERVICES.find((s) => s.slug === slug);
