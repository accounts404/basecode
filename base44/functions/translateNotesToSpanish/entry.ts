import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

const MAX_TEXTS = 12;
const MAX_LENGTH = 2000;

function hashText(text) {
  let hash = 5381;
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  }
  return `n${(hash >>> 0).toString(36)}${text.length.toString(36)}`;
}

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const rawTexts = Array.isArray(body?.texts) ? body.texts : [];

    const texts = [];
    const seen = new Set();
    for (const raw of rawTexts) {
      if (typeof raw !== 'string') continue;
      const clean = raw.trim().slice(0, MAX_LENGTH);
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      texts.push(clean);
      if (texts.length >= MAX_TEXTS) break;
    }

    if (texts.length === 0) {
      return Response.json({ translations: {} });
    }

    const keys = texts.map(hashText);
    const cachedPage = await base44.asServiceRole.entities.NoteTranslation.filter(
      { text_key: { $in: keys } },
      { limit: MAX_TEXTS }
    );
    const cachedRows = Array.isArray(cachedPage) ? cachedPage : cachedPage?.items || [];

    const translations = {};
    for (const row of cachedRows || []) {
      if (!row?.text_key || typeof row.text_es !== 'string') continue;
      translations[row.text_key] = { text_es: row.text_es, same_language: row.same_language === true };
    }

    const missing = texts.filter((text) => !translations[hashText(text)]);
    if (missing.length === 0) {
      return Response.json({ translations });
    }

    const prompt = `Eres un traductor profesional de inglés a español para una empresa de limpieza en Australia. Traduce cada nota de cliente al español neutro y natural, conservando el significado exacto, los nombres propios, direcciones, marcas y nombres de productos tal como aparecen.

Devuelve un objeto JSON con la clave "translations": una lista con un objeto por cada nota, en el mismo orden, con:
- "index": el número de la nota (empieza en 0)
- "text_es": la traducción al español
- "same_language": true si la nota original ya está escrita en español y no necesita traducción (en ese caso "text_es" repite el texto original)

Notas a traducir:
${missing.map((text, index) => `[${index}] ${text}`).join('\n\n')}`;

    const result = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt,
      response_json_schema: {
        type: 'object',
        properties: {
          translations: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                index: { type: 'number' },
                text_es: { type: 'string' },
                same_language: { type: 'boolean' }
              },
              required: ['index', 'text_es']
            }
          }
        },
        required: ['translations']
      }
    });

    const rows = Array.isArray(result?.translations) ? result.translations : [];
    const toCreate = [];

    for (const row of rows) {
      const index = Number(row?.index);
      const source = Number.isInteger(index) ? missing[index] : null;
      if (!source || typeof row?.text_es !== 'string' || !row.text_es.trim()) continue;

      const key = hashText(source);
      const entry = { text_es: row.text_es.trim(), same_language: row.same_language === true };
      translations[key] = entry;
      toCreate.push({ text_key: key, source_text: source, text_es: entry.text_es, same_language: entry.same_language });
    }

    if (toCreate.length > 0) {
      await base44.asServiceRole.entities.NoteTranslation.bulkCreate(toCreate);
    }

    return Response.json({ translations });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}