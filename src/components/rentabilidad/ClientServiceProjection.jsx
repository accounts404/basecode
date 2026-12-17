import React, { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TrendingUp, TrendingDown, DollarSign, ChevronDown } from 'lucide-react';

const money = (v) => `${v < 0 ? '-' : ''}$${Math.abs(v || 0).toFixed(2)}`;
const monthLabel = (m) => {
    const [y, mo] = String(m).split('-').map(Number);
    return format(new Date(y, mo - 1, 1), 'MMM yyyy', { locale: es });
};

/**
 * Comportamiento del cliente desde su última subida de precio (o los últimos 6 meses)
 * y el precio que debería cobrarse para cubrir el costo real y dejar un 10% de margen.
 * Cerrado muestra solo el resumen; el detalle se abre con un clic.
 */
export default function ClientServiceProjection({ services, client, includeSuper }) {
    const [open, setOpen] = useState(false);

    const model = useMemo(() => {
        const all = [...(services || [])].sort((a, b) => b.dateStr.localeCompare(a.dateStr));
        if (all.length === 0) return null;

        const cost = (s) => s.labor + s.fixed + s.superCost;

        const sentDate = client?.current_price_increase_sent_date
            ? String(client.current_price_increase_sent_date).substring(0, 10)
            : null;

        let window = sentDate ? all.filter(s => s.dateStr > sentDate) : [];
        let label;
        if (window.length > 0) {
            label = `desde la subida del ${format(new Date(`${sentDate}T00:00:00`), 'd MMM yyyy', { locale: es })}`;
        } else {
            const months = [...new Set(all.map(s => s.month))].sort().slice(-6);
            const set = new Set(months);
            window = all.filter(s => set.has(s.month));
            label = sentDate
                ? 'últimos 6 meses (aún no hay servicios después de la subida)'
                : 'últimos 6 meses';
        }

        const avg = (fn) => window.reduce((t, s) => t + fn(s), 0) / window.length;
        const avgCost = avg(cost);
        const avgBilled = avg(s => s.income);
        const price10 = avgCost / 0.9;
        const gap10 = price10 - avgBilled;
        const gapEq = avgCost - avgBilled;

        // Mes a mes dentro de la ventana
        const byMonth = new Map();
        window.forEach(s => {
            const m = byMonth.get(s.month) || { month: s.month, income: 0, cost: 0, net: 0, services: 0 };
            m.income += s.income; m.cost += cost(s); m.net += s.net; m.services += 1;
            byMonth.set(s.month, m);
        });
        const monthly = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));

        const avgNet = monthly.reduce((t, m) => t + m.net, 0) / monthly.length;
        const avgIncome = monthly.reduce((t, m) => t + m.income, 0) / monthly.length;
        const windowNet = window.reduce((t, s) => t + s.net, 0);

        return {
            label, monthly, avgCost, avgBilled, price10, gap10, gapEq,
            gap10Pct: avgBilled > 0 ? (gap10 / avgBilled) * 100 : null,
            avgNet, avgIncome, windowNet,
            avgServicesPerMonth: window.length / monthly.length,
        };
    }, [services, client, includeSuper]);

    if (!model) return null;

    const {
        label, monthly, avgCost, avgBilled, price10, gap10, gapEq, gap10Pct,
        avgNet, avgIncome, windowNet, avgServicesPerMonth,
    } = model;

    const isGreen = avgNet > 0;
    const monthsToRecover = avgNet > 0 && windowNet < 0 ? Math.ceil(-windowNet / avgNet) : null;
    const missingPerMonth = avgNet < 0 ? -avgNet : 0;
    const missingPerService = avgNet < 0 && avgServicesPerMonth > 0 ? missingPerMonth / avgServicesPerMonth : null;
    const increasePct = avgNet < 0 && avgIncome > 0 ? (missingPerMonth / avgIncome) * 100 : null;

    // Lo que el cliente realmente paga: el precio con GST
    const gstType = client?.gst_type || 'inclusive';
    const showGst = gstType !== 'no_tax';
    const withGst = (base) => (gstType === 'no_tax' ? base : base * 1.1);

    return (
        <div className="space-y-2">
            {/* Resumen siempre visible */}
            <button
                type="button"
                onClick={() => setOpen(o => !o)}
                className={`w-full border rounded-lg px-4 py-2.5 flex items-center gap-3 text-left transition-colors ${
                    isGreen
                        ? 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100'
                        : 'border-rose-200 bg-rose-50 hover:bg-rose-100'
                }`}
            >
                {isGreen
                    ? <TrendingUp className="w-5 h-5 flex-shrink-0 text-emerald-600" />
                    : <TrendingDown className="w-5 h-5 flex-shrink-0 text-rose-600" />}
                <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-slate-900">¿Cuándo llega a verde?</span>
                        <span className="text-[11px] text-slate-500">{label}</span>
                    </div>
                    <p className="text-xs text-slate-700">
                        {isGreen
                            ? <>Gana <strong>{money(avgNet)}/mes</strong></>
                            : <>Pierde <strong>{money(avgNet)}/mes</strong></>}
                        {!isGreen && increasePct !== null && (
                            <> · necesita <strong>+{increasePct.toFixed(1)}%</strong>
                                {missingPerService ? ` (${money(missingPerService)}/servicio)` : ''}</>
                        )}
                        {' · '}equilibrio <strong>{money(avgCost)}</strong>
                        {' · '}objetivo 10% <strong>{money(price10)}</strong>
                    </p>
                </div>
                <ChevronDown className={`w-4 h-4 flex-shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>

            {open && (
                <div className="space-y-3">
                    {/* Comportamiento mes a mes */}
                    <div className="border border-slate-200 rounded-lg bg-white overflow-hidden">
                        <div className="overflow-x-auto">
                            <Table>
                                <TableHeader>
                                    <TableRow className="bg-white">
                                        <TableHead className="text-xs">Mes</TableHead>
                                        <TableHead className="text-center text-xs">Servicios</TableHead>
                                        <TableHead className="text-right text-xs">Ingresos</TableHead>
                                        <TableHead className="text-right text-xs">Costo total</TableHead>
                                        <TableHead className="text-right text-xs">Margen neto</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {monthly.map(m => (
                                        <TableRow key={m.month} className="text-xs">
                                            <TableCell className="font-medium text-slate-700">{monthLabel(m.month)}</TableCell>
                                            <TableCell className="text-center text-slate-600">{m.services}</TableCell>
                                            <TableCell className="text-right text-emerald-700">{money(m.income)}</TableCell>
                                            <TableCell className="text-right text-slate-600">{money(m.cost)}</TableCell>
                                            <TableCell className={`text-right font-bold ${m.net > 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                                                {money(m.net)}
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>

                        <div className={`px-4 py-3 flex items-start gap-3 text-sm border-t ${isGreen ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'}`}>
                            {isGreen ? <TrendingUp className="w-5 h-5 flex-shrink-0 mt-0.5" /> : <TrendingDown className="w-5 h-5 flex-shrink-0 mt-0.5" />}
                            <div className="space-y-1">
                                {isGreen ? (
                                    <>
                                        <p className="font-semibold">
                                            Al ritmo de este período gana {money(avgNet)}/mes: el cliente ya es rentable.
                                        </p>
                                        <p className="text-xs">
                                            {monthsToRecover
                                                ? `Si sigue así, la pérdida acumulada (${money(windowNet)}) se cubre en ${monthsToRecover > 24 ? 'más de 24' : monthsToRecover} meses.`
                                                : `El período ya cierra en positivo (${money(windowNet)}).`}
                                        </p>
                                    </>
                                ) : (
                                    <>
                                        <p className="font-semibold">Al ritmo de este período pierde {money(avgNet)}/mes.</p>
                                        {increasePct !== null ? (
                                            <p className="text-xs">
                                                Con el precio actual <strong>no llega a positivo</strong>: falta cobrar{' '}
                                                <strong>{money(missingPerMonth)} más al mes</strong> (+{increasePct.toFixed(1)}%
                                                {missingPerService ? `, ≈ ${money(missingPerService)} por servicio` : ''}).
                                            </p>
                                        ) : (
                                            <p className="text-xs">No hay ingresos facturados en este período, así que no se puede proyectar.</p>
                                        )}
                                    </>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Precio recomendado */}
                    <div className="border border-slate-200 rounded-lg bg-white overflow-hidden">
                        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-2 flex-wrap">
                            <DollarSign className="w-4 h-4 text-emerald-600" />
                            <h4 className="text-sm font-bold text-slate-900">Precio que deberías cobrar</h4>
                            <span className="text-xs text-slate-500">por servicio</span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
                            <div className="px-4 py-3">
                                <p className="text-[11px] uppercase tracking-wide text-slate-500 font-semibold">Equilibrio</p>
                                <p className="text-lg font-bold text-slate-900">{money(avgCost)}</p>
                                {showGst && (
                                    <p className="text-xs font-semibold text-slate-600">con GST {money(withGst(avgCost))}</p>
                                )}
                                <p className="text-[11px] text-slate-500">
                                    costo real (laboral + fijo{includeSuper ? ' + super' : ''})
                                </p>
                            </div>
                            <div className="px-4 py-3">
                                <p className="text-[11px] uppercase tracking-wide text-blue-700 font-semibold">Con 10% de margen</p>
                                <p className="text-lg font-bold text-blue-800">{money(price10)}</p>
                                {showGst && (
                                    <p className="text-sm font-bold text-blue-900">con GST {money(withGst(price10))}</p>
                                )}
                                <p className="text-[11px] text-slate-500">precio objetivo</p>
                            </div>
                            <div className="px-4 py-3">
                                <p className="text-[11px] uppercase tracking-wide text-slate-500 font-semibold">Hoy cobras</p>
                                <p className={`text-lg font-bold ${gapEq > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{money(avgBilled)}</p>
                                {showGst && (
                                    <p className="text-xs font-semibold text-slate-600">con GST {money(withGst(avgBilled))}</p>
                                )}
                                <p className={`text-[11px] font-semibold ${gap10 > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                                    {gap10 > 0
                                        ? `faltan ${money(gap10)}${gap10Pct !== null ? ` (+${gap10Pct.toFixed(1)}%)` : ''}`
                                        : 'por encima del objetivo'}
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}