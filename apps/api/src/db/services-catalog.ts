// Catalogue des services réels de l'Hôpital Saint Camille (site saintcamillebf.net, page « Nos services »).
// Les slugs sont partagés avec le site Angular (apps/web/src/app/public/services.data.ts) :
// la page d'un service ouvre la prise de rendez-vous sur le même slug.
import { and, eq, inArray, notInArray } from 'drizzle-orm';
import { db, schema } from './client.js';

export const SERVICE_CATALOG: { slug: string; name: string; bookable: boolean }[] = [
  { slug: 'medecine-generale', name: 'Médecine générale', bookable: true },
  { slug: 'medecine-specialisee-1', name: 'Médecine spécialisée I', bookable: true },
  { slug: 'medecine-specialisee-2', name: 'Médecine spécialisée II', bookable: true },
  { slug: 'pediatrie', name: 'Pédiatrie', bookable: true },
  { slug: 'neonatologie', name: 'Néonatologie', bookable: true },
  { slug: 'gynecologie-obstetrique', name: 'Gynécologie-obstétrique', bookable: true },
  { slug: 'pole-chirurgical', name: 'Pôle chirurgical', bookable: true },
  { slug: 'kinesitherapie', name: 'Kinésithérapie', bookable: true },
  { slug: 'odonto-stomatologie', name: 'Odonto-stomatologie', bookable: true },
  { slug: 'drepanocytose', name: 'Suivi de la drépanocytose', bookable: true },
  { slug: 'imagerie-medicale', name: 'Imagerie médicale', bookable: true },
  { slug: 'laboratoire', name: 'Laboratoire', bookable: false },
  { slug: 'pharmacie-hospitaliere', name: 'Pharmacie hospitalière', bookable: false },
  { slug: 'service-social', name: 'Service social', bookable: false },
  { slug: 'aumonerie', name: 'Aumônerie', bookable: false },
];

/** Anciens services de la démo, fondus dans un service réel. */
const LEGACY: Record<string, string> = { cardiologie: 'medecine-specialisee-1' };

/** Professionnels FICTIFS ajoutés pour que chaque service réservable ait au moins un agenda en démonstration. */
export const DEMO_PRACTITIONERS: { slug: string; name: string; specialty: string }[] = [
  { slug: 'medecine-specialisee-2', name: 'Dr Aïcha Compaoré', specialty: 'Hépato-gastro-entérologue' },
  { slug: 'neonatologie', name: 'Dr Rasmané Kinda', specialty: 'Pédiatre néonatologiste' },
  { slug: 'gynecologie-obstetrique', name: 'Dr Salimata Yaméogo', specialty: 'Gynécologue-obstétricienne' },
  { slug: 'pole-chirurgical', name: 'Dr Boukary Sana', specialty: 'Chirurgien orthopédiste' },
  { slug: 'kinesitherapie', name: 'Edwige Tapsoba', specialty: 'Kinésithérapeute' },
  { slug: 'odonto-stomatologie', name: 'Dr Ali Bonkoungou', specialty: 'Chirurgien-dentiste' },
  { slug: 'drepanocytose', name: 'Dr Nadège Ki', specialty: 'Médecin — suivi de la drépanocytose' },
  { slug: 'imagerie-medicale', name: 'Dr Firmin Bationo', specialty: 'Radiologue' },
];

/** Aligne les services de l'établissement sur le catalogue (idempotent). Retourne slug → id. */
export async function syncServiceCatalog(orgId: string): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  for (const s of SERVICE_CATALOG) {
    const [row] = await db.insert(schema.medicalServices)
      .values({ organizationId: orgId, slug: s.slug, name: s.name, bookable: s.bookable, active: true })
      .onConflictDoUpdate({ target: [schema.medicalServices.organizationId, schema.medicalServices.slug], set: { name: s.name, bookable: s.bookable, active: true } })
      .returning({ id: schema.medicalServices.id });
    ids[s.slug] = row.id;
  }
  // Services hérités : professionnels déplacés vers le service réel, ancien service désactivé (historique conservé).
  const legacy = await db.select().from(schema.medicalServices)
    .where(and(eq(schema.medicalServices.organizationId, orgId), notInArray(schema.medicalServices.slug, SERVICE_CATALOG.map((s) => s.slug))));
  for (const old of legacy) {
    const target = ids[LEGACY[old.slug] ?? 'medecine-generale'];
    await db.update(schema.practitioners).set({ serviceId: target }).where(eq(schema.practitioners.serviceId, old.id));
    await db.update(schema.medicalServices).set({ active: false, bookable: false }).where(eq(schema.medicalServices.id, old.id));
  }
  return ids;
}

/** Services réservables encore sans professionnel actif. */
export async function servicesWithoutPractitioner(orgId: string, ids: Record<string, string>) {
  const bookable = SERVICE_CATALOG.filter((s) => s.bookable).map((s) => ids[s.slug]);
  const staffed = await db.selectDistinct({ id: schema.practitioners.serviceId }).from(schema.practitioners)
    .where(and(eq(schema.practitioners.organizationId, orgId), eq(schema.practitioners.active, true), inArray(schema.practitioners.serviceId, bookable)));
  const have = new Set(staffed.map((r) => r.id));
  return new Set(SERVICE_CATALOG.filter((s) => s.bookable && !have.has(ids[s.slug])).map((s) => s.slug));
}
