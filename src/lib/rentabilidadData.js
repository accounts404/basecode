import { extractDateOnly } from '@/components/utils/priceCalculations';

export const EXCLUDED_MONTHS = ['2025-08', '2025-09'];

export const isExcludedMonth = (dateString) => {
    if (!dateString) return false;
    return EXCLUDED_MONTHS.includes(extractDateOnly(dateString)?.substring(0, 7));
};

/**
 * Trae todas las páginas de una consulta ya filtrada en el servidor.
 * Evita cargar el historial completo en el navegador.
 */
export const fetchAllPages = async (entity, query) => {
    const records = [];
    let cursor = null;
    let guard = 0;
    do {
        const page = await entity.filter(query, { limit: 500, ...(cursor ? { cursor } : {}) });
        records.push(...(page?.items || []));
        cursor = page?.has_more ? page.next_cursor : null;
        guard += 1;
    } while (cursor && guard < 40);
    return records;
};

/** Parsea un datetime guardado en hora local (sin Z) sin convertirlo a UTC */
export const parseLocalDateTime = (dtStr) => {
    if (!dtStr) return new Date(0);
    const clean = dtStr.replace('Z', '');
    const [datePart, timePart] = clean.split('T');
    const [y, mo, d] = datePart.split('-').map(Number);
    const [h, mi, s] = (timePart || '00:00:00').split(':').map(Number);
    return new Date(y, mo - 1, d, h, mi, s || 0);
};

/** Horas de un servicio según los horarios de sus limpiadores */
export const hoursFromSchedule = (schedule) => {
    if (!schedule) return 0;
    if (Array.isArray(schedule.cleaner_schedules) && schedule.cleaner_schedules.length > 0) {
        return schedule.cleaner_schedules.reduce((total, cs) =>
            total + ((parseLocalDateTime(cs.end_time) - parseLocalDateTime(cs.start_time)) / (1000 * 60 * 60)), 0);
    }
    return (parseLocalDateTime(schedule.end_time) - parseLocalDateTime(schedule.start_time)) / (1000 * 60 * 60);
};