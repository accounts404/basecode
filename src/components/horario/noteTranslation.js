import { base44 } from "@/api/base44Client";

const cache = new Map();
let queue = [];
let timer = null;

export const hashText = (text) => {
    let hash = 5381;
    for (let i = 0; i < text.length; i++) {
        hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
    }
    return `n${(hash >>> 0).toString(36)}${text.length.toString(36)}`;
};

export const getCachedTranslation = (text) => {
    if (!text || !text.trim()) return null;
    return cache.get(hashText(text.trim())) || null;
};

const flushQueue = async () => {
    const pending = queue;
    queue = [];
    timer = null;
    if (pending.length === 0) return;

    const texts = [...new Set(pending.map((item) => item.text))];

    try {
        const { data } = await base44.functions.invoke("translateNotesToSpanish", { texts });
        const translations = data?.translations || {};

        pending.forEach((item) => {
            const value = translations[hashText(item.text)] || null;
            if (value) cache.set(hashText(item.text), value);
            item.resolve(value);
        });
    } catch (error) {
        console.warn("[noteTranslation] No se pudo traducir la nota:", error?.message);
        pending.forEach((item) => item.resolve(null));
    }
};

export const requestTranslation = (text) => {
    const clean = (text || "").trim();
    if (!clean) return Promise.resolve(null);

    const cached = cache.get(hashText(clean));
    if (cached) return Promise.resolve(cached);

    return new Promise((resolve) => {
        queue.push({ text: clean, resolve });
        if (!timer) {
            timer = setTimeout(flushQueue, 150);
        }
    });
};