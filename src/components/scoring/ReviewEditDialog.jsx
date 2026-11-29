import React, { useState, useEffect } from "react";
import { base44 } from "@/api/base44Client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Pencil, AlertCircle } from "lucide-react";

/**
 * Corrige el limpiador o el cliente de una evaluación ya registrada.
 * Obliga a dejar constancia de quién hace la corrección y por qué (queda en edit_log).
 */
export default function ReviewEditDialog({ review, limpiadores = [], clients = [], open, onClose, onSaved }) {
  const [cleanerId, setCleanerId] = useState("");
  const [clientId, setClientId] = useState("");
  const [editedBy, setEditedBy] = useState("");
  const [editedById, setEditedById] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedOk, setSavedOk] = useState(false);

  useEffect(() => {
    if (!open || !review) return;
    setCleanerId(review.cleaner_id || "");
    setClientId(review.client_id || "");
    setReason("");
    setError("");
    setSavedOk(false);
    setEditedBy("");
    setEditedById("");
    base44.auth.me()
      .then((u) => { setEditedBy(u?.full_name || ""); setEditedById(u?.id || ""); })
      .catch(() => {});
  }, [open, review]);

  if (!review) return null;

  const cleanerChanged = cleanerId !== (review.cleaner_id || "");
  const clientChanged = clientId !== (review.client_id || "");
  const hasChange = cleanerChanged || clientChanged;
  const canSave = hasChange && editedBy.trim() && reason.trim() && !saving;

  // Incluye el valor actual aunque ya no esté en las listas (limpiador o cliente inactivo)
  const cleanerOptions = [...limpiadores];
  if (review.cleaner_id && !cleanerOptions.some((l) => l.id === review.cleaner_id)) {
    cleanerOptions.unshift({ id: review.cleaner_id, full_name: review.cleaner_name || "Limpiador actual" });
  }
  const clientOptions = [...clients];
  if (review.client_id && !clientOptions.some((c) => c.id === review.client_id)) {
    clientOptions.unshift({ id: review.client_id, name: review.client_name || "Cliente actual" });
  }

  const handleSave = async () => {
    if (savedOk) { onClose(); return; }
    if (!canSave) return;
    setSaving(true);
    setError("");
    try {
      const cleaner = cleanerOptions.find((l) => l.id === cleanerId);
      const client = clientOptions.find((c) => c.id === clientId);
      const cleanerName = cleaner ? (cleaner.invoice_name || cleaner.full_name) : "";
      const clientName = client ? client.name : "";

      const changes = [];
      if (cleanerChanged) {
        changes.push({ field: "Limpiador", from: review.cleaner_name || "—", to: cleanerName || "—" });
      }
      if (clientChanged) {
        changes.push({ field: "Cliente", from: review.client_name || "—", to: clientName || "—" });
      }

      const entry = {
        at: new Date().toISOString(),
        by_id: editedById,
        by_name: editedBy.trim(),
        reason: reason.trim(),
        changes,
      };

      const payload = {
        edit_log: [...(review.edit_log || []), entry],
        last_edited_at: entry.at,
        last_edited_by_name: entry.by_name,
      };
      if (cleanerChanged) {
        payload.cleaner_id = cleanerId;
        payload.cleaner_name = cleanerName;
      }
      if (clientChanged) {
        payload.client_id = clientId;
        payload.client_name = clientName;
      }

      await base44.entities.PerformanceReview.update(review.id, payload);
      const updated = { ...review, ...payload };

      // Si cambió el limpiador, el puntaje del mes se recalcula para el anterior y el nuevo
      let scoreError = null;
      if (cleanerChanged) {
        const monthPeriod = review.month_period || (review.review_date || "").slice(0, 7);
        try {
          const res = await base44.functions.invoke("recalculatePerformanceScore", {
            cleaner_ids: [review.cleaner_id, cleanerId].filter(Boolean),
            month_period: monthPeriod,
          });
          if (res?.data?.error) scoreError = res.data.error;
        } catch (err) {
          scoreError = err?.message || "error";
        }
      }

      onSaved?.(updated);

      if (scoreError) {
        setSavedOk(true);
        setError(`La corrección se guardó, pero no se pudo recalcular el puntaje: ${scoreError}`);
        return;
      }

      onClose();
    } catch (e) {
      setError(e?.message || "No se pudo guardar la corrección.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Pencil className="w-5 h-5 text-amber-600" />
            Corregir evaluación
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="bg-slate-50 rounded-xl p-3 text-xs text-slate-600">
            <p><span className="text-slate-500">Evaluación del</span> <span className="font-medium">{review.review_date}</span></p>
            <p><span className="text-slate-500">Actual:</span> {review.cleaner_name} — {review.client_name || "sin cliente"}</p>
          </div>

          <div>
            <Label className="text-xs mb-1 block">Limpiador</Label>
            <Select value={cleanerId || "none"} onValueChange={(v) => setCleanerId(v === "none" ? "" : v)}>
              <SelectTrigger className="h-9 text-sm">
                <SelectValue placeholder="Seleccionar limpiador" />
              </SelectTrigger>
              <SelectContent className="max-h-[260px]">
                {cleanerOptions.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.invoice_name || l.full_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {cleanerChanged && (
            <p className="text-xs text-blue-700 bg-blue-50 rounded-lg p-2">
              Al cambiar el limpiador se recalcula el puntaje del mes de ambos limpiadores.
            </p>
          )}

          <div>
            <Label className="text-xs mb-1 block">Cliente / Casa</Label>
            <Select value={clientId || "none"} onValueChange={(v) => setClientId(v === "none" ? "" : v)}>
              <SelectTrigger className="h-9 text-sm">
                <SelectValue placeholder="Seleccionar cliente" />
              </SelectTrigger>
              <SelectContent className="max-h-[260px]">
                <SelectItem value="none">Sin cliente</SelectItem>
                {clientOptions.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label className="text-xs mb-1 block">Modificado por</Label>
            <Input
              value={editedBy}
              onChange={(e) => setEditedBy(e.target.value)}
              placeholder="Nombre de quien corrige"
              className="h-9 text-sm"
            />
          </div>

          <div>
            <Label className="text-xs mb-1 block">Motivo de la modificación *</Label>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ej: se seleccionó el cliente equivocado al evaluar"
              className="text-sm min-h-[80px]"
            />
          </div>

          {error && (
            <div className="flex items-start gap-2 text-xs text-red-700 bg-red-50 rounded-lg p-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>Cancelar</Button>
            <Button size="sm" onClick={handleSave} disabled={!canSave && !savedOk}>
              {saving ? "Guardando..." : savedOk ? "Cerrar" : "Guardar corrección"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}