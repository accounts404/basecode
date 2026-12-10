import React from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TrendingUp, TrendingDown, Target } from 'lucide-react';

const money = (v) => `${v < 0 ? '-' : ''}$${Math.abs(v || 0).toFixed(2)}`;

/**
 * Proyección con el comportamiento reciente del cliente:
 * ¿sigue en pérdida y hasta cuándo, o ya está en verde?
 */
export default function ClientServiceProjection({ monthly, row, includeSuper }) {
    if (!monthly || monthly.length === 0) return null;

    const recent = monthly.slice(-3);
    const avg = (k) => recent.reduce((s, m) => s + m[k], 0) / recent.length;

    const avgNet = avg('net');
    const avgIncome = avg('income');
    const avgCost = avgIncome - avgNet;
    const avgServices = avg('services');

    const periodNet = includeSuper ? row.realMarginWithSuper : row.realMargin;
    const periodLabel = recent.length === 1 ? 'el mes seleccionado' : `los últimos ${recent.length} meses`;

    const missingPerMonth = avgNet < 0 ? -avgNet : 0;
    const monthsToRecover = avgNet > 0 && periodNet < 0 ? Math.ceil(-periodNet / avgNet) : null;
    const increasePct = avgNet < 0 && avgIncome > 0 ? (missingPerMonth / avgIncome) * 100 : null;
    const missingPerService = avgNet < 0 && avgServices > 0 ? missingPerMonth / avgServices : null;

    const isGreen = avgNet > 0;

    return (
        <div className="border border-slate-200 rounded-lg bg-white overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center gap-2">
                <Target className="w-4 h-4 text-blue-600" />
                <h4 className="text-sm font-bold text-slate-900">¿Cuándo llega a verde?</h4>
                <span className="text-xs text-slate-500">según {periodLabel}</span>
            </div>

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
                        {recent.map(m => {
                            const [y, mo] = m.month.split('-').map(Number);
                            const cost = m.income - m.net;
                            return (
                                <TableRow key={m.month} className="text-xs">
                                    <TableCell className="font-medium text-slate-700">
                                        {format(new Date(y, mo - 1, 1), 'MMM yyyy', { locale: es })}
                                    </TableCell>
                                    <TableCell className="text-center text-slate-600">{m.services}</TableCell>
                                    <TableCell className="text-right text-emerald-700">{money(m.income)}</TableCell>
                                    <TableCell className="text-right text-slate-600">{money(cost)}</TableCell>
                                    <TableCell className={`text-right font-bold ${m.net > 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                                        {money(m.net)}
                                    </TableCell>
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </Table>
            </div>

            <div className={`px-4 py-3 flex items-start gap-3 text-sm border-t ${isGreen ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'}`}>
                {isGreen ? <TrendingUp className="w-5 h-5 flex-shrink-0 mt-0.5" /> : <TrendingDown className="w-5 h-5 flex-shrink-0 mt-0.5" />}
                <div className="space-y-1">
                    {isGreen ? (
                        <>
                            <p className="font-semibold">
                                Al ritmo de {periodLabel} gana {money(avgNet)}/mes: el cliente ya es rentable.
                            </p>
                            {monthsToRecover && (
                                <p className="text-xs">
                                    Si sigue así, la pérdida acumulada del período ({money(periodNet)}) se cubre en{' '}
                                    <strong>{monthsToRecover > 24 ? 'más de 24' : monthsToRecover} meses</strong>.
                                </p>
                            )}
                            {!monthsToRecover && (
                                <p className="text-xs">
                                    El período ya cierra en positivo ({money(periodNet)}).
                                </p>
                            )}
                        </>
                    ) : (
                        <>
                            <p className="font-semibold">
                                Al ritmo de {periodLabel} pierde {money(avgNet)}/mes.
                            </p>
                            {increasePct !== null ? (
                                <p className="text-xs">
                                    Con el precio actual <strong>no llegaría a positivo</strong>: necesita cobrar{' '}
                                    <strong>{money(missingPerMonth)} más al mes</strong> (+{increasePct.toFixed(1)}% de precio
                                    {missingPerService ? `, ≈ ${money(missingPerService)} por servicio` : ''}) o bajar el costo en la misma cantidad.
                                </p>
                            ) : (
                                <p className="text-xs">
                                    No hay ingresos facturados en {periodLabel}, así que no se puede proyectar.
                                </p>
                            )}
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}