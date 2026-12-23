import { getCollection } from 'astro:content';

export async function publishedNotes() {
  const notes = await getCollection('notes', ({ data }) => !data.draft);
  return notes.sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf() || a.id.localeCompare(b.id));
}

export const isoDate = (d: Date) => d.toISOString().slice(0, 10);
export const showDate = (d: Date) => isoDate(d).replaceAll('-', '.');
