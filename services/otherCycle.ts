import { ProcessedSchedule } from '../types';

/**
 * Suma a los horarios del ciclo en pantalla los de otros ciclos que caen en las mismas fechas,
 * solo para mostrar cruces y auditar carga (nunca para editar ni guardar).
 * `own` y `others` deben venir acotados al mismo instructor o ambiente.
 *
 * Una tarea administrativa del otro ciclo que repite una propia (mismo tipo, horas y días,
 * con fechas que se tocan) se omite: si no, un mismo refrigerio contaría dos veces.
 */
export const addOtherCycleRows = (own: ProcessedSchedule[], others: ProcessedSchedule[]): ProcessedSchedule[] => {
  if (others.length === 0) return own;
  const extra = others.filter(o => !o.isAdministrative || !own.some(s =>
    s.isAdministrative && s.category === o.category &&
    s.startTime === o.startTime && s.endTime === o.endTime &&
    o.days.every(d => s.days.includes(d)) &&
    s.startDate <= o.endDate && s.endDate >= o.startDate
  ));
  return [...own, ...extra];
};
