import React, { useState, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TrendingUp, DollarSign, AlertCircle, ChevronDown, ChevronUp, Users, Calendar } from 'lucide-react';
import { format, parseISO, subMonths, addMonths } from 'date-fns';
import { es } from 'date-fns/locale';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { fetchAllPages } from '@/lib/rentabilidadData';

const SUPER_RATE = 0.12;

// Solo meses cerrados: el mes en curso todavía no está completo
const lastCompletedMonth = () => format(subMonths(new Date(), 1), 'yyyy-MM');

const activityLabels = {
    domestic: 'Doméstico',
    commercial: 'Comercial',
    training: 'Entrenamiento',
    windows: 'Ventanas',
    steam_vacuum: 'Steam/Aspirado',
    entrenamiento: 'Entrenamiento',
    supervision: 'Supervisión',
    inspecciones: 'Inspecciones',
    otros: 'Otros',
    other: 'Otros',
};

// El super se calcula sobre TODO el costo laboral: solo se excluye la gasolina,
// que es un reembolso y no un pago por trabajo.
const EXCLUDED_ACTIVITIES = ['gasolina'];

function formatMonth(monthKey) {
    try {
        return format(parseISO(monthKey + '-01'), 'MMMM yyyy', { locale: es });
    } catch {
        return monthKey;
    }
}

