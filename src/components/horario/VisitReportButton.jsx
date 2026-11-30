import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertTriangle, CheckCircle } from "lucide-react";
import ServiceReportForm from "@/components/reports/ServiceReportForm";

/**
 * Botón compacto para reportar un problema encontrado en una casa
 * desde un bloque de supervisión o de entrenamiento.
 * Reutiliza el mismo formulario de reportes de servicio.
 */
export default function VisitReportButton({
  clientId,
  clientName,
  serviceDate,
  sourceType,
  sourceId,
  reporterId,
  reporterName,
  contextLabel,
}) {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);

  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => setOpen(true)}
        className={sent ? "text-green-600" : "text-amber-600"}
        title="Reportar un problema encontrado en esta casa"
      >
        {sent ? <CheckCircle className="w-3.5 h-3.5 mr-1" /> : <AlertTriangle className="w-3.5 h-3.5 mr-1" />}
        {sent ? "Reportado" : "Reportar"}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-xl">
              <AlertTriangle className="w-6 h-6 text-amber-600" />
              Reportar un Problema
            </DialogTitle>
          </DialogHeader>
          <ServiceReportForm
            scheduleId={sourceType === "service" ? sourceId : null}
            clientId={clientId}
            clientName={clientName}
            serviceDate={serviceDate}
            cleanerId={reporterId}
            cleanerName={reporterName}
            sourceType={sourceType}
            sourceId={sourceId}
            contextLabel={contextLabel}
            onSuccess={() => { setSent(true); setOpen(false); }}
            onCancel={() => setOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}