export default function SuperannuationTab() {
    const [expandedMonth, setExpandedMonth] = useState(null);
    const [expandedView, setExpandedView] = useState('activity'); // 'activity' | 'cleaners'
    const [dateFrom, setDateFrom] = useState(() => format(subMonths(new Date(), 11), 'yyyy-MM'));
    const [dateTo, setDateTo] = useState(() => lastCompletedMonth());

    const rangeStartMonth = dateFrom || '2025-04';
    const rangeEndMonth = dateTo || lastCompletedMonth();

    const { data: periodData, isLoading } = useQuery({
        queryKey: ['rentabilidad-super', rangeStartMonth, rangeEndMonth],
        queryFn: async () => {
            const fromDate = `${rangeStartMonth}-01`;
            const [endYear, endMonth] = rangeEndMonth.split('-').map(Number);
            const toExclusive = format(addMonths(new Date(endYear, endMonth - 1, 1), 1), 'yyyy-MM-dd');
            const entries = await fetchAllPages(base44.entities.WorkEntry, {
                work_date: { $gte: fromDate, $lt: toExclusive }
            });
            return { workEntries: entries };
        },
        staleTime: 5 * 60 * 1000,
        refetchOnWindowFocus: false,
        placeholderData: keepPreviousData,
    });

    const allWorkEntries = periodData?.workEntries || [];

    // Filtrar entries según rango de fechas seleccionado
    const filteredEntries = useMemo(() => {
        return allWorkEntries.filter(entry => {
            if (!entry.work_date) return false;
            if (EXCLUDED_ACTIVITIES.includes(entry.activity)) return false;
            if (dateFrom && entry.work_date < dateFrom) return false;
            if (dateTo && entry.work_date > dateTo + '-31') return false;
            return true;
        });
    }, [allWorkEntries, dateFrom, dateTo]);

    // Agrupar por mes
    const monthlyData = useMemo(() => {
        const byMonth = {};

        filteredEntries.forEach(entry => {
            const monthKey = entry.work_date.substring(0, 7);
            if (!byMonth[monthKey]) {
                byMonth[monthKey] = {
                    monthKey,
                    totalLabor: 0,
                    superAmount: 0,
                    byActivity: {},
                    byCleaner: {},
                };
            }
            const amount = entry.total_amount || (entry.hours * entry.hourly_rate) || 0;
            byMonth[monthKey].totalLabor += amount;

            const act = entry.activity || 'otros';
            byMonth[monthKey].byActivity[act] = (byMonth[monthKey].byActivity[act] || 0) + amount;

            const cleanerKey = entry.cleaner_id || 'unknown';
            const cleanerName = entry.cleaner_name || 'Desconocido';
            if (!byMonth[monthKey].byCleaner[cleanerKey]) {
                byMonth[monthKey].byCleaner[cleanerKey] = { name: cleanerName, amount: 0 };
            }
            byMonth[monthKey].byCleaner[cleanerKey].amount += amount;
        });

        Object.values(byMonth).forEach(m => {
            m.superAmount = m.totalLabor * SUPER_RATE;
            m.totalWithSuper = m.totalLabor + m.superAmount;
        });

        return Object.values(byMonth).sort((a, b) => b.monthKey.localeCompare(a.monthKey));
    }, [filteredEntries]);

    // Totales globales
    const totals = useMemo(() => {
        const totalLabor = monthlyData.reduce((s, m) => s + m.totalLabor, 0);
        const totalSuper = totalLabor * SUPER_RATE;
        return { totalLabor, totalSuper, totalWithSuper: totalLabor + totalSuper };
    }, [monthlyData]);

    // Proyección anual: promedio últimos 3 meses disponibles
    const annualProjection = useMemo(() => {
        const last3 = monthlyData.slice(0, 3);
        if (last3.length === 0) return null;
        const avgSuper = last3.reduce((s, m) => s + m.superAmount, 0) / last3.length;
        return { monthly: avgSuper, annual: avgSuper * 12 };
    }, [monthlyData]);

    // Desglose por limpiador (global, sobre rango filtrado)
    const byCleanerGlobal = useMemo(() => {
        const map = {};
        filteredEntries.forEach(entry => {
            const key = entry.cleaner_id || 'unknown';
            const name = entry.cleaner_name || 'Desconocido';
            if (!map[key]) map[key] = { name, amount: 0 };
            const amount = entry.total_amount || (entry.hours * entry.hourly_rate) || 0;
            map[key].amount += amount;
        });
        return Object.values(map)
            .map(c => ({ ...c, superAmount: c.amount * SUPER_RATE }))
            .sort((a, b) => b.amount - a.amount);
    }, [filteredEntries]);

    return (
        <div className="space-y-6">
            {/* Info banner */}
            <div className="flex items-start gap-3 p-4 bg-amber-50 border border-amber-200 rounded-xl">
                <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
                <div>
                    <p className="font-semibold text-amber-800">Estimación futura — Superannuation al 12%</p>
                    <p className="text-amber-700 text-sm mt-1">
                        Cuánto costaría pagar el 12% de superannuation sobre el costo laboral.
                        <strong> No se está pagando actualmente.</strong>
                    </p>
                    <p className="text-amber-700 text-sm mt-1">
                        Base: todas las entradas de trabajo del período, incluidas supervisión y entrenamiento.
                        Solo se excluye la gasolina, porque es un reembolso y no un pago por trabajo.
                    </p>
                </div>
            </div>

            {/* Filtro de rango */}
            <Card>
                <CardContent className="pt-4 pb-4">
                    <div className="flex flex-wrap items-center gap-4">
                        <Calendar className="w-4 h-4 text-slate-500" />
                        <span className="text-sm font-medium text-slate-600">Filtrar por período:</span>
                        <div className="flex items-center gap-2">
                            <label className="text-xs text-slate-500">Desde</label>
                            <input
                                type="month"
                                value={dateFrom}
                                onChange={e => setDateFrom(e.target.value)}
                                className="border border-slate-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                            />
                        </div>
                        <div className="flex items-center gap-2">
                            <label className="text-xs text-slate-500">Hasta</label>
                            <input
                                type="month"
                                value={dateTo}
                                onChange={e => setDateTo(e.target.value)}
                                className="border border-slate-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                            />
                        </div>
                        {(dateFrom || dateTo) && (
                            <button
                                onClick={() => { setDateFrom(''); setDateTo(''); }}
                                className="text-xs text-slate-400 hover:text-slate-600 underline"
                            >
                                Limpiar filtro
                            </button>
                        )}
                    </div>
                </CardContent>
            </Card>

            {isLoading && (
                <div className="p-10 flex items-center justify-center">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
                </div>
            )}

            {!isLoading && (
            <>
            {/* Summary cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="border-slate-200">
                    <CardContent className="pt-6">
                        <div className="flex items-center gap-3">
                            <div className="p-2 bg-blue-100 rounded-lg">
                                <DollarSign className="w-5 h-5 text-blue-600" />
                            </div>
                            <div>
                                <p className="text-sm text-slate-500">Costo Laboral Total</p>
                                <p className="text-2xl font-bold text-slate-900">${totals.totalLabor.toFixed(0)}</p>
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <Card className="border-orange-200 bg-orange-50">
                    <CardContent className="pt-6">
                        <div className="flex items-center gap-3">
                            <div className="p-2 bg-orange-100 rounded-lg">
                                <TrendingUp className="w-5 h-5 text-orange-600" />
                            </div>
                            <div>
                                <p className="text-sm text-orange-600">Super Estimado (12%)</p>
                                <p className="text-2xl font-bold text-orange-700">${totals.totalSuper.toFixed(0)}</p>
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <Card className="border-slate-200 bg-slate-50">
                    <CardContent className="pt-6">
                        <div className="flex items-center gap-3">
                            <div className="p-2 bg-slate-200 rounded-lg">
                                <DollarSign className="w-5 h-5 text-slate-700" />
                            </div>
                            <div>
                                <p className="text-sm text-slate-500">Total con Super</p>
                                <p className="text-2xl font-bold text-slate-900">${totals.totalWithSuper.toFixed(0)}</p>
                            </div>
                        </div>
                    </CardContent>
                </Card>

                {annualProjection && (
                    <Card className="border-purple-200 bg-purple-50">
                        <CardContent className="pt-6">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-purple-100 rounded-lg">
                                    <TrendingUp className="w-5 h-5 text-purple-600" />
                                </div>
                                <div>
                                    <p className="text-sm text-purple-600">Proyección Anual (avg 3m)</p>
                                    <p className="text-2xl font-bold text-purple-700">${annualProjection.annual.toFixed(0)}</p>
                                    <p className="text-xs text-purple-500">${annualProjection.monthly.toFixed(0)}/mes</p>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                )}
            </div>

            {/* Desglose por limpiador */}
            <Card>
                <CardHeader>
                    <CardTitle className="text-lg flex items-center gap-2">
                        <Users className="w-5 h-5 text-slate-500" />
                        Super por Limpiador (período seleccionado)
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b border-slate-200">
                                    <th className="text-left py-2 px-4 font-semibold text-slate-600">Limpiador</th>
                                    <th className="text-right py-2 px-4 font-semibold text-slate-600">Costo Laboral</th>
                                    <th className="text-right py-2 px-4 font-semibold text-orange-600">Super 12%</th>
                                    <th className="text-right py-2 px-4 font-semibold text-slate-600">Total con Super</th>
                                </tr>
                            </thead>
                            <tbody>
                                {byCleanerGlobal.map(c => (
                                    <tr key={c.name} className="border-b border-slate-100 hover:bg-slate-50">
                                        <td className="py-2 px-4 font-medium text-slate-800">{c.name}</td>
                                        <td className="py-2 px-4 text-right text-slate-700">${c.amount.toFixed(2)}</td>
                                        <td className="py-2 px-4 text-right font-semibold text-orange-600">${c.superAmount.toFixed(2)}</td>
                                        <td className="py-2 px-4 text-right font-bold text-slate-900">${(c.amount + c.superAmount).toFixed(2)}</td>
                                    </tr>
                                ))}
                            </tbody>
                            <tfoot>
                                <tr className="border-t-2 border-slate-300 bg-slate-50">
                                    <td className="py-3 px-4 font-bold text-slate-900">TOTAL</td>
                                    <td className="py-3 px-4 text-right font-bold">${totals.totalLabor.toFixed(2)}</td>
                                    <td className="py-3 px-4 text-right font-bold text-orange-600">${totals.totalSuper.toFixed(2)}</td>
                                    <td className="py-3 px-4 text-right font-bold">${totals.totalWithSuper.toFixed(2)}</td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                </CardContent>
            </Card>

            {/* Monthly breakdown */}
            <Card>
                <CardHeader>
                    <CardTitle className="text-lg">Detalle por Mes</CardTitle>
                    <p className="text-sm text-slate-500 mt-1">Costo laboral del mes y el 12% de superannuation que representaría.</p>
                </CardHeader>
                <CardContent>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b border-slate-200">
                                    <th className="text-left py-3 px-4 font-semibold text-slate-600">Mes</th>
                                    <th className="text-right py-3 px-4 font-semibold text-slate-600">Costo Laboral</th>
                                    <th className="text-right py-3 px-4 font-semibold text-orange-600">Super 12%</th>
                                    <th className="text-right py-3 px-4 font-semibold text-slate-600">Total con Super</th>
                                    <th className="py-3 px-4"></th>
                                </tr>
                            </thead>
                            <tbody>
                                {monthlyData.map(month => (
                                    <React.Fragment key={month.monthKey}>
                                        <tr
                                            className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer"
                                            onClick={() => setExpandedMonth(expandedMonth === month.monthKey ? null : month.monthKey)}
                                        >
                                            <td className="py-3 px-4 font-medium text-slate-800 capitalize">
                                                {formatMonth(month.monthKey)}
                                            </td>
                                            <td className="py-3 px-4 text-right text-slate-700">
                                                ${month.totalLabor.toFixed(2)}
                                            </td>
                                            <td className="py-3 px-4 text-right font-semibold text-orange-600">
                                                ${month.superAmount.toFixed(2)}
                                            </td>
                                            <td className="py-3 px-4 text-right font-bold text-slate-900">
                                                ${month.totalWithSuper.toFixed(2)}
                                            </td>
                                            <td className="py-3 px-4 text-slate-400">
                                                {expandedMonth === month.monthKey
                                                    ? <ChevronUp className="w-4 h-4" />
                                                    : <ChevronDown className="w-4 h-4" />}
                                            </td>
                                        </tr>

                                        {/* Expandido */}
                                        {expandedMonth === month.monthKey && (
                                            <tr>
                                                <td colSpan={5} className="bg-slate-50 px-6 py-4">
                                                    <div className="flex gap-2 mb-3">
                                                        <button
                                                            onClick={e => { e.stopPropagation(); setExpandedView('activity'); }}
                                                            className={`text-xs px-3 py-1 rounded-full border ${expandedView === 'activity' ? 'bg-slate-800 text-white border-slate-800' : 'border-slate-300 text-slate-600'}`}
                                                        >
                                                            Por actividad
                                                        </button>
                                                        <button
                                                            onClick={e => { e.stopPropagation(); setExpandedView('cleaners'); }}
                                                            className={`text-xs px-3 py-1 rounded-full border ${expandedView === 'cleaners' ? 'bg-slate-800 text-white border-slate-800' : 'border-slate-300 text-slate-600'}`}
                                                        >
                                                            Por limpiador
                                                        </button>
                                                    </div>

                                                    {expandedView === 'activity' && (
                                                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                                                            {Object.entries(month.byActivity).map(([act, amount]) => (
                                                                <div key={act} className="bg-white border border-slate-200 rounded-lg p-3">
                                                                    <p className="text-xs text-slate-500">{activityLabels[act] || act}</p>
                                                                    <p className="font-semibold text-slate-800">${amount.toFixed(2)}</p>
                                                                    <p className="text-xs text-orange-500">+${(amount * SUPER_RATE).toFixed(2)} super</p>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}

                                                    {expandedView === 'cleaners' && (
                                                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                                                            {Object.values(month.byCleaner).sort((a, b) => b.amount - a.amount).map(c => (
                                                                <div key={c.name} className="bg-white border border-slate-200 rounded-lg p-3">
                                                                    <p className="text-xs text-slate-500 truncate">{c.name}</p>
                                                                    <p className="font-semibold text-slate-800">${c.amount.toFixed(2)}</p>
                                                                    <p className="text-xs text-orange-500">+${(c.amount * SUPER_RATE).toFixed(2)} super</p>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                </td>
                                            </tr>
                                        )}
                                    </React.Fragment>
                                ))}
                            </tbody>
                            <tfoot>
                                <tr className="border-t-2 border-slate-300 bg-slate-50">
                                    <td className="py-4 px-4 font-bold text-slate-900">TOTAL</td>
                                    <td className="py-4 px-4 text-right font-bold">${totals.totalLabor.toFixed(0)}</td>
                                    <td className="py-4 px-4 text-right font-bold text-orange-600">${totals.totalSuper.toFixed(0)}</td>
                                    <td className="py-4 px-4 text-right font-bold">${totals.totalWithSuper.toFixed(0)}</td>
                                    <td></td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                </CardContent>
            </Card>
            </>
            )}
        </div>
    );
